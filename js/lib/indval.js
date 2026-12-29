// IndVal.g (De Cáceres y Legendre 2009) como indicspecies::multipatt con
// duleg = TRUE: biblioteca pura, comprobada en tests/indval-r.mjs.
//
//   A = media del taxón en el grupo / suma de sus medias en todos los grupos
//   B = fracción de muestras del grupo en las que aparece
//   estadístico = √(A·B); de cada taxón se queda el grupo que lo maximiza
//
// p = (1 + permutaciones con un máximo ≥ el observado) / (1 + permutaciones),
// q de Benjamini-Hochberg entre taxones. Con bloque: si el grupo es constante
// en cada uno se reparten bloques enteros; si no, se baraja dentro de cada uno.

import { benjaminiHochberg } from './stats.js';

// sumas de los mismos números en otro orden difieren en la última cifra
const TIE = 1e-10;

/**
 * @param {{headers:string[], rows:Object[]}} table  muestras en filas
 * @param {{keep?:(id:string)=>boolean, skip?:(header:string)=>boolean}} [opt]
 *   `skip` quita la columna de la salida, pero cuenta en el total de la muestra
 */
export function relativeMatrix(table, opt = {}) {
  const [key, ...cols] = table.headers;
  const out = opt.skip ? cols.filter((h) => !opt.skip(h)) : cols;
  const samples = [], rel = [], totals = [];
  let isCounts = true;
  table.rows.forEach((row) => {
    const id = String(row[key]).trim();
    if (opt.keep && !opt.keep(id)) return;
    let total = 0;
    for (const h of cols) {
      const v = parseFloat(row[h]) || 0;
      if (!Number.isInteger(v)) isCounts = false;
      total += v;
    }
    if (!(total > 0)) return;
    samples.push(id); totals.push(total);
    rel.push(out.map((h) => (parseFloat(row[h]) || 0) / total));
  });
  return { samples, taxa: out, rel, totals, isCounts };
}

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const logFact = (n) => { let s = 0; for (let k = 2; k <= n; k++) s += Math.log(k); return s; };

/**
 * Repartos distintos y p mínimo. Los repartos que solo intercambian los nombres
 * de grupos con el mismo número de unidades en cada bloque dan el mismo máximo.
 * `strata`: por cada bloque permutable, el grupo de cada una de sus piezas.
 */
function countArrangements(strata, k) {
  let log = 0;
  const profile = Array.from({ length: k }, () => []);
  for (const labels of strata) {
    const c = new Array(k).fill(0);
    labels.forEach((g) => c[g]++);
    log += logFact(labels.length);
    c.forEach((n, g) => { log -= logFact(n); profile[g].push(n); });
  }
  const same = new Map();
  profile.forEach((p) => { const key = p.join(','); same.set(key, (same.get(key) || 0) + 1); });
  let logSym = 0;
  for (const m of same.values()) logSym += logFact(m);
  const arrangements = log > Math.log(1e15) ? Infinity : Math.round(Math.exp(log));
  return { arrangements, pMin: Math.exp(logSym - log) };
}

/**
 * @param {{rel:number[][], groups:string[], block?:string[]|null, permutations?:number,
 *          seed?:number, minPrev?:number, keepOrders?:boolean}} o
 *   `rel` muestra × taxón; `minPrev` fracción mínima de muestras con el taxón,
 *   sin mirar los grupos
 */
