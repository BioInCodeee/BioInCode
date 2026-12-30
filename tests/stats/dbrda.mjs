// dbrda(): dbRDA contra vegan::dbrda (varespec, Bray-Curtis).
// Las coordenadas se comparan por |correlación| (el signo y la escala son libres).

import { verify, done } from './_shared.mjs';
import { APP_ROOT } from '../lib/env.mjs';
import { Y, X, SAMPLES } from './_varespec.mjs';

const { dbrda } = await import(APP_ROOT + '/js/lib/constrainedOrdination.js');
const { constraintTest } = await import(APP_ROOT + '/js/lib/permanovaModel.js');

// GOLDEN: modelo$CCA$eig y $wa de dbrda(vegdist(varespec, "bray") ~ N + P + K)
const EIG = [0.490088036190,0.275063739161,0.125163369276];
const WA = [[0.2708972956840,-0.1724646626430,-0.3774300985920,-0.3573946082170,-0.0961507900431,-0.2496829460590,-0.1310698201190,0.0767300810050,-0.4023739202530,0.3848127803990,0.1785515018050,-0.0610874311355,-0.2332701693140,0.6035257454230,0.6688721484930,0.4749667115170,0.1751122565270,0.2473191041870,-0.0365672843451,-0.3524254718650,-0.2030795046340,-0.2569731350120,0.0189226714405,-0.1697404542510], [-0.11289162212100,0.53739290621400,0.39091814722000,0.48800841823900,0.07276130840930,0.01648781333970,0.45804120555200,0.47316272258800,0.90431355811700,0.06216329599440,0.26441470289900,0.15086007291300,0.41590954833600,-0.02296971863110,0.00858371753042,-0.20777033927300,-0.58240108126000,-0.33873204236700,-0.66865822927000,-0.69161776729500,-0.55981925645900,-0.76642270086300,-0.12960188551500,-0.16213277429700], [-0.23488256773500,0.09058589224160,0.42796244311800,0.25483830931500,-0.09857349783760,-0.12956335422600,-0.27532041131100,-0.31555934342400,0.54599776742300,-0.63147835482000,-0.43137146264700,0.02520992718300,0.23043098278000,0.46434594356400,0.59160044253500,0.00349386057962,0.04156183124700,-0.48264535111500,0.07388753578280,0.00654584062266,-0.08540893588110,0.03738035942320,0.04673102848340,-0.15576888530100]];
// dbrda(d ~ g), g = a,b alternos: eig restringido y primero no restringido; CA$u[, 1]
const EIG2 = [0.0457568320803,1.7342950680600];
const U1 = [0.0923878004373,-0.2576562296450,-0.2421163039590,-0.2737695787750,-0.1257292129400,-0.0755787162303,-0.2451025015090,-0.1791317997830,-0.3053189251280,0.1094494826850,-0.0994679889136,-0.1484262716260,-0.2581218021930,0.1235578013180,0.2081315859150,0.1494600817950,0.3347252109200,0.2328881191170,0.3190783685260,0.1727502964620,0.1961205394190,0.1963191476280,0.1254132294240,-0.0498623329463];
const R2 = 0.1959131;

const bray = (a, b) => {
  let d = 0, s = 0;
  for (let k = 0; k < a.length; k++) { d += Math.abs(a[k] - b[k]); s += a[k] + b[k]; }
  return d / s;
};
const D = Y.map((a) => Y.map((b) => bray(a, b)));
const absCor = (a, b) => {
  const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a), mb = mean(b);
  let sab = 0, saa = 0, sbb = 0;
  a.forEach((x, i) => { sab += (x - ma) * (b[i] - mb); saa += (x - ma) ** 2; sbb += (b[i] - mb) ** 2; });
  return Math.abs(sab) / Math.sqrt(saa * sbb);
};
let ok = true;
const checks = (m, pass) => { if (!pass) ok = false; console.log('  ' + (pass ? 'OK  ' : 'FALLA ') + m); };

