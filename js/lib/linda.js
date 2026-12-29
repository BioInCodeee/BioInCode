// LinDA: abundancia diferencial con datos composicionales.
// Zhou H, He K, Chen J, Zhang X. "LinDA: linear models for differential
// abundance analysis of microbiome compositional data." Genome Biology 23, 95
// (2022). https://doi.org/10.1186/s13059-022-02655-5
//
// Implementado desde el artículo (algoritmo 1), sin código del paquete de R:
//   1. Ceros. Si la profundidad se asocia con alguna variable del modelo
//      (p ≤ corrCut), cada cero se imputa en proporción a la profundidad de su
//      muestra; si no, se suma un pseudoconteo a toda la tabla.
//   2. CLR en log2 y mínimos cuadrados por taxón.
//   3. Sesgo composicional de cada coeficiente = moda de ese coeficiente entre
//      todos los taxones (se supone que la mayoría no cambia). Se resta.
//   4. t con n − p grados de libertad; con varios grupos, además un F global.
//
// La moda se busca con mean-shift gaussiano desde la mitad más corta de los
// datos y ancho de banda de Silverman, como hace la referencia en R
// (modeest::mlv). tests/stats/linda.mjs compara con el paquete LinDA.
//
// Solo efectos fijos: medidas repetidas y submuestras necesitan un modelo mixto
// (en el script de R) o sumarse por unidad biológica (js/lib/lindaData.js).

import { solveLinearSystem } from './linalg.js';
import { benjaminiHochberg, fDistPValue, studentTwoTailedP } from './stats.js';
import { mulberry32 } from './phyloBootstrap.js';

/** Moda de una muestra (mean-shift gaussiano). */
export function kernelMode(values) {
  const x = Float64Array.from(values).sort();
  const n = x.length;
  if (n < 2) return n ? x[0] : NaN;
  const quantile = (p) => { const h = (n - 1) * p, i = Math.floor(h); return x[i] + (h - i) * ((i + 1 < n ? x[i + 1] : x[i]) - x[i]); };
  let mean = 0;
  for (const v of x) mean += v / n;
  let ss = 0;
  for (const v of x) ss += (v - mean) ** 2;
  const sd = Math.sqrt(ss / (n - 1));
  const spread = Math.min(sd, (quantile(0.75) - quantile(0.25)) / 1.34) || sd || Math.abs(x[0]) || 1;
  const bw = 0.9 * spread * n ** -0.2;

  // punto de partida: media de la mitad más corta
  const half = Math.max(1, Math.round(n / 2));
  let start = 0;
  for (let i = 1; i + half <= n; i++) if (x[i + half - 1] - x[i] < x[start + half - 1] - x[start]) start = i;
  let m = 0;
  for (let i = start; i < start + half; i++) m += x[i] / half;

  for (let it = 0; it < 5000; it++) {
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) { const z = (x[i] - m) / bw, k = Math.exp(-0.5 * z * z); num += k * x[i]; den += k; }
    const next = num / den;
    const moved = Math.abs(next - m);
    m = next;
    if (moved < 1e-12 * bw) break;
  }
  return m;
}

/**
 * Matriz de diseño: intercepto, una columna 0/1 por grupo distinto de la
 * referencia y las columnas extra (covariables, bloque).
 * @param {string[]} groups  grupo de cada muestra
 * @param {string[]} levels  grupos, en el orden en que se informarán
 * @param {string} ref
 * @param {number[][]} extra  columnas ya numéricas, una por término
 */
export function groupDesign(groups, levels, ref, extra = []) {
  const others = levels.filter((l) => l !== ref);
  return {
    X: groups.map((g, i) => [1, ...others.map((l) => +(g === l)), ...extra.map((col) => col[i])]),
    groupCols: others.map((_, k) => k + 1),
  };
}

const invert = (A) => solveLinearSystem(A, A.map((_, i) => A.map((__, j) => +(i === j))));

/** (X'X)⁻¹ y el proyector que da los coeficientes. */
function designSolver(X) {
  const n = X.length, p = X[0].length;
  if (n - p < 1) throw new Error('libErr.fewDf');
  const XtX = X[0].map((_, a) => X[0].map((__, b) => X.reduce((s, r) => s + r[a] * r[b], 0)));
  const inv = invert(XtX);
  const H = inv.map((row) => X.map((r) => row.reduce((s, v, j) => s + v * r[j], 0)));
  return { inv, H, n, p };
}

