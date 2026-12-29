// js/lib/cooccurrence.js — escala CLR modificada contra vegan, corrección de p contra
// p.adjust, y la prueba que decide si la red vale: con taxones barajados por separado
// no hay ninguna relación, así que toda arista es falsa.

import { stats, exampleCounts, verify, done, tmp } from './_shared.mjs';
import { modifiedClr, correctPairs, MIN_PAIR_N } from '../../js/lib/cooccurrence.js';

const { spearman, pearson } = await stats();
const { samples, taxa, matrix } = await exampleCounts();
let ok = true;
const check = (name, pass, extra = '') => { console.log((pass ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  ' + extra : '')); if (!pass) ok = false; };
const asMaps = (M, cols) => Object.fromEntries(M.map((r, i) => ['t' + i, new Map(r.map((v, s) => [cols[s], v]))]));

console.log('--- 1. CLR contra vegan::decostand(method = "rclr") ---');
{
  const C = modifiedClr(asMaps(matrix, samples));
  // salida de R. Por muestra: suma de cuadrados de los valores observados; y la primera muestra entera
  const js = samples.map((s) => matrix.reduce((a, r, i) => a + (r[samples.indexOf(s)] > 0 ? C['t' + i].get(s) ** 2 : 0), 0));
  const first = matrix.map((r, i) => (r[0] > 0 ? C['t' + i].get(samples[0]) : null)).filter((v) => v !== null).slice(0, 12);
  const GOLDEN = [
    634.6881956248615, 557.5050466365966, 610.2522901464185, 625.055782981188, 642.6820366071795, 582.5724951137748, 670.0550726976733,
    589.969613501013, 611.8759329145809, 533.518546940708, 520.4981921589441, 579.4891129253069, 653.964609496321, 561.0277078465185,
    626.8388328265695, 620.532417391052, 572.9327858954566, 524.7974902924532, 604.4254842935418, 568.8485606414113, 492.465302599169,
    574.4550397417324, 555.2343521538957, 475.17836499257936, 528.8206664898285, 534.7977369768005, 585.0759327019387, 544.6586385975695,
    551.8374695532583, 561.3979971156273, 583.7718820757341, 491.9341575806574, 576.8137658311674, 596.9996267805848, 492.33888647513334,
    551.7144626406221, 601.3317572947108, 587.9103742520426, 612.6867693681925, 579.6480750633921, 537.6572009708874, 578.8496159275954,
    -1.5604588749073045, 3.177686993771586, -0.9850947300037429, -1.1927340947819873, -1.9659239830154691, 1.3956081422542552, -0.20233539075411056,
    -2.6590711635754145, -1.8117733031882108, -0.7619511786895332, 0.41670381765211273, 0.9785149961509716,
  ];
  if (!verify({
    name: 'rclr', js: [...js, ...first], golden: GOLDEN, tol: 1e-10, rPkg: 'vegan',
    rScript: () => `x <- t(as.matrix(jsonlite::fromJSON("${tmp('clr.json', JSON.stringify(matrix))}")))
r <- suppressWarnings(vegan::decostand(x, "rclr", impute = FALSE))
r[x == 0] <- NA
cat(jsonlite::toJSON(c(unname(rowSums(r^2, na.rm = TRUE)), unname(r[1, x[1, ] > 0][1:12])), digits = 17))`,
  })) ok = false;

  const all = Object.values(C).flatMap((m) => [...m.values()]);
  const zeros = matrix.flatMap((r, i) => r.map((v, s) => (v > 0 ? null : C['t' + i].get(samples[s])))).filter((v) => v !== null);
  check('los ceros quedan todos empatados y por debajo de cualquier valor observado', new Set(zeros).size === 1 && all.filter((v) => v < zeros[0] + 1 - 1e-12).length === zeros.length, zeros.length + ' ceros');
  const P = modifiedClr(asMaps(matrix.map((r) => r.map((v, s) => (v / matrix.reduce((a, q) => a + q[s], 0)) * 100)), samples));
  check('da igual partir de conteos que de porcentajes', taxa.every((_, i) => samples.every((s) => Math.abs(P['t' + i].get(s) - C['t' + i].get(s)) < 1e-9)));
  const E = modifiedClr({ a: new Map([['x', 0], ['y', 3]]), b: new Map([['x', 0], ['y', 1]]) });
  check('una muestra vacía se queda fuera, sin NaN', !E.a.has('x') && E.a.size === 1 && isFinite(E.b.get('y')));
}

console.log('--- 2. Corrección de p ---');
{
  const pairs = [0.001, 0.01, 0.02, 0.04, 0.3, 0.8].map((p) => ({ p, n: 12 })).concat([{ p: 0, n: MIN_PAIR_N - 1 }, { p: NaN, n: 12 }]);
  const m = correctPairs(pairs);
  // p.adjust(c(0.001, 0.01, 0.02, 0.04, 0.3, 0.8), "BH")
  const R = [0.006, 0.03, 0.04, 0.06, 0.36, 0.8];
  check('q igual que p.adjust(..., "BH") de R', m === 6 && R.every((v, i) => Math.abs(pairs[i].q - v) < 1e-12), pairs.map((x) => x.q).join(' '));
  check('una pareja con pocas muestras no se prueba ni cuenta, aunque su p sea 0', Number.isNaN(pairs[6].q) && Number.isNaN(pairs[7].q));
}

console.log('--- 3. Barajado: aristas falsas por red (|r| ≥ 0,3 y q ≤ 0,05; 190 parejas) ---');
let seed = 20261229;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const poisson = (l) => { if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss())); const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
const shuffled = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const total = (M, s) => M.reduce((a, r) => a + r[s], 0);

/** Media de aristas falsas con la escala CLR y con porcentajes, sobre B tablas sin relaciones. */
function falseEdges(rel, depth, { method, dominant, B = 40, top = 20 }) {
  const S = depth.length, cols = depth.map((_, s) => 's' + s), out = { clr: 0, pct: 0 };
  for (let b = 0; b < B; b++) {
    const A = rel.map(shuffled);
    if (dominant) for (let s = 0; s < S; s++) { const rest = total(A, s) - A[0][s], share = 0.2 + 0.6 * rnd(); A[0][s] = rest * share / (1 - share); }
    const T = depth.map((_, s) => total(A, s));
    const counts = A.map((r) => r.map((v, s) => poisson((v / T[s]) * depth[s])));
    const D = depth.map((_, s) => total(counts, s) || 1);
    const pct = counts.map((r) => r.map((v, s) => v / D[s]));
    const idx = pct.map((r, i) => [r.reduce((a, v) => a + v, 0), i]).sort((x, y) => y[0] - x[0]).slice(0, top).map((x) => x[1]);
    const C = modifiedClr(asMaps(counts, cols));
    const edges = (rows) => {
      const pairs = [];
      for (let i = 0; i < top; i++) for (let j = i + 1; j < top; j++) pairs.push(method(rows[i], rows[j]));
      correctPairs(pairs);
      return pairs.filter((x) => Math.abs(x.r) >= 0.3 && x.q <= 0.05).length;
    };
    out.clr += edges(idx.map((i) => cols.map((c) => C['t' + i].get(c)))) / B;
    out.pct += edges(idx.map((i) => pct[i])) / B;
  }
  return out;
}
const depth = samples.map((_, s) => total(matrix, s));
const rel = matrix.map((r) => r.map((v, s) => v / depth[s])).filter((r) => r.some((v) => v > 0)).sort((a, b) => b.reduce((x, v) => x + v, 0) - a.reduce((x, v) => x + v, 0));
// tabla dispersa, como una de ASV: 400 taxones, casi todos ausentes en la mayoría de las muestras
const sparse = Array.from({ length: 400 }, (_, i) => { const base = Math.exp(-i / 60), prev = 0.1 + 0.35 * rnd(); return Array.from({ length: 30 }, () => (rnd() < prev ? base * Math.exp(1.2 * gauss()) : 0)); });
const sparseDepth = sparse[0].map(() => 8000 + Math.round(20000 * rnd()));
for (const method of [spearman, pearson]) {
  const a = falseEdges(rel, depth, { method }), d = falseEdges(rel, depth, { method, dominant: true }), z = falseEdges(sparse, sparseDepth, { method });
  const f = (x) => 'CLR ' + x.clr.toFixed(2) + ' · porcentajes ' + x.pct.toFixed(2);
  check(method.name + ', tabla del ejemplo: menos de una por red', a.clr < 1, f(a));
  check(method.name + ', con un género al 20-80 % de las lecturas: menos de una', d.clr < 1, f(d));
  check(method.name + ': ese mismo caso falla con porcentajes, o sea que la prueba detecta el problema', d.pct > 20);
  check(method.name + ', tabla dispersa: menos de una', z.clr < 1, f(z));
}
{
  // y una relación de verdad se encuentra: el segundo taxón sigue al primero
  const cols = depth.map((_, s) => 's' + s), x = rel[4], y = x.map((v) => v * Math.exp(0.3 * gauss()) + 1e-6);
  const C = modifiedClr(asMaps([...rel.filter((_, i) => i !== 4 && i !== 5), x, y], cols));
  const n = rel.length;
  const r = spearman(cols.map((c) => C['t' + (n - 2)].get(c)), cols.map((c) => C['t' + (n - 1)].get(c)));
  check('dos taxones que van juntos siguen saliendo relacionados', r.r > 0.8 && r.p < 1e-6, 'r = ' + r.r.toFixed(2));
}

done('cooccurrence', ok);
