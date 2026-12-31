// permanovaModel(): PERMANOVA con covariables y bloques, contra vegan::adonis2(by = "margin").
//  1. Df / SS / F / R² (exactos) en 4 diseños.
//  2. p por permutación frente al p exacto (enumerando TODOS los repartos en R).
//  3. Un factor sin covariables: idéntico a permanova().
//  4. Prueba de barajado: error de tipo I y potencia con datos simulados.
//  5. Errores.
// BIOINCODE_PERMSIM=<n> cambia el número de simulaciones (por defecto 400).

import { stats, verify, tmp, done, hasR, hasRPackage } from './_shared.mjs';
import { APP_ROOT } from '../lib/env.mjs';

const { permanova } = await stats();
const { permanovaModel } = await import(APP_ROOT + '/js/lib/permanovaModel.js');

function mb(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mkGauss = (rnd) => () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const dist = (P) => P.map((a) => P.map((b) => Math.hypot(...a.map((x, k) => x - b[k]))));

let ok = true;
const checks = (m, pass) => { if (!pass) ok = false; console.log('  ' + (pass ? 'OK  ' : 'FALLA ') + m); };

// ---------- 1. GOLDEN de adonis2 by = "margin" ----------
console.log('1. SS / F / R² marginales vs adonis2');
const rnd1 = mb(777), g1 = mkGauss(rnd1);
const N = 24;
const grp = Array.from({ length: N }, (_, i) => 'G' + (i % 3));
const blk = Array.from({ length: N }, (_, i) => 'B' + (Math.floor(i / 3) % 8));
const num = Array.from({ length: N }, (_, i) => g1() + 0.3 * (i % 3));
const cat = Array.from({ length: N }, (_, i) => (i < 15 ? 'a' : i < 21 ? 'b' : 'c'));
const P1 = Array.from({ length: N }, (_, i) => [0, 1, 2, 3].map((k) => g1() + 0.5 * (i % 3) * (k === 0) + 0.4 * num[i] * (k === 1) + 0.18 * (+blk[i].slice(1)) * (k === 2)));
const D1 = dist(P1);
const X = { name: 'x', type: 'num', values: num };
const K = { name: 'k', type: 'cat', values: cat };
const cases = [
  { name: 'grupo + covariable numérica', spec: { group: grp, covariates: [X] }, fm: 'D ~ g + x',
    golden: [2, 6.346785426244083, 0.9792847092834671, 0.07785038397102766, 1, 8.849808336793277, 2.7309831362739736, 0.1085527445500979, 20, 64.81042097438612] },
  { name: 'grupo + categórica no equilibrada', spec: { group: grp, covariates: [K] }, fm: 'D ~ g + k',
    golden: [2, 7.8651929475735685, 1.2194686744817649, 0.09647534142920827, 2, 12.388189638899812, 1.9207423516340354, 0.15195492762467422, 19, 61.27203967227959] },
  { name: 'bloque + grupo', spec: { group: grp, block: blk }, fm: 'D ~ b + g',
    golden: [2, 7.865192947573569, 1.2651266269100645, 0.09647534142920829, 14, 43.51845061350435] },
  { name: 'bloque + grupo + numérica', spec: { group: grp, covariates: [X], block: blk }, fm: 'D ~ b + g + x',
    golden: [2, 7.2741722952174825, 1.2913920532095893, 0.08922581562509468, 1, 6.90515428618069, 2.451759735529682, 0.08469939921641215, 13, 36.613296327323674] },
];
for (const c of cases) {
  console.log(' ' + c.name);
  const r = permanovaModel(D1, c.spec, { permutations: 0 });
  if (r.error) { checks(c.name + ' sin error (' + r.error + ')', false); continue; }
  const js = [];
  r.terms.filter((t) => t.kind !== 'block').forEach((t) => js.push(t.df, t.SS, t.F, t.R2));
  js.push(r.residual.df, r.residual.SS);
  const blockTerm = r.terms.find((t) => t.kind === 'block');
  if (blockTerm) checks('el bloque sale con gl, SS y R², sin p (' + blockTerm.df + ', ' + blockTerm.SS.toFixed(3) + ')', blockTerm.p == null && blockTerm.df === 7);
  const f = tmp('pmD.json', JSON.stringify({ D: D1, g: grp, b: blk, x: num, k: cat }));
  ok = verify({
    name: c.name, js, golden: c.golden, tol: 1e-9, rPkg: 'vegan',
    rScript: () => `suppressMessages(library(vegan)); library(jsonlite)
d <- jsonlite::fromJSON("${f}")
df <- data.frame(g = factor(d$g), b = factor(d$b), x = d$x, k = factor(d$k))
D <- as.dist(d$D)
a <- adonis2(${c.fm}, data = df, permutations = 9, by = "margin")
rows <- if (nrow(a) == 5) c(2, 3) else if (nrow(a) == 4) c(1, 2) else NA
terms <- rownames(a); keep <- which(!(terms %in% c("b", "Residual", "Total")))
o <- c(); for (i in keep) o <- c(o, a$Df[i], a$SumOfSqs[i], a$F[i], a$R2[i])
o <- c(o, a$Df[which(terms == "Residual")], a$SumOfSqs[which(terms == "Residual")])
cat(jsonlite::toJSON(o, digits = 16))`,
  }) && ok;
  if (!ok) ok = false;
}

// ---------- 2. p por permutación frente al p exacto ----------
console.log('2. p por permutación vs p exacto (todos los repartos, en R)');
{
  const rnd = mb(4242), g = mkGauss(rnd);
  const bw = [], gw = [];
  for (let b = 0; b < 5; b++) { bw.push('B' + b, 'B' + b); gw.push(...(b % 2 ? ['A', 'B'] : ['B', 'A'])); }
  const Pw = gw.map((gg, i) => [0, 1, 2].map((k) => g() + (gg === 'A' && k === 0 ? 1 : 0) + +bw[i].slice(1) * 0.4 * (k === 1)));
  const bb = [], gb = [];
  for (let b = 0; b < 6; b++) for (let r = 0; r < 3; r++) { bb.push('P' + b); gb.push(b < 3 ? 'T1' : 'T2'); }
  const bo = [...Array(6).keys()].map(() => [0, 1, 2].map(() => g() * 1.5));
  const Pb = gb.map((gg, i) => bo[+bb[i].slice(1)].map((x) => x + g() * 0.7 + (gg === 'T1' ? 0.3 : 0)));
  const rw = permanovaModel(dist(Pw), { group: gw, block: bw }, { permutations: 9999, seed: 1 });
  const rb = permanovaModel(dist(Pb), { group: gb, block: bb }, { permutations: 9999, seed: 1 });
  const EXACT_W = 0.375, EXACT_B = 0.4; // R: 32 y 20 repartos
  checks('esquema within / between', rw.scheme === 'within' && rb.scheme === 'between');
  checks('repartos posibles: 32 (within) y 20 (between)', rw.arrangements === 32 && rb.arrangements === 20);
  checks(`within: p=${rw.p.toFixed(4)} vs exacto ${EXACT_W} (±0.02)`, Math.abs(rw.p - EXACT_W) <= 0.02);
  checks(`between: p=${rb.p.toFixed(4)} vs exacto ${EXACT_B} (±0.02)`, Math.abs(rb.p - EXACT_B) <= 0.02);
  if (hasR() && hasRPackage('vegan')) {
    const f = tmp('pmExact.json', JSON.stringify({ Dw: dist(Pw), gw, bw, Db: dist(Pb), gb, bb }));
    const { rRun } = await import(APP_ROOT + '/tests/lib/env.mjs');
    try {
      const out = rRun(`suppressMessages(library(vegan)); library(jsonlite); d <- jsonlite::fromJSON("${f}"); EPS <- sqrt(.Machine$double.eps)
Fw <- function(g) adonis2(as.dist(d$Dw) ~ b + g, data = data.frame(b = factor(d$bw), g = factor(g)), permutations = 9, by = "margin")$F[2]
F0 <- Fw(d$gw); Fs <- c()
for (m in 0:31) { g <- d$gw; for (b in 0:4) if (bitwAnd(m, 2^b) > 0) { i <- which(d$bw == paste0("B", b)); g[i] <- rev(g[i]) }; Fs <- c(Fs, Fw(g)) }
pw <- mean(Fs >= F0 - EPS)
Fb <- function(g) adonis2(as.dist(d$Db) ~ g, data = data.frame(g = factor(g)), permutations = 9)$F[1]
F0 <- Fb(d$gb); Fs <- c(); bl <- paste0("P", 0:5)
for (s in combn(6, 3, simplify = FALSE)) { lab <- rep("T2", 6); lab[s] <- "T1"; Fs <- c(Fs, Fb(lab[match(d$bb, bl)])) }
cat(pw, mean(Fs >= F0 - EPS))`).trim().split(/\s+/).map(Number);
      checks(`R vivo: p exacto ${out[0]} y ${out[1]} (golden ${EXACT_W} y ${EXACT_B})`, Math.abs(out[0] - EXACT_W) < 1e-12 && Math.abs(out[1] - EXACT_B) < 1e-12);
    } catch (e) { console.log('  R vivo: falló (' + String(e.message).split('\n')[0] + ')'); }
  }
}

// ---------- 2b. factorial con bloques enteros: repartos que no se pueden estimar ----------
console.log('2b. Factorial 2×2 con bloques enteros: el reparto de A que coincide con B no cuenta');
{
  const { constraintTest } = await import(APP_ROOT + '/js/lib/permanovaModel.js');
  // per pilas por celda, 4 muestras por pila, efecto grande de A y de B
  const factorial = (per) => {
    const rnd = mb(2718), g = mkGauss(rnd);
    const pile = [], A = [], B = [], P = [];
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let k = 0; k < per; k++) {
      const off = [0, 1, 2].map(() => 0.3 * g());
      for (let r = 0; r < 4; r++) { pile.push(`P${a}${b}${k}`); A.push('a' + a); B.push('b' + b); P.push([off[0] + 8 * a + 0.3 * g(), off[1] + 8 * b + 0.3 * g(), off[2] + 0.3 * g()]); }
    }
    const D = dist(P), o = { permutations: 19999, seed: 11 };
    const m = permanovaModel(D, { group: A, covariates: [{ name: 'B', type: 'cat', values: B }], block: pile }, o);
    const c = constraintTest(D, { vars: [{ name: 'A', type: 'cat', values: A }, { name: 'B', type: 'cat', values: B }], block: pile }, o);
    return { D, A, B, pile, m, c };
  };
  // 4 pilas: 6 repartos de A, 2 coinciden con B; quedan 4 y el observado y su espejo empatan: 2/4
  const f4 = factorial(1);
  checks(`4 pilas: PERMANOVA p=${f4.m.p.toFixed(3)} y dbRDA p=${f4.c.terms[0].p.toFixed(3)}, exacto 0.5 (±0.02)`, Math.abs(f4.m.p - 0.5) <= 0.02 && Math.abs(f4.c.terms[0].p - 0.5) <= 0.02);
  // 8 pilas: 70 repartos, 68 estimables: 2/68
  const f8 = factorial(2);
  checks(`8 pilas: PERMANOVA p=${f8.m.p.toFixed(4)} y dbRDA p=${f8.c.terms[0].p.toFixed(4)}, exacto ${(2 / 68).toFixed(4)} (±0.006)`, Math.abs(f8.m.p - 2 / 68) <= 0.006 && Math.abs(f8.c.terms[0].p - 2 / 68) <= 0.006);
  if (hasR() && hasRPackage('vegan')) {
    const { rRun } = await import(APP_ROOT + '/tests/lib/env.mjs');
    const f = tmp('pmFact.json', JSON.stringify({ d4: f4.D, a4: f4.A, b4: f4.B, p4: f4.pile, d8: f8.D, a8: f8.A, b8: f8.B, p8: f8.pile }));
    try {
      const out = rRun(`suppressMessages(library(vegan)); library(jsonlite); d <- jsonlite::fromJSON("${f}"); EPS <- sqrt(.Machine$double.eps)
ex <- function(D, A, B, pile) {
  bl <- unique(pile); na <- sum(A[match(bl, pile)] == "a0"); Fs <- c()
  Fa <- function(a) { r <- adonis2(as.dist(D) ~ B + a, data = data.frame(B = factor(B), a = factor(a)), permutations = 9, by = "margin"); if (r$Df[2] < 1) NA else r$F[2] }
  F0 <- Fa(A)
  for (s in combn(length(bl), na, simplify = FALSE)) {
    lab <- rep("a1", length(bl)); lab[s] <- "a0"; a <- lab[match(pile, bl)]
    if (all(a == A) || all(a != A)) { Fs <- c(Fs, F0); next }
    if (all((a == "a0") == (B == "b0")) || all((a == "a0") == (B == "b1"))) next
    Fs <- c(Fs, Fa(a))
  }
  c(sum(Fs >= F0 - EPS), length(Fs))
}
cat(ex(d$d4, d$a4, d$b4, d$p4), ex(d$d8, d$a8, d$b8, d$p8))`).trim().split(/\s+/).map(Number);
      checks(`R vivo: ${out[0]}/${out[1]} y ${out[2]}/${out[3]} (golden 2/4 y 2/68)`, out.join() === '2,4,2,68');
    } catch (e) { checks('R vivo: falló (' + String(e.message).split('\n')[0] + ')', false); }
  }
  // p mínimo anunciado: con dos grupos del mismo tamaño, el reparto espejo da la misma F
  checks(`pMin: 2/6 y 2/70 (sale ${f4.m.pMin.toFixed(4)} y ${f8.m.pMin.toFixed(4)})`, Math.abs(f4.m.pMin - 2 / 6) < 1e-12 && Math.abs(f8.m.pMin - 2 / 70) < 1e-12);
  const solo = constraintTest(f8.D, { vars: [{ name: 'A', type: 'cat', values: f8.A }], block: f8.pile }, { permutations: 99 });
  checks(`pMin de la dbRDA con una variable: 2/70 (sale ${solo.pMin.toFixed(4)})`, Math.abs(solo.pMin - 2 / 70) < 1e-12);
  const six = factorial(1); // un factor, 3 contra 3 muestras sueltas: 20 repartos, p mínimo 0,1
  const uno = permanovaModel(six.D.slice(0, 6).map((r) => r.slice(0, 6)), { group: ['x', 'x', 'x', 'y', 'y', 'y'] }, { permutations: 99 });
  const des = permanovaModel(six.D.slice(0, 6).map((r) => r.slice(0, 6)), { group: ['x', 'x', 'y', 'y', 'y', 'y'] }, { permutations: 99 });
  checks(`pMin un factor: 3+3 → 0.1; 2+4 → 1/15 (sale ${uno.pMin.toFixed(4)} y ${des.pMin.toFixed(4)})`, Math.abs(uno.pMin - 0.1) < 1e-12 && Math.abs(des.pMin - 1 / 15) < 1e-12);
}