function olsRow(y, X, H, df) {
  const b = H.map((h) => { let s = 0; for (let i = 0; i < y.length; i++) s += h[i] * y[i]; return s; });
  let rss = 0;
  for (let i = 0; i < y.length; i++) { let f = 0; for (let j = 0; j < b.length; j++) f += X[i][j] * b[j]; rss += (y[i] - f) ** 2; }
  return { b, s2: rss / df };
}

/** Tabla CLR (log2) con uno de los dos tratamientos de los ceros. */
function clr(Y, depth, mode, pseudo) {
  const n = depth.length;
  const W = Y.map((row) => {
    if (mode === 'pseudo') return Float64Array.from(row, (v) => Math.log2(v + pseudo));
    if (mode === 'none') return Float64Array.from(row, (v) => Math.log2(v));
    let deepest = 0; // mayor profundidad entre las muestras donde falta el taxón
    for (let j = 0; j < n; j++) if (!(row[j] > 0) && depth[j] > deepest) deepest = depth[j];
    return Float64Array.from(row, (v, j) => Math.log2(v > 0 ? v : depth[j] / deepest));
  });
  for (let j = 0; j < n; j++) {
    let m = 0;
    for (const r of W) m += r[j] / W.length;
    for (const r of W) r[j] -= m;
  }
  return W;
}

/** Prepara la tabla una vez; el barajado reutiliza las transformaciones. */
function prepare(Y, { zeroMode = 'auto', pseudo = 0.5, corrCut = 0.1 } = {}) {
  const n = Y[0].length;
  const depth = new Array(n).fill(0);
  let hasZero = false;
  for (const r of Y) for (let j = 0; j < n; j++) { depth[j] += r[j]; if (!(r[j] > 0)) hasZero = true; }
  if (depth.some((d) => !(d > 0))) throw new Error('libErr.emptyTable');
  const logDepth = depth.map(Math.log);
  const cache = {};
  const table = (mode) => (cache[mode] ||= clr(Y, depth, mode, pseudo));
  const modeFor = (X, S) => {
    if (!hasZero) return 'none';
    if (zeroMode !== 'auto') return zeroMode;
    const { b, s2 } = olsRow(logDepth, X, S.H, S.n - S.p);
    return b.some((v, k) => k > 0 && studentTwoTailedP(v / Math.sqrt(s2 * S.inv[k][k]), S.n - S.p) <= corrCut) ? 'impute' : 'pseudo';
  };
  return { table, modeFor };
}

function fitPrepared(prep, X) {
  const S = designSolver(X);
  const { n, p, inv, H } = S;
  const df = n - p;
  const zeroMode = prep.modeFor(X, S);
  const rows = prep.table(zeroMode).map((y) => olsRow(y, X, H, df));
  const root = Math.sqrt(n);
  const bias = inv.map((_, k) => (k === 0 ? NaN : kernelMode(rows.map((r) => root * r.b[k])) / root));
  return {
    n, p, df, zeroMode, bias,
    /** log2FC corregido, error estándar, t y p del coeficiente k. */
    coef(k) {
      const lfc = rows.map((r) => r.b[k] - bias[k]);
      const se = rows.map((r) => Math.sqrt(r.s2 * inv[k][k]));
      const stat = lfc.map((v, i) => v / se[i]);
      return { lfc, se, stat, p: stat.map((v) => studentTwoTailedP(v, df)) };
    },
    /** F de que los coeficientes `cols` valen todos cero a la vez. */
    globalF(cols) {
      const Vinv = invert(cols.map((a) => cols.map((b) => inv[a][b])));
      const F = rows.map((r) => {
        const d = cols.map((k) => r.b[k] - bias[k]);
        return d.reduce((s, v, i) => s + v * Vinv[i].reduce((q, w, j) => q + w * d[j], 0), 0) / (r.s2 * cols.length);
      });
      return { F, p: F.map((f) => fDistPValue(f, cols.length, df)), df1: cols.length, df2: df };
    },
  };
}

/**
 * Ajusta LinDA.
 * @param {{ Y:number[][], X:number[][], zeroMode?:'auto'|'pseudo'|'impute', pseudo?:number, corrCut?:number }} o
 *   Y: conteos taxón × muestra, sin taxones ni muestras a cero. X: ver groupDesign().
 */
export function lindaFit({ Y, X, ...opt }) {
  return fitPrepared(prepare(Y, opt), X);
}

/** q de Benjamini-Hochberg de todos los contrastes a la vez: una lista por contraste. */
export function jointQ(pLists) {
  const q = benjaminiHochberg(pLists.flat());
  let at = 0;
  return pLists.map((p) => q.slice(at, (at += p.length)));
}

