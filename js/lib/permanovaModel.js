// PERMANOVA con covariables y bloques (biblioteca pura, sin DOM).
//
// Efectos marginales como vegan::adonis2(by = "margin"): la SS de cada término
// es la SS residual del modelo sin él menos la del modelo completo. La SS de un
// modelo es tr(H G), con G la matriz de Gower y H la proyección del diseño.
//
// Esquemas de permutación, por término:
//   free     sin bloque: se permutan las muestras (igual que adonis2 2.7.1).
//   within   con bloque, el término varía dentro de algún bloque: el bloque
//            entra en el modelo y se permuta solo dentro de cada bloque.
//   between  con bloque, el grupo es constante en cada bloque: el bloque NO
//            entra en el modelo; se reparten las etiquetas entre bloques enteros.
// Devuelve claves de error (permErr.*, libErr.*), no textos.

import { permanova } from './stats.js';

const EPS = Math.sqrt(2.220446049250313e-16); // el de vegan
const TOL = 1e-7;
const ARR_MAX = 1e15;

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** G = -1/2 J D² J, plano n×n */
function gower(D) {
  const n = D.length;
  const G = new Float64Array(n * n);
  const rm = new Float64Array(n);
  let gm = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = +D[i][j] || 0;
      const a = -0.5 * v * v;
      G[i * n + j] = a; rm[i] += a;
    }
    gm += rm[i]; rm[i] /= n;
  }
  gm /= n * n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) G[i * n + j] += -rm[i] - rm[j] + gm;
  return G;
}

function quad(G, v, n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const o = i * n;
    let r = 0;
    for (let j = 0; j < n; j++) r += G[o + j] * v[j];
    s += v[i] * r;
  }
  return s;
}

const sumQuad = (G, cols, n) => cols.reduce((a, c) => a + quad(G, c, n), 0);

/** Ortonormaliza `cols` (centradas) contra `basis` y entre sí; descarta las redundantes. */
function extend(basis, cols, n) {
  const added = [];
  for (const col of cols) {
    const v = Float64Array.from(col);
    let m = 0;
    for (let i = 0; i < n; i++) m += v[i];
    m /= n;
    let norm0 = 0;
    for (let i = 0; i < n; i++) { v[i] -= m; norm0 += v[i] * v[i]; }
    norm0 = Math.sqrt(norm0);
    for (let pass = 0; pass < 2; pass++) {
      for (const b of basis.concat(added)) {
        let d = 0;
        for (let i = 0; i < n; i++) d += v[i] * b[i];
        for (let i = 0; i < n; i++) v[i] -= d * b[i];
      }
    }
    let nr = 0;
    for (let i = 0; i < n; i++) nr += v[i] * v[i];
    nr = Math.sqrt(nr);
    if (!(nr > TOL * norm0) || nr < 1e-12) continue;
    for (let i = 0; i < n; i++) v[i] /= nr;
    added.push(v);
  }
  return added;
}

function levelsOf(vals) {
  const out = [];
  const seen = new Set();
  for (const v of vals) { const k = String(v); if (!seen.has(k)) { seen.add(k); out.push(k); } }
  return out;
}

/** columnas de diseño: numérica → 1; categórica → nivel-1 columnas (tratamiento) */
function makeCols(vals, type, levels) {
  const n = vals.length;
  if (type === 'num') return [Float64Array.from(vals, Number)];
  return levels.slice(1).map((lv) => {
    const c = new Float64Array(n);
    for (let i = 0; i < n; i++) c[i] = String(vals[i]) === lv ? 1 : 0;
    return c;
  });
}

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
}

/** log del número de repartos distintos con esos tamaños de clase */
function logMultinomial(counts) {
  let tot = 0, s = 0;
  for (const c of counts) {
    for (let k = 2; k <= c; k++) s -= Math.log(k);
    tot += c;
  }
  for (let k = 2; k <= tot; k++) s += Math.log(k);
  return s;
}