// ---------- 3. un factor: idéntico a permanova() ----------
console.log('3. Un factor sin covariables = permanova()');
{
  const a = permanova(D1, grp, { permutations: 199, seed: 5 });
  const b = permanovaModel(D1, { group: grp }, { permutations: 199, seed: 5 });
  const t = b.terms[0];
  checks('SS, F, R², p idénticos', t.SS === a.SSa && t.F === a.F && t.R2 === a.R2 && t.p === a.p && b.residual.SS === a.SSw);
}

// ---------- 5. errores ----------
console.log('5. Errores');
{
  const x2 = { name: 'x2', type: 'num', values: num.map((v) => 2 * v + 1) };
  let r = permanovaModel(D1, { group: grp, covariates: [X, x2] }, { permutations: 0 });
  checks('covariables colineales → permErr.aliased con el nombre', r.error === 'permErr.aliased' && (r.term === 'x' || r.term === 'x2'));
  const gcov = { name: 'gc', type: 'cat', values: grp.map((g) => 'z' + g) };
  r = permanovaModel(D1, { group: grp, covariates: [gcov] }, { permutations: 0 });
  checks('covariable = grupo → permErr.aliased', r.error === 'permErr.aliased' && r.term === 'gc');
  const id = Array.from({ length: N }, (_, i) => 'S' + i);
  r = permanovaModel(D1, { group: grp, covariates: [{ name: 'id', type: 'cat', values: id }] }, { permutations: 0 });
  checks('sin grados de libertad residuales → permErr.noResidual o aliased', r.error === 'permErr.noResidual' || r.error === 'permErr.aliased');
  const small = D1.slice(0, 5).map((row) => row.slice(0, 5));
  r = permanovaModel(small, { group: ['a', 'a', 'b', 'b', 'b'], covariates: [{ name: 'u', type: 'num', values: [1, 2, 3, 5, 4] }, { name: 'v', type: 'num', values: [2, 1, 5, 3, 9] }, { name: 'w', type: 'num', values: [7, 1, 2, 8, 3] }] }, { permutations: 0 });
  checks('modelo saturado → permErr.noResidual', r.error === 'permErr.noResidual');
  // un bloque por grupo
  const gOne = ['T1', 'T1', 'T1', 'T1', 'T2', 'T2', 'T2', 'T2'];
  const bOne = ['P1', 'P1', 'P1', 'P1', 'P2', 'P2', 'P2', 'P2'];
  const D8 = dist(Array.from({ length: 8 }, (_, i) => [i * 0.3 + (i % 3), (i * 7) % 5]));
  r = permanovaModel(D8, { group: gOne, block: bOne }, { permutations: 99 });
  checks('un bloque por grupo → permErr.blockReplicates', r.error === 'permErr.blockReplicates');
  r = permanovaModel(D1, { group: grp.slice(1), covariates: [] }, {});
  checks('tamaños distintos → libErr.size', r.error === 'libErr.size');
}