export function indvalTest(o) {
  const { rel, block = null } = o;
  const n = rel.length;
  const perms = Math.max(0, Math.floor(o.permutations ?? 999));
  const names = [...new Set(o.groups)].sort();
  const k = names.length;
  if (k < 2) return { error: 'libErr.twoGroups' };
  if (k >= n) return { error: 'libErr.noReplicates' };
  const g = Int32Array.from(o.groups, (x) => names.indexOf(x));

  // bloques
  let scheme = 'free', members = [[...Array(n).keys()]], blockOf = null, blockGroup = null;
  if (block) {
    const ids = [...new Set(block)];
    blockOf = Int32Array.from(block, (b) => ids.indexOf(b));
    members = ids.map(() => []);
    for (let i = 0; i < n; i++) members[blockOf[i]].push(i);
    scheme = members.some((m) => m.some((i) => g[i] !== g[m[0]])) ? 'within' : 'between';
    if (scheme === 'between') {
      blockGroup = members.map((m) => g[m[0]]);
      if (names.some((_, gi) => blockGroup.filter((x) => x === gi).length < 2)) return { error: 'permErr.blockReplicates' };
    }
  }
  const count = countArrangements(scheme === 'between' ? [blockGroup] : members.map((m) => m.map((i) => g[i])), k);

  // solo los valores > 0 de cada taxón
  const nTaxa = n ? rel[0].length : 0;
  const tested = [];
  const need = Math.max(1, Math.ceil((o.minPrev ?? 0.1) * n - 1e-9));
  for (let j = 0; j < nTaxa; j++) {
    const at = [], val = [];
    for (let i = 0; i < n; i++) if (rel[i][j] > 0) { at.push(i); val.push(rel[i][j]); }
    if (at.length >= need) tested.push({ taxon: j, at, val });
  }

  const size = new Float64Array(k), sum = new Float64Array(k), pres = new Float64Array(k);
  const sizes = (lab) => { size.fill(0); for (let i = 0; i < n; i++) size[lab[i]]++; };
  const best = (t, lab) => {
    sum.fill(0); pres.fill(0);
    for (let x = 0; x < t.at.length; x++) { const gi = lab[t.at[x]]; sum[gi] += t.val[x]; pres[gi]++; }
    let all = 0;
    for (let gi = 0; gi < k; gi++) all += sum[gi] / size[gi];
    let stat = -1, A = 0, B = 0, group = 0;
    for (let gi = 0; gi < k; gi++) {
      const a = sum[gi] / size[gi] / all, b = pres[gi] / size[gi], s = Math.sqrt(a * b);
      if (s > stat) { stat = s; A = a; B = b; group = gi; }
    }
    return { stat, A, B, group };
  };

  sizes(g);
  const rows = tested.map((t) => { const r = best(t, g); return { taxon: t.taxon, A: r.A, B: r.B, stat: r.stat, group: names[r.group] }; });

  const rnd = mulberry(o.seed ?? 42);
  const atLeast = new Array(tested.length).fill(1);
  const orders = o.keepOrders ? [] : null;
  const lab = new Int32Array(n);
  for (let p = 0; p < perms; p++) {
    let order = null;
    if (scheme === 'between') {
      const bg = shuffle(blockGroup.slice(), rnd);
      for (let i = 0; i < n; i++) lab[i] = bg[blockOf[i]];
      if (orders) {
        // como permutación de muestras para R: a cada una, una muestra del grupo que le toca
        const pool = names.map((_, gi) => []);
        for (let i = 0; i < n; i++) pool[g[i]].push(i);
        order = Array.from(lab, (gi) => pool[gi][0]);
      }
    } else {
      order = [...Array(n).keys()];
      for (const m of members) {
        const s = shuffle(m.slice(), rnd);
        m.forEach((i, x) => { order[i] = s[x]; });
      }
      for (let i = 0; i < n; i++) lab[i] = g[order[i]];
    }
    if (orders) orders.push(order);
    sizes(lab);
    tested.forEach((t, x) => { if (best(t, lab).stat >= rows[x].stat - TIE) atLeast[x]++; });
  }
  const p = atLeast.map((c) => c / (perms + 1));
  const q = benjaminiHochberg(p);
  rows.forEach((r, x) => { r.p = p[x]; r.q = q[x]; });

  return { groups: names, rows, nTaxa, scheme, permutations: perms, ...count, ...(orders ? { orders } : {}) };
}