function countOf(labels) {
  const m = new Map();
  for (const l of labels) m.set(l, (m.get(l) || 0) + 1);
  return [...m.values()];
}

/**
 * Repartos que solo cambian los nombres entre niveles con los mismos recuentos
 * (por estrato): parten igual las muestras y dan la misma F que el observado.
 * `strata`: las etiquetas de cada estrato (dentro de bloques, una lista por bloque).
 */
function sameF(strata) {
  const profile = new Map();
  strata.forEach((labels, s) => labels.forEach((l) => {
    let p = profile.get(l);
    if (!p) profile.set(l, (p = strata.map(() => 0)));
    p[s]++;
  }));
  const same = new Map();
  let f = 1;
  for (const p of profile.values()) {
    const k = p.join();
    const m = (same.get(k) || 0) + 1;
    same.set(k, m);
    f *= m;
  }
  return f;
}

function arrangementsOf(logv) {
  return logv > Math.log(ARR_MAX) ? Infinity : Math.round(Math.exp(logv));
}

/**
 * @param {number[][]} D  distancias n×n
 * @param {{group:(string|number)[], covariates?:{name:string,type:'num'|'cat',values:any[]}[],
 *          block?:(string|number)[]|null, groupName?:string, blockName?:string}} spec
 * @param {{permutations?:number, seed?:number}} [opt]
 */
