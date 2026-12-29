// Distancias entre muestras a partir de la tabla de conteos (biblioteca pura,
// sin DOM; la carga también js/workers/statsWorker.js).
//
//   Bray-Curtis  sobre conteos rarefaccionados o proporciones (vegan::vegdist "bray")
//   Jaccard      presencia/ausencia, como `qiime diversity core-metrics`
//                (vegan::vegdist "jaccard", binary = TRUE)
//   Aitchison    euclídea del CLR con pseudoconteo 0,5 y taxones con prevalencia
//                mínima; no rarefacciona
//
// Y = taxón × muestra (conteos). Devuelve claves de error (betaErr.*), no textos.

import { pcoaAxes } from './permdisp.js';

export const BETA_SEED = 42;
export const PSEUDO = 0.5;
export const MIN_PREV = 0.1;
export const BETA_METRICS = ['Bray-Curtis', 'Jaccard', 'Aitchison'];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Semilla propia de cada muestra: quitar otra muestra no cambia su sorteo. */
export function sampleSeed(sid, seed = BETA_SEED) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < sid.length; i++) h = Math.imul(h ^ sid.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Submuestreo sin reemplazo de `depth` lecturas. Recorre las lecturas una vez y
 * se queda con cada una con probabilidad faltan/quedan: todos los subconjuntos
 * de ese tamaño son igual de probables.
 */
export function rarefy(counts, depth, rnd) {
  const out = new Float64Array(counts.length);
  let left = 0;
  for (let i = 0; i < counts.length; i++) left += counts[i];
  let need = depth;
  if (need > left) return null;
  for (let i = 0; i < counts.length && need > 0; i++) {
    let k = 0;
    for (let r = counts[i]; r > 0; r--) {
      if (need > 0 && rnd() * left < need) { k++; need--; }
      left--;
    }
    out[i] = k;
  }
  return out;
}

const square = (n) => Array.from({ length: n }, () => new Array(n).fill(0));

/** Suma por parejas de muestras de f(taxón), recorriendo solo los taxones presentes. */
function pairSums(cols, pair) {
  const n = cols.length, T = n ? cols[0].length : 0;
  const S = square(n);
  const idx = new Int32Array(n);
  for (let t = 0; t < T; t++) {
    let m = 0;
    for (let j = 0; j < n; j++) if (cols[j][t] > 0) idx[m++] = j;
    for (let p = 0; p < m; p++) {
      const a = idx[p], row = S[a], va = cols[a][t];
      for (let q = p + 1; q < m; q++) row[idx[q]] += pair(va, cols[idx[q]][t]);
    }
  }
  return S;
}

function fill(n, f) {
  const D = square(n);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const d = f(i, j); D[i][j] = d; D[j][i] = d; }
  return D;
}

/** cols = una lista por muestra. 1 − 2·Σmín/(Na + Nb) */
export function brayCurtis(cols) {
  const S = pairSums(cols, (a, b) => (a < b ? a : b));
  const tot = cols.map((c) => c.reduce((s, v) => s + v, 0));
  return fill(cols.length, (i, j) => Math.max(0, 1 - (2 * S[i][j]) / (tot[i] + tot[j])));
}

/** Presencia/ausencia: 1 − compartidos / presentes en alguna de las dos */
export function jaccard(cols) {
  const S = pairSums(cols, () => 1);
  const rich = cols.map((c) => c.reduce((s, v) => s + (v > 0 ? 1 : 0), 0));
  return fill(cols.length, (i, j) => 1 - S[i][j] / (rich[i] + rich[j] - S[i][j]));
}

/** Euclídea entre los CLR de (conteo + pseudo) */
export function aitchison(cols, pseudo = PSEUDO) {
  const Z = cols.map((c) => {
    const l = Float64Array.from(c, (v) => Math.log(v + pseudo));
    const m = l.reduce((s, v) => s + v, 0) / l.length;
    for (let i = 0; i < l.length; i++) l[i] -= m;
    return l;
  });
  return fill(cols.length, (i, j) => {
    const a = Z[i], b = Z[j];
    let s = 0;
    for (let t = 0; t < a.length; t++) { const d = a[t] - b[t]; s += d * d; }
    return Math.sqrt(s);
  });
}

/** ¿Están todas las distancias? Con huecos no hay PCoA: contarlos como 0 juntaría muestras que nadie comparó. */
export const isComplete = (D) => D.every((r, i) => D.every((_, j) => i === j || (r[j] != null && Number.isFinite(r[j]))));

/**
 * PCoA con el criterio de scikit-bio (el de QIIME2): los autovalores negativos
 * cuentan como 0 y el porcentaje va sobre la suma de los positivos.
 * @returns {{coords:number[][], proportionExplained:number[], eigvals:number[]}|null}
 */
