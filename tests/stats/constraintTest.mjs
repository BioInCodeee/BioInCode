// constraintTest(): test de permutaciones de dbRDA y RDA.
//  1. df / F / R² / R² ajustado contra vegan::dbrda + anova.cca (distancias no euclídeas).
//  2. Sobre distancias euclídeas: el F del modelo es el de vegan::rda.
//  3. Errores y casos sin test.
//  4. Sin efecto: tasa de p < 0,05.
// BIOINCODE_PERMSIM=<n> cambia el número de simulaciones (por defecto 400).

import { verify, tmp, done } from './_shared.mjs';
import { APP_ROOT } from '../lib/env.mjs';

const { constraintTest } = await import(APP_ROOT + '/js/lib/permanovaModel.js');

function mb(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mkGauss = (rnd) => () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const euclid = (P) => P.map((a) => P.map((b) => Math.hypot(...a.map((x, k) => x - b[k]))));
const manhattan = (P) => P.map((a) => P.map((b) => a.reduce((s, x, k) => s + Math.abs(x - b[k]), 0)));

let ok = true;
const checks = (m, pass) => { if (!pass) ok = false; console.log('  ' + (pass ? 'OK  ' : 'FALLA ') + m); };

const rnd = mb(777), g1 = mkGauss(rnd);
const N = 24;
const blk = Array.from({ length: N }, (_, i) => 'B' + (Math.floor(i / 3) % 8));
const num = Array.from({ length: N }, (_, i) => g1() + 0.3 * (i % 3));
const num2 = Array.from({ length: N }, () => g1());
const cat = Array.from({ length: N }, (_, i) => (i < 15 ? 'a' : i < 21 ? 'b' : 'c'));
const P = Array.from({ length: N }, (_, i) => [0, 1, 2, 3].map((k) => g1() + 0.5 * (i % 3) * (k === 0) + 0.4 * num[i] * (k === 1) + 0.18 * (+blk[i].slice(1)) * (k === 2)));
const D = manhattan(P);
const X = { name: 'x', type: 'num', values: num };
const X2 = { name: 'x2', type: 'num', values: num2 };
const K = { name: 'k', type: 'cat', values: cat };

const RHEAD = () => {
  const f = tmp('ctD.json', JSON.stringify({ D, b: blk, x: num, x2: num2, k: cat }));
  return `suppressMessages(library(vegan)); library(jsonlite); d <- jsonlite::fromJSON("${f}")
df <- data.frame(x = d$x, x2 = d$x2, k = factor(d$k), b = factor(d$b)); D <- as.dist(d$D)
run <- function(m) { a <- anova(m, by = "margin", permutations = 9); g <- anova(m, permutations = 9)
  o <- c(); for (i in seq_len(nrow(a) - 1)) o <- c(o, a$Df[i], a$F[i])
  c(o, g$Df[1], g$F[1], g$Df[2], m$CCA$tot.chi / m$tot.chi) }
`;
};
const flatten = (r) => [...r.terms.flatMap((t) => [t.df, t.F]), r.model.df, r.model.F, r.residual.df, r.model.R2];

console.log('1. contra vegan::dbrda');
{
  const r = constraintTest(D, { vars: [X, X2, K] }, { permutations: 0 });
  ok = verify({
    name: 'libre', tol: 1e-9, rPkg: 'vegan', js: [...flatten(r), r.model.adjR2],
    golden: [1, 1.9141468722626909, 1, -0.040607474271885158, 2, 0.96803007043089428, 4, 0.83082365454105478, 19, 0.14887115343001781, -0.030313866900504749],
    rScript: () => RHEAD() + 'm <- dbrda(D ~ x + x2 + k, df); cat(jsonlite::toJSON(c(run(m), RsquareAdj(m)$adj.r.squared), digits = 17))',
  }) && ok;
  checks('esquema libre', r.scheme === 'free' && r.noTest === null);

  const w = constraintTest(D, { vars: [X, X2], block: blk }, { permutations: 0 });
  ok = verify({
    name: 'dentro de bloques', tol: 1e-9, rPkg: 'vegan', js: flatten(w),
    golden: [1, 2.0404626941411093, 1, -0.032484932650398375, 2, 1.0539559341335991, 14, 0.079388095600745168],
    rScript: () => RHEAD() + 'cat(jsonlite::toJSON(run(dbrda(D ~ x + x2 + Condition(b), df)), digits = 17))',
  }) && ok;
  checks('con bloque: within y sin R² ajustado', w.scheme === 'within' && w.model.adjR2 === null);
}

console.log('2. euclídea = vegan::rda');
{
  const r2 = mb(5), g = mkGauss(r2);
  const x = Array.from({ length: 20 }, () => g()), z = Array.from({ length: 20 }, () => g());
  const Y = x.map((v) => Array.from({ length: 6 }, (_, k) => g() + (k < 2 ? v : 0)));
  const r = constraintTest(euclid(Y), { vars: [{ name: 'x', type: 'num', values: x }, { name: 'z', type: 'num', values: z }] }, { permutations: 0 });
  const f = tmp('ctY.json', JSON.stringify({ Y, x, z }));
  ok = verify({
    name: 'rda', tol: 1e-9, rPkg: 'vegan', js: [r.model.F], golden: [5.2571125317574801],
    rScript: () => `suppressMessages(library(vegan)); library(jsonlite); d <- jsonlite::fromJSON("${f}")
m <- rda(d$Y ~ x + z, data.frame(x = d$x, z = d$z)); cat(jsonlite::toJSON(anova(m, permutations = 9)$F[1], digits = 17))`,
  }) && ok;
}

console.log('3. errores y casos sin test');
{
  const e = (vars, extra) => constraintTest(D, { vars, ...extra }, { permutations: 19 });
  checks('sin variables', e([]).error === 'libErr.noVariables');
  let r = e([{ name: 'c', type: 'num', values: num.map(() => 3) }]);
  checks('numérica constante', r.error === 'permErr.constant' && r.term === 'c');
  r = e([{ name: 'u', type: 'cat', values: num.map(() => 'a') }]);
  checks('categórica de un nivel', r.error === 'permErr.constant' && r.term === 'u');
  r = e([X, { name: 'copia', type: 'num', values: num.map((v) => 2 * v + 1) }]);
  checks('colineales → aliased con el nombre', r.error === 'permErr.aliased' && ['x', 'copia'].includes(r.term));
  r = e([{ name: 'id', type: 'cat', values: num.map((_, i) => 'S' + i) }]);
  checks('sin grados de libertad', r.error === 'permErr.noResidual');
  const perBlock = { name: 'pb', type: 'num', values: blk.map((b) => +b.slice(1)) };
  r = e([X, perBlock], { block: blk });
  checks('mezcla con bloque: F sí, p no', !r.error && r.noTest === 'permErr.mixedBlock' && r.scheme === 'mixed' && r.model.p === null && r.terms.every((t) => t.p === null) && r.model.F != null);
  r = e([perBlock], { block: blk });
  checks('constante por bloque: between, pMin de 8! repartos', r.scheme === 'between' && r.arrangements === 40320);
  const two = blk.map((b) => (+b.slice(1) < 4 ? 'A' : 'B'));
  r = e([{ name: 't', type: 'cat', values: two }, perBlock, { name: 'q', type: 'num', values: blk.map((b) => (+b.slice(1)) ** 2) }, { name: 'q3', type: 'num', values: blk.map((b) => (+b.slice(1)) ** 3) }, { name: 'q4', type: 'num', values: blk.map((b) => (+b.slice(1)) ** 4) }, { name: 'q5', type: 'num', values: blk.map((b) => (+b.slice(1)) ** 5) }, { name: 'q6', type: 'num', values: blk.map((b) => (+b.slice(1)) ** 6) }], { block: blk });
  checks('tantas variables como bloques → noResidual', r.error === 'permErr.noResidual' || r.error === 'permErr.noResidualBlocks' || r.error === 'permErr.aliased');
  const three = blk.map((b) => (+b.slice(1) < 3 ? 'A' : +b.slice(1) < 6 ? 'B' : 'C'));
  const few = constraintTest(D.slice(0, 9).map((row) => row.slice(0, 9)), { vars: [{ name: 't', type: 'cat', values: three.slice(0, 9).map((_, i) => ['a', 'b', 'c'][Math.floor(i / 3)]) }], block: blk.slice(0, 9) }, { permutations: 19 });
  checks('pocas pilas para las variables: el mensaje habla de bloques', few.error === 'permErr.noResidualBlocks' && few.b === 3);
  // factorial 2×2 entre 4 pilas, sin efecto de t1: los repartos que confunden t1 con t2 no pueden bajar su p
  const pile = [0, 0, 1, 1, 2, 2, 3, 3];
  const off = [0, 1, 0, 1];
  const Y = pile.map((b, i) => [off[b] + (i % 2 ? 0.1 : -0.1)]);
  const f = constraintTest(euclid(Y), { vars: [{ name: 't1', type: 'cat', values: pile.map((b) => (b < 2 ? '0' : '1')) }, { name: 't2', type: 'cat', values: pile.map((b) => (b % 2 ? 'b' : 'a')) }], block: pile.map(String) }, { permutations: 199 });
  checks(`efecto nulo de t1: p = ${f.terms?.[0].p}`, !f.error && f.terms[0].p === 1);
}

const NSIM = parseInt(process.env.BIOINCODE_PERMSIM || '400', 10);
console.log(`4. sin efecto: ${NSIM} simulaciones, 199 permutaciones`);
{
  const r4 = mb(31415), g = mkGauss(r4);
  const run = (tag, make) => {
    let mod = 0, mar = 0;
    for (let s = 0; s < NSIM; s++) {
      const { Pts, vars, block } = make();
      const r = constraintTest(euclid(Pts), { vars, block }, { permutations: 199, seed: s + 1 });
      if (r.model.p < 0.05) mod++;
      if (r.terms[0].p < 0.05) mar++;
    }
    mod /= NSIM; mar /= NSIM;
    checks(`${tag}: modelo ${(100 * mod).toFixed(1)} %, marginal ${(100 * mar).toFixed(1)} % (2 a 8 %)`, mod >= 0.02 && mod <= 0.08 && mar >= 0.02 && mar <= 0.08);
  };
  const nv = (name, values) => ({ name, type: 'num', values });
  const five = () => [0, 1, 2, 3, 4].map(() => g());
  run('a) 30 muestras libres', () => ({
    Pts: Array.from({ length: 30 }, five),
    vars: [nv('x', Array.from({ length: 30 }, () => g())), nv('z', Array.from({ length: 30 }, () => g()))],
  }));
  const piles = (perPile) => () => {
    const block = [], Pts = [], x = [], z = [];
    for (let b = 0; b < 8; b++) {
      const off = five().map((v) => 2 * v), bx = g(), bz = g();
      for (let k = 0; k < 4; k++) {
        block.push('P' + b); Pts.push(off.map((o) => o + g()));
        x.push(perPile ? bx : g()); z.push(perPile ? bz : g());
      }
    }
    return { Pts, vars: [nv('x', x), nv('z', z)], block };
  };
  run('b) 8 pilas × 4, variable por pila', piles(true));
  run('c) 8 pilas × 4, variable dentro', piles(false));
}

done('constraintTest', ok);