export function permanovaModel(D, spec, opt = {}) {
  const perms = Math.max(0, Math.floor(opt.permutations != null ? opt.permutations : 999));
  const seed = opt.seed != null ? opt.seed : 0x5152;
  const n = D.length;
  const group = spec.group || [];
  const covs = spec.covariates || [];
  const block = spec.block || null;
  const gName = spec.groupName || 'group';
  const bName = spec.blockName || 'block';
  if (!n || group.length !== n || (block && block.length !== n) || covs.some((c) => c.values.length !== n)) {
    return { error: 'libErr.size' };
  }
  const gLevels = levelsOf(group);
  if (gLevels.length < 2) return { error: 'libErr.twoGroups' };
  if (gLevels.length >= n) return { error: 'libErr.noReplicates' };
  for (const c of covs) {
    if (c.type === 'num' && c.values.some((v) => !Number.isFinite(Number(v)))) return { error: 'permErr.badValue', term: c.name };
  }

  // bloques
  let blockIdx = null, nb = 0, blockMembers = [];
  if (block) {
    const bl = levelsOf(block);
    nb = bl.length;
    const m = new Map(bl.map((b, i) => [b, i]));
    blockIdx = Int32Array.from(block, (b) => m.get(String(b)));
    blockMembers = bl.map(() => []);
    for (let i = 0; i < n; i++) blockMembers[blockIdx[i]].push(i);
  }
  const variesWithin = (vals) => blockMembers.some((mem) => mem.some((i) => String(vals[i]) !== String(vals[mem[0]])));

  const G = gower(D);
  let SST = 0;
  for (let i = 0; i < n; i++) SST += G[i * n + i];

  // sin covariables ni bloque: el método de siempre, sin cambiar un dígito
  if (!covs.length && !block) {
    const r = permanova(D, group, { permutations: perms, seed });
    if (r.error) return r;
    const counts = r.groupSizes;
    const arr = arrangementsOf(logMultinomial(counts));
    return {
      n, scheme: 'free', nBlocks: 0, permutations: perms, arrangements: arr, pMin: sameF([group.map(String)]) / arr,
      terms: [{ kind: 'group', name: gName, df: r.df1, SS: r.SSa, R2: r.R2, F: r.F, p: r.p, scheme: 'free' }],
      residual: { df: r.df2, SS: r.SSw, R2: 1 - r.R2 },
      total: { df: r.df1 + r.df2, SS: r.SSt },
      F: r.F, p: r.p, R2: r.R2, groupLevels: r.groups, groupSizes: r.groupSizes,
    };
  }

  // esquema global
  const groupVaries = block ? variesWithin(group) : false;
  const mode = !block ? 'free' : (groupVaries ? 'within' : 'between');

  const terms = [{ kind: 'group', name: gName, cols: makeCols(group, 'cat', gLevels), vals: group, type: 'cat', levels: gLevels }];
  covs.forEach((c) => {
    const lv = c.type === 'cat' ? levelsOf(c.values) : null;
    terms.push({ kind: 'cov', name: c.name, cols: makeCols(c.values, c.type, lv), vals: c.values, type: c.type, levels: lv });
  });
  let blockTerm = null;
  if (block) {
    const bl = levelsOf(block);
    blockTerm = { kind: 'block', name: bName, cols: makeCols(block, 'cat', bl), vals: block, type: 'cat', levels: bl };
    if (mode === 'within') terms.push(blockTerm);
  }

  if (mode === 'between') {
    // cada grupo necesita 2 o más bloques
    const per = new Map();
    for (let b = 0; b < nb; b++) {
      const g = String(group[blockMembers[b][0]]);
      per.set(g, (per.get(g) || 0) + 1);
    }
    if ([...per.values()].some((c) => c < 2)) return { error: 'permErr.blockReplicates' };
  }

  // bases: modelo completo y sin cada término
  const buildBasis = (list) => list.reduce((b, t) => b.concat(extend(b, t.cols, n)), []);
  const full = buildBasis(terms);
  terms.forEach((t, k) => {
    const red = buildBasis(terms.filter((_, i) => i !== k));
    t.red = red;
    t.added = extend(red, t.cols, n);
    t.df = t.added.length;
    t.SS = sumQuad(G, t.added, n);
  });
  // colineal: primero covariables, luego bloque, al final el grupo
  const order = [...terms.filter((t) => t.kind === 'cov'), ...terms.filter((t) => t.kind === 'block'), terms[0]];
  const alias = order.find((t) => t.df === 0);
  if (alias) return { error: 'permErr.aliased', term: alias.name };
  const dfRes = n - 1 - full.length;
  if (dfRes < 1) return { error: 'permErr.noResidual' };
  const SSfull = sumQuad(G, full, n);
  const SSres = SST - SSfull;
  const Fof = (SS, df, ssr, dfr) => (SS / df) / (ssr / dfr);

  let nestedBlock = null;
  if (mode === 'between') {
    const add = extend(full, blockTerm.cols, n);
    if (add.length) nestedBlock = { kind: 'block', name: bName, df: add.length, SS: sumQuad(G, add, n), scheme: null, nested: true };
  }

  // esquema de cada término
  terms.forEach((t) => {
    if (t.kind === 'block') { t.scheme = null; return; }
    if (mode === 'free') t.scheme = 'free';
    else if (mode === 'within') t.scheme = 'within';
    else if (t.kind === 'group') t.scheme = 'between';
    else t.scheme = variesWithin(t.vals) ? 'within' : 'between';
  });

  // en `between` el residual de referencia es el del modelo sin bloque
  terms.forEach((t) => { t.F = t.kind === 'block' ? null : Fof(t.SS, t.df, SSres, dfRes); t.p = null; });

  if (perms > 0) {
    const rnd = mulberry(seed);

    // --- free y within: el diseño queda fijo, se permutan las filas de la base
    const fw = terms.filter((t) => t.scheme === 'free' || t.scheme === 'within');
    for (const scheme of ['free', 'within']) {
      const sel = fw.filter((t) => t.scheme === scheme);
      if (!sel.length) continue;
      const idx = new Int32Array(n);
      const ge = sel.map(() => 0);
      const g = new Float64Array(n);
      const qsum = (cols) => {
        let s = 0;
        for (const c of cols) { for (let i = 0; i < n; i++) g[i] = c[idx[i]]; s += quad(G, g, n); }
        return s;
      };
      for (let k = 0; k < perms; k++) {
        if (scheme === 'free') {
          const a = Array.from({ length: n }, (_, i) => i);
          shuffle(a, rnd);
          for (let i = 0; i < n; i++) idx[i] = a[i];
        } else {
          for (const mem of blockMembers) {
            const a = mem.slice();
            shuffle(a, rnd);
            mem.forEach((pos, j) => { idx[pos] = a[j]; });
          }
        }
        const sf = qsum(full);
        const rf = SST - sf;
        sel.forEach((t, s) => {
          const ss = sf - qsum(t.red);
          if (Fof(ss, t.df, rf, dfRes) >= t.F - EPS) ge[s]++;
        });
      }
      sel.forEach((t, s) => { t.p = (ge[s] + 1) / (perms + 1); });
    }

    // --- between: se reparten los valores del término entre bloques enteros
    for (const t of terms.filter((x) => x.scheme === 'between')) {
      const blockVal = blockMembers.map((mem) => t.vals[mem[0]]);
      const redK = t.red.length;
      const redSS = sumQuad(G, t.red, n);
      let ge = 0, valid = 0;
      for (let k = 0; k < perms; k++) {
        const bv = blockVal.slice();
        shuffle(bv, rnd);
        const vals = Array.from({ length: n }, (_, i) => bv[blockIdx[i]]);
        const add = extend(t.red, makeCols(vals, t.type, t.levels), n);
        const dfr = n - 1 - redK - add.length;
        // reparto confundido con las otras variables: no se puede estimar y no cuenta
        if (add.length < t.df || dfr < 1) continue;
        valid++;
        const ss = sumQuad(G, add, n);
        if (Fof(ss, add.length, SST - redSS - ss, dfr) >= t.F - EPS) ge++;
      }
      t.p = (ge + 1) / (valid + 1);
    }
  }

  // repartos posibles del grupo
  const strata = mode === 'free' ? [group.map(String)]
    : mode === 'within' ? blockMembers.map((mem) => mem.map((i) => String(group[i])))
      : [blockMembers.map((mem) => String(group[mem[0]]))];
  let logArr;
  if (mode === 'free') logArr = logMultinomial(countOf(group.map(String)));
  else if (mode === 'within') logArr = blockMembers.reduce((a, mem) => a + logMultinomial(countOf(mem.map((i) => String(group[i])))), 0);
  else logArr = logMultinomial(countOf(blockMembers.map((mem) => String(group[mem[0]]))));
  const arr = arrangementsOf(logArr);

  const outTerms = terms.map((t) => ({
    kind: t.kind, name: t.name, df: t.df, SS: t.SS, R2: t.SS / SST,
    F: t.F, p: t.p, scheme: t.scheme,
  }));
  if (nestedBlock) outTerms.push({ ...nestedBlock, R2: nestedBlock.SS / SST, F: null, p: null });
  return {
    n, scheme: terms[0].scheme, nBlocks: nb, permutations: perms, arrangements: arr, pMin: sameF(strata) / arr,
    terms: outTerms,
    residual: { df: dfRes, SS: SSres, R2: SSres / SST },
    total: { df: n - 1, SS: SST },
    F: terms[0].F, p: terms[0].p, R2: terms[0].SS / SST,
    groupLevels: gLevels, groupSizes: gLevels.map((l) => group.filter((g) => String(g) === l).length),
  };
}