export function pcoa(D, nAxes = 10) {
  if (!D || D.length < 3 || !isComplete(D)) return null;
  const { pos, eigPos } = pcoaAxes(D);
  const order = eigPos.map((_, k) => k).sort((a, b) => eigPos[b] - eigPos[a]);
  const total = eigPos.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return null;
  const keep = order.slice(0, nAxes);
  // con menos de 3 ejes el módulo no puede dibujar la vista 3D: se completan con ceros
  const pad = Math.max(0, 3 - keep.length);
  const zeros = new Array(pad).fill(0);
  // el signo de cada eje es arbitrario: se fija con la primera muestra que no esté en el 0
  const sign = keep.map((k) => { const v = pos.find((r) => Math.abs(r[k]) > 1e-9); return v && v[k] < 0 ? -1 : 1; });
  return {
    coords: pos.map((r) => keep.map((k, i) => sign[i] * r[k]).concat(zeros)),
    proportionExplained: keep.map((k) => (100 * eigPos[k]) / total).concat(zeros),
    eigvals: keep.map((k) => eigPos[k]).concat(zeros),
  };
}

/** Distancias y su PCoA de una vez (lo que pide la página y corre en el worker). */
export function betaFromCounts(table, opt) {
  const dist = distancesFromCounts(table, opt);
  return { dist, ord: dist.ok ? pcoa(dist.matrix) : null };
}

/** Lecturas por muestra */
export function sampleTotals(Y, nSamples) {
  const tot = new Array(nSamples).fill(0);
  for (const r of Y) for (let j = 0; j < nSamples; j++) tot[j] += r[j];
  return tot;
}

/** Profundidad por defecto: la menor entre las muestras que entran (las vacías no cuentan). */
export function defaultDepth(totals, excluded = []) {
  const v = totals.filter((x, j) => x > 0 && !excluded[j]);
  return v.length ? Math.min(...v) : 0;
}

/**
 * Cuántas muestras quedan si la profundidad sube a la de la 2.ª, 3.ª… muestra con
 * menos lecturas, y qué parte de las lecturas se usa.
 */
export function depthOptions(totals, excluded = [], max = 5) {
  const v = totals.filter((x, j) => x > 0 && !excluded[j]).sort((a, b) => a - b);
  const all = v.reduce((s, x) => s + x, 0);
  return [...new Set(v)].slice(0, max).map((depth) => {
    const kept = v.filter((x) => x >= depth).length;
    return { depth, kept, n: v.length, usedPct: (100 * depth * kept) / all };
  });
}

/**
 * Una matriz de distancias con las opciones elegidas.
 * @param {{Y:number[][], samples:string[], excluded?:boolean[]}} table
 * @param {{metric:string, norm?:'rarefy'|'prop', depth?:number, seed?:number, minPrev?:number, pseudo?:number}} opt
 * @returns {{ok:true, metric, sampleIds:string[], matrix:number[][], lowDepth:string[], empty:string[],
 *   depth:number|null, nTaxa:number, taxaIn:number}|{ok:false, err:string}}
 */
export function distancesFromCounts({ Y, samples, excluded = [] }, opt) {
  const { metric, norm = 'rarefy', seed = BETA_SEED, minPrev = MIN_PREV, pseudo = PSEUDO } = opt;
  if (!BETA_METRICS.includes(metric)) return { ok: false, err: 'betaErr.metric' };
  const tot = sampleTotals(Y, samples.length);
  const empty = samples.filter((_, j) => !excluded[j] && !(tot[j] > 0));
  let use = samples.map((_, j) => j).filter((j) => !excluded[j] && tot[j] > 0);
  let lowDepth = [], depth = null;
  const rarefied = metric !== 'Aitchison' && norm === 'rarefy';
  if (rarefied) {
    depth = Math.floor(opt.depth || defaultDepth(tot, excluded));
    if (!(depth >= 1)) return { ok: false, err: 'betaErr.depth' };
    lowDepth = use.filter((j) => tot[j] < depth).map((j) => samples[j]);
    use = use.filter((j) => tot[j] >= depth);
  }
  if (use.length < 3) return { ok: false, err: 'betaErr.fewSamples' };

  let rows = Y;
  if (metric === 'Aitchison') {
    rows = Y.filter((r) => { let h = 0; for (const j of use) if (r[j] > 0) h++; return h > 0 && h / use.length >= minPrev; });
    if (rows.length < 2) return { ok: false, err: 'betaErr.fewTaxa' };
  }
  const cols = use.map((j) => {
    const c = Float64Array.from(rows, (r) => r[j]);
    if (rarefied) return rarefy(c, depth, mulberry32(sampleSeed(samples[j], seed)));
    if (metric === 'Bray-Curtis') return c.map((v) => v / tot[j]);
    return c;
  });
  const matrix = metric === 'Bray-Curtis' ? brayCurtis(cols) : metric === 'Jaccard' ? jaccard(cols) : aitchison(cols, pseudo);
  let taxaIn = 0;
  for (let t = 0; t < rows.length; t++) if (cols.some((c) => c[t] > 0)) taxaIn++;
  return { ok: true, metric, sampleIds: use.map((j) => samples[j]), matrix, lowDepth, empty, depth, nTaxa: Y.length, taxaIn };
}