const r = dbrda(D, X.map((row) => row.slice(0, 3)), ['N', 'P', 'K'], SAMPLES);
ok = verify({ name: 'eig', js: r.eig, golden: EIG, tol: 1e-8 }) && ok;
for (let k = 0; k < 3; k++) checks(`eje ${k + 1} = wa de vegan`, absCor(r.siteScores.map((s) => s[k]), WA[k]) > 1 - 1e-8);
checks('proporción restringida', Math.abs(r.proportionConstrained - R2) < 1e-6);
checks('tres ejes dbRDA', r.method === 'dbrda' && r.nAxes === 3 && r.axisKinds.join() === 'dbRDA,dbRDA,dbRDA');
checks('biplot 3 variables × 3 ejes', r.biplotScores.length === 3 && r.biplotScores.every((v) => v.length === 3 && v.every((x) => Math.abs(x) <= 1.0001)));

console.log('una variable de dos niveles');
const g = SAMPLES.map((_, i) => [i % 2]);
const two = dbrda(D, g, ['g=b'], SAMPLES);
checks('el eje 2 es el primero no restringido', two.nAxes === 2 && two.axisKinds.join() === 'dbRDA,MDS');
ok = verify({ name: 'eig 2', js: two.eig, golden: EIG2, tol: 1e-8 }) && ok;
checks('eje 2 = CA$u[,1]', absCor(two.siteScores.map((s) => s[1]), U1) > 1 - 1e-8);
checks('el eje MDS no cuenta como restringido', Math.abs(two.constrainedInertia - two.eig[0]) < 1e-12);

console.log('distancias no euclídeas: la parte restringida cuenta los autovalores negativos, como vegan');
{
  let z = 11;
  const u = () => (z = (z * 48271) % 2147483647) / 2147483647;
  const pts = Array.from({ length: 16 }, () => Array.from({ length: 4 }, () => u()));
  const M = pts.map((a) => pts.map((b) => a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0)));
  const Xm = pts.map(() => Array.from({ length: 10 }, () => u()));
  const names = Xm[0].map((_, i) => 'v' + i);
  const o = dbrda(M, Xm, names, pts.map((_, i) => 'S' + i));
  const tst = constraintTest(M, { vars: names.map((name, j) => ({ name, type: 'num', values: Xm.map((row) => row[j]) })) }, { permutations: 0 });
  checks('hay algún autovalor restringido negativo', o.eig.length < 10);
  checks(`proporción restringida (${o.proportionConstrained.toFixed(4)}) = R² del test (${tst.model.R2.toFixed(4)})`, Math.abs(o.proportionConstrained - tst.model.R2) < 1e-9);
}

console.log('errores');
const holes = D.map((row) => row.slice());
holes[0][1] = holes[1][0] = NaN;
let msg = '';
try { dbrda(holes, g, ['g=b'], SAMPLES); } catch (e) { msg = e.message; }
checks('matriz incompleta', msg === 'libErr.incompleteMatrix');

console.log('rendimiento');
const n = 300;
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const P = Array.from({ length: n }, () => [rnd(), rnd(), rnd(), rnd()]);
const big = P.map((a) => P.map((b) => bray(a, b)));
for (const [tag, Xs] of [['3 variables', P.map(() => [rnd(), rnd(), rnd()])], ['1 variable', P.map(() => [rnd()])]]) {
  const t0 = performance.now();
  dbrda(big, Xs, Xs[0].map((_, i) => 'v' + i), P.map((_, i) => 'S' + i));
  const ms = performance.now() - t0;
  checks(`300 muestras, ${tag}: ${ms.toFixed(0)} ms (< 5000)`, ms < 5000);
}

{
  const m = 500;
  const Q = Array.from({ length: m }, (_, i) => [rnd() + (i % 2), rnd(), rnd(), rnd()]);
  const t0 = performance.now();
  dbrda(Q.map((a) => Q.map((b) => bray(a, b))), Q.map((_, i) => [i % 2]), ['g'], Q.map((_, i) => 'S' + i));
  const ms = performance.now() - t0;
  checks(`500 muestras, 1 variable: ${ms.toFixed(0)} ms con la matriz (< 2000)`, ms < 2000);
}

done('dbrda', ok);