// ---------- 6. rendimiento ----------
console.log('6. Rendimiento');
{
  const rnd = mb(99), g = mkGauss(rnd);
  const n = 100;
  const P = Array.from({ length: n }, () => [0, 1, 2, 3, 4].map(() => g()));
  const gr = Array.from({ length: n }, (_, i) => 'G' + (i % 2));
  const bl = Array.from({ length: n }, (_, i) => 'B' + (i % 10));
  const cv = Array.from({ length: n }, () => g());
  const t0 = performance.now();
  const r = permanovaModel(dist(P), { group: gr, covariates: [{ name: 'c', type: 'num', values: cv }], block: bl }, { permutations: 999, seed: 3 });
  const ms = performance.now() - t0;
  checks(`100 muestras × 999 permutaciones (within): ${ms.toFixed(0)} ms (< 2000)`, !r.error && ms < 2000);
}

// ---------- 4. prueba de barajado ----------
const NSIM = parseInt(process.env.BIOINCODE_PERMSIM || '400', 10);
console.log(`4. Prueba de barajado: ${NSIM} simulaciones, 199 permutaciones`);
const PERMS = 199;
const rate = (a) => a.filter(Boolean).length / a.length;
const pct = (x) => (100 * x).toFixed(1) + ' %';
{
  const rnd = mb(31415), g = mkGauss(rnd);
  // a) 8 pilas × 4 muestras, un tratamiento por pila, sin efecto del tratamiento
  const A1 = [], A2 = [];
  for (let s = 0; s < NSIM; s++) {
    const pile = [], trt = [], P = [];
    const off = Array.from({ length: 8 }, () => [0, 1, 2, 3, 4].map(() => 2 * g()));
    for (let b = 0; b < 8; b++) for (let r = 0; r < 4; r++) { pile.push('P' + b); trt.push(b % 2 ? 'T1' : 'T2'); P.push(off[b].map((o) => o + g())); }
    const D = dist(P);
    A1.push(permanova(D, trt, { permutations: PERMS, seed: s + 1 }).p < 0.05);
    const m = permanovaModel(D, { group: trt, block: pile }, { permutations: PERMS, seed: s + 1 });
    A2.push(m.p < 0.05);
  }
  const a1 = rate(A1), a2 = rate(A2);
  console.log(`  a) pilas: un factor ${pct(a1)}  |  between ${pct(a2)}`);
  checks('a) between ≤ 7 % y el test de un factor muy por encima', a2 <= 0.07 && a1 > 0.3);

  // b) 6 bloques, 2 grupos dentro (2 muestras por grupo y bloque), efecto de bloque alto
  const run = (delta, tag) => {
    const free = [], within = [];
    for (let s = 0; s < NSIM; s++) {
      const bl = [], gr = [], P = [];
      const off = Array.from({ length: 6 }, () => [0, 1, 2, 3, 4].map(() => 2 * g()));
      for (let b = 0; b < 6; b++) for (let k = 0; k < 4; k++) {
        const gg = k < 2 ? 'A' : 'B';
        bl.push('B' + b); gr.push(gg);
        P.push(off[b].map((o, d) => o + g() + (gg === 'A' && d < 2 ? delta : 0)));
      }
      const D = dist(P);
      free.push(permanova(D, gr, { permutations: PERMS, seed: s + 1 }).p < 0.05);
      within.push(permanovaModel(D, { group: gr, block: bl }, { permutations: PERMS, seed: s + 1 }).p < 0.05);
    }
    return [rate(free), rate(within)];
  };
  const [b0f, b0w] = run(0, 'nulo');
  console.log(`  b) bloques, sin efecto: sin bloque ${pct(b0f)}  |  within ${pct(b0w)}`);
  checks('b) error de tipo I de within ≤ 7 %', b0w <= 0.07);
  const [b1f, b1w] = run(1.0, 'efecto');
  console.log(`  b) bloques, efecto moderado (1,0 en 2 de 5 ejes): potencia sin bloque ${pct(b1f)}  |  within ${pct(b1w)}`);
  checks('b) within tiene más potencia que sin bloque', b1w > b1f);

  // c) covariable numérica correlacionada con el grupo (r ≈ 0,6) y con efecto
  const unadj = [], adj = [];
  let rsum = 0;
  for (let s = 0; s < NSIM; s++) {
    const n = 30, gr = [], x = [], P = [];
    for (let i = 0; i < n; i++) {
      const gi = i % 2;
      const xi = 0.3 * (gi ? 1 : -1) + 0.4 * g(); // r teórica ≈ 0,6
      gr.push(gi ? 'A' : 'B'); x.push(xi);
    }
    // efecto de x sobre la comunidad, ninguno del grupo
    for (let i = 0; i < n; i++) P.push([0, 1, 2, 3, 4].map((d) => g() + (d < 3 ? 1.5 * x[i] : 0)));
    { const mx = x.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0; x.forEach((v, i) => { const y = i % 2 ? 1 : -1; sxy += (v - mx) * y; sxx += (v - mx) ** 2; syy += 1; }); rsum += sxy / Math.sqrt(sxx * syy); }
    const D = dist(P);
    unadj.push(permanova(D, gr, { permutations: PERMS, seed: s + 1 }).p < 0.05);
    adj.push(permanovaModel(D, { group: gr, covariates: [{ name: 'x', type: 'num', values: x }] }, { permutations: PERMS, seed: s + 1 }).p < 0.05);
  }
  const cu = rate(unadj), ca = rate(adj);
  console.log(`  c) covariable (r medio con el grupo ${(rsum / NSIM).toFixed(2)}): tipo I sin ajustar ${pct(cu)}  |  ajustado ${pct(ca)}`);
  checks('c) ajustado ≤ 7 % y sin ajustar claramente por encima', ca <= 0.07 && cu > ca + 0.05);
}

done('permanovaModel', ok);