/** Taxones con algún contraste de grupo significativo (BH conjunto). */
export function countSignificant(fit, groupCols, alpha) {
  const q = jointQ(groupCols.map((k) => fit.coef(k).p));
  let c = 0;
  for (let i = 0; i < q[0].length; i++) if (q.some((col) => col[i] < alpha)) c++;
  return c;
}

/**
 * Análisis completo de una entrada de buildLindaInput(): cada grupo contra la
 * referencia (q conjunto) y, con más de dos grupos, el F global.
 */
export function lindaAnalysis({ Y, groups, levels, ref, extra }) {
  const { X, groupCols } = groupDesign(groups, levels, ref, extra);
  const fit = lindaFit({ Y, X });
  const contrasts = groupCols.map((k, i) => ({ level: levels.filter((l) => l !== ref)[i], ...fit.coef(k) }));
  jointQ(contrasts.map((c) => c.p)).forEach((q, i) => { contrasts[i].q = q; });
  const global = groupCols.length > 1 ? fit.globalF(groupCols) : null;
  if (global) global.q = benjaminiHochberg(global.p);
  return { zeroMode: fit.zeroMode, n: fit.n, df: fit.df, contrasts, global };
}

const factorialRatio = (sizes) => { // n! / ∏ sizes!
  let v = 1, n = 0;
  sizes.forEach((s) => { for (let i = 1; i <= s; i++) { n++; v = v * n / i; } });
  return Math.round(v);
};

/** Reparto como texto, sin importar cómo se llame cada grupo. */
function partitionKey(labels) {
  const id = new Map();
  return labels.map((l) => { if (!id.has(l)) id.set(l, id.size); return id.get(l); }).join(',');
}

/** Repartos distintos del real, sin contar los que solo cambian nombres. */
function otherPartitions(groups, blocks) {
  const per = new Map();
  groups.forEach((g, i) => {
    const b = blocks ? blocks[i] : '';
    if (!per.has(b)) per.set(b, new Map());
    per.get(b).set(g, (per.get(b).get(g) || 0) + 1);
  });
  const labelled = [...per.values()].reduce((v, m) => v * factorialRatio([...m.values()]), 1);
  // los grupos con el mismo tamaño en todos los bloques son intercambiables
  const profile = new Map();
  [...new Set(groups)].forEach((g) => {
    const k = [...per.values()].map((m) => m.get(g) || 0).join(',');
    profile.set(k, (profile.get(k) || 0) + 1);
  });
  const renamings = [...profile.values()].reduce((v, c) => { for (let i = 2; i <= c; i++) v *= i; return v; }, 1);
  return Math.round(labelled / renamings) - 1;
}

/**
 * Prueba de etiquetas barajadas: repite el análisis con los grupos repartidos
 * al azar (dentro de cada bloque, si lo hay) y cuenta cuántos taxones salen
 * significativos. El reparto real se descarta si vuelve a salir.
 * @returns {{ B:number, distinct:number, counts:number[], mean:number, anyPct:number } | null}
 *   null si no hay otro reparto posible.
 */
export function lindaShuffle({ Y, groups, levels, ref, extra = [], blocks = null, B = 200, seed = 42, alpha = 0.05, onSplit, onProgress, ...opt }) {
  const distinct = otherPartitions(groups, blocks);
  if (distinct < 1) return null;
  const prep = prepare(Y, opt);
  const rnd = mulberry32(seed);
  const sets = blocks
    ? [...new Set(blocks)].map((b) => groups.map((_, i) => i).filter((i) => blocks[i] === b))
    : [groups.map((_, i) => i)];
  const real = partitionKey(groups);
  const counts = [];
  while (counts.length < B) {
    const g = groups.slice();
    sets.forEach((idx) => {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [g[idx[i]], g[idx[j]]] = [g[idx[j]], g[idx[i]]];
      }
    });
    if (partitionKey(g) === real) continue;
    if (onSplit) onSplit(g);
    const { X, groupCols } = groupDesign(g, levels, ref, extra);
    // un reparto puede quedar alineado con una covariable: no se puede ajustar
    let c = 0;
    try { c = countSignificant(fitPrepared(prep, X), groupCols, alpha); }
    catch (e) { if (e.message !== 'libErr.singularMatrix') throw e; }
    counts.push(c);
    if (onProgress) onProgress(counts.length, B);
  }
  return {
    B, distinct, counts,
    mean: counts.reduce((a, v) => a + v, 0) / B,
    anyPct: counts.filter((v) => v > 0).length / B * 100,
  };
}