/** 'free' | 'within' | 'between' | 'mixed', según las variables cambien o no dentro de cada bloque. */
export function permutationScheme(vars, block) {
  if (!block) return 'free';
  const first = new Map();
  block.forEach((b, i) => { if (!first.has(String(b))) first.set(String(b), i); });
  const varies = vars.map((v) => block.some((b, i) => String(v.values[i]) !== String(v.values[first.get(String(b))])));
  return varies.every(Boolean) ? 'within' : varies.some(Boolean) ? 'mixed' : 'between';
}

/**
 * Test de permutaciones de una ordenación restringida (dbRDA; la RDA entra con
 * las distancias euclídeas de su Y): modelo completo y efecto marginal de cada
 * variable, sin grupo principal. Devuelve claves de error, como permanovaModel.
 *
 * scheme: free (sin bloque), between (todas las variables constantes en cada
 * bloque: se reparten bloques enteros), within (todas varían dentro: el bloque
 * entra en el modelo y se permuta dentro) y mixed (hay F, no hay p).
 *
 * @param {number[][]} D  distancias n×n
 * @param {{vars:{name:string,type:'num'|'cat',values:any[]}[], block?:any[]|null}} spec
 * @param {{permutations?:number, seed?:number}} [opt]
 */
export function constraintTest(D, spec, opt = {}) {
  const perms = Math.max(0, Math.floor(opt.permutations != null ? opt.permutations : 999));
  const rnd = mulberry(opt.seed != null ? opt.seed : 0x5152);
  const n = D.length;
  const vars = spec.vars || [];
  const block = spec.block || null;
  if (!vars.length) return { error: 'libErr.noVariables' };
  if (!n || (block && block.length !== n) || vars.some((v) => v.values.length !== n)) return { error: 'libErr.size' };
  if (D.some((r, i) => r.some((v, j) => i !== j && (v == null || !Number.isFinite(Number(v)))))) return { error: 'libErr.incompleteMatrix' };

  const terms = [];
  for (const v of vars) {
    if (v.type === 'num' && v.values.some((x) => !Number.isFinite(Number(x)))) return { error: 'permErr.badValue', term: v.name };
    const distinct = levelsOf(v.values);
    if (distinct.length < 2) return { error: 'permErr.constant', term: v.name };
    const levels = v.type === 'cat' ? distinct : null;
    terms.push({ name: v.name, type: v.type, levels, vals: v.values, cols: makeCols(v.values, v.type, levels) });
  }

  let blockIdx = null, blockMembers = [], blockLevels = [];
  if (block) {
    blockLevels = levelsOf(block);
    const m = new Map(blockLevels.map((b, i) => [b, i]));
    blockIdx = Int32Array.from(block, (b) => m.get(String(b)));
    blockMembers = blockLevels.map(() => []);
    for (let i = 0; i < n; i++) blockMembers[blockIdx[i]].push(i);
  }
  const nb = blockMembers.length;
  const scheme = permutationScheme(vars, block);

  const G = gower(D);
  let SST = 0;
  for (let i = 0; i < n; i++) SST += G[i * n + i];

  const basisOf = (start, list) => list.reduce((b, t) => b.concat(extend(b, t.cols, n)), start);
  const base = scheme === 'within' ? extend([], makeCols(block, 'cat', blockLevels), n) : [];
  const full = basisOf(base, terms);
  const SSbase = sumQuad(G, base, n);
  const SSfull = sumQuad(G, full, n);
  terms.forEach((t, k) => {
    t.red = basisOf(base, terms.filter((_, i) => i !== k));
    const added = extend(t.red, t.cols, n);
    t.df = added.length;
    t.SS = sumQuad(G, added, n);
  });
  // de atrás adelante: se nombra la columna repetida más reciente
  const alias = [...terms].reverse().find((t) => t.df === 0);
  if (alias) return { error: 'permErr.aliased', term: alias.name };
  const df = full.length - base.length;
  const dfRes = n - 1 - full.length;
  if (scheme === 'between' && nb - 1 - df < 1) return { error: 'permErr.noResidualBlocks', b: nb };
  if (dfRes < 1) return { error: 'permErr.noResidual' };
  const SSm = SSfull - SSbase;
  const SSres = SST - SSfull;
  const Fof = (SS, d, ssr, dfr) => (SS / d) / (ssr / dfr);
  const F = Fof(SSm, df, SSres, dfRes);
  terms.forEach((t) => { t.F = Fof(t.SS, t.df, SSres, dfRes); t.p = null; });

  let p = null;
  if (perms > 0 && (scheme === 'free' || scheme === 'within')) {
    const idx = new Int32Array(n);
    const g = new Float64Array(n);
    const qsum = (cols) => {
      let s = 0;
      for (const c of cols) { for (let i = 0; i < n; i++) g[i] = c[idx[i]]; s += quad(G, g, n); }
      return s;
    };
    const groups = scheme === 'free' ? [Array.from({ length: n }, (_, i) => i)] : blockMembers;
    let geModel = 0;
    const ge = terms.map(() => 0);
    for (let k = 0; k < perms; k++) {
      for (const mem of groups) {
        const a = mem.slice();
        shuffle(a, rnd);
        mem.forEach((pos, j) => { idx[pos] = a[j]; });
      }
      const sf = qsum(full);
      const rf = SST - sf;
      if (Fof(sf - SSbase, df, rf, dfRes) >= F - EPS) geModel++;
      terms.forEach((t, s) => { if (Fof(sf - qsum(t.red), t.df, rf, dfRes) >= t.F - EPS) ge[s]++; });
    }
    p = (geModel + 1) / (perms + 1);
    terms.forEach((t, s) => { t.p = (ge[s] + 1) / (perms + 1); });
  } else if (perms > 0 && scheme === 'between') {
    // valores del término repartidos entre bloques según `order`
    const moved = (t, order) => makeCols(Array.from({ length: n }, (_, i) => t.vals[blockMembers[order[blockIdx[i]]][0]]), t.type, t.levels);
    const newOrder = () => { const o = blockMembers.map((_, i) => i); shuffle(o, rnd); return o; };
    // p entre los repartos estimables: los confundidos con las otras variables no cuentan
    const pOf = (red, redSS, colsOf, minDf, obs) => {
      let ge = 0, valid = 0;
      for (let k = 0; k < perms; k++) {
        const add = extend(red, colsOf(newOrder()), n);
        const dfr = n - 1 - red.length - add.length;
        if (add.length < minDf || dfr < 1) continue;
        valid++;
        const ss = sumQuad(G, add, n);
        if (Fof(ss, add.length, SST - redSS - ss, dfr) >= obs - EPS) ge++;
      }
      return (ge + 1) / (valid + 1);
    };
    p = pOf([], 0, (order) => terms.flatMap((t) => moved(t, order)), df, F);
    for (const t of terms) t.p = pOf(t.red, sumQuad(G, t.red, n), (order) => moved(t, order), t.df, t.F);
  }

  // repartos posibles de las filas de variables
  const rowKey = (i) => JSON.stringify(terms.map((t) => String(t.vals[i])));
  const logArr = scheme === 'within'
    ? blockMembers.reduce((a, mem) => a + logMultinomial(countOf(mem.map(rowKey))), 0)
    : scheme === 'between'
      ? logMultinomial(countOf(blockMembers.map((mem) => rowKey(mem[0]))))
      : logMultinomial(countOf(Array.from({ length: n }, (_, i) => rowKey(i))));
  const arr = arrangementsOf(logArr);
  // con varias variables las simetrías son otras: se deja la cota 1 / repartos
  let sym = 1;
  if (terms.length === 1 && terms[0].type === 'cat') {
    const vals = terms[0].vals.map(String);
    sym = sameF(scheme === 'within' ? blockMembers.map((mem) => mem.map((i) => vals[i]))
      : [scheme === 'between' ? blockMembers.map((mem) => vals[mem[0]]) : vals]);
  }

  const R2 = SSm / SST;
  return {
    n, scheme, nBlocks: nb, permutations: perms, arrangements: arr, pMin: sym / arr,
    terms: terms.map((t) => ({ name: t.name, df: t.df, SS: t.SS, F: t.F, p: t.p })),
    model: { df, SS: SSm, F, p, R2, adjR2: block ? null : 1 - (1 - R2) * (n - 1) / (n - df - 1) },
    residual: { df: dfRes, SS: SSres },
    total: { df: n - 1, SS: SST },
    noTest: scheme === 'mixed' ? 'permErr.mixedBlock' : null,
  };
}
