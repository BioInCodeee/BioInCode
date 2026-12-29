// js/lib/linda.js contra el paquete LinDA de R (valores de tests/fixtures/
// linda-ref.json, generados con linda-ref.R) y prueba de etiquetas barajadas:
// la que suspendió la aproximación de ANCOM-BC retirada el 29 dic 2026 (110
// géneros falsos de media con 14 grupos).
//
//   node tests/stats/linda.mjs

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT, exampleCounts, maxAbs, maxRel, done } from './_shared.mjs';

const { lindaFit, lindaShuffle, groupDesign, countSignificant } = await import(APP_ROOT + '/js/lib/linda.js');
const { benjaminiHochberg } = await import(APP_ROOT + '/js/lib/stats.js');

let ok = true;
const check = (name, cond, extra = '') => { console.log((cond ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  ' + extra : '')); if (!cond) ok = false; };
const sci = (v) => v.toExponential(1);

const ex = await exampleCounts();
const meta = readFileSync(join(APP_ROOT, 'datos-ejemplo/metadatos/sample-metadata.tsv'), 'utf8').trim().split(/\r?\n/).map((l) => l.split('\t'));
const gCol = meta[0].indexOf('grupo');
const groupOf = Object.fromEntries(meta.slice(2).map((r) => [r[0], r[gCol]]));
const pick = (samples) => {
  const j = samples.map((s) => ex.samples.indexOf(s));
  return ex.matrix.map((r) => j.map((k) => r[k]));
};
const prevalent = (Y, min) => Y.map((r, i) => i).filter((i) => Y[i].filter((v) => v > 0).length / Y[i].length >= min);

console.log('--- 1. Contra LinDA de R ---');
const ref = JSON.parse(readFileSync(join(APP_ROOT, 'tests/fixtures/linda-ref.json'), 'utf8'));
for (const c of ref) {
  for (const k of ['lfc', 'ee', 'p', 'q']) c[k] = Object.values(c[k]); // R las guarda con el nombre del grupo
  let Y = pick(c.muestras);
  const groups = c.muestras.map((s) => groupOf[s]);
  if (c.dividir6) Y = Y.map((r) => r.map((v, j) => (groups[j] === c.dividir6 ? Math.floor(v / 6) : v)));
  const keep = prevalent(Y, 0.1);
  const extra = [];
  if (c.covar) extra.push(c.covar);
  if (c.bloque) [...new Set(c.bloque)].sort().slice(1).forEach((b) => extra.push(c.bloque.map((v) => +(v === b))));
  const { X, groupCols } = groupDesign(groups, c.niveles, c.ref, extra);
  const fit = lindaFit({ Y: keep.map((i) => Y[i]), X });
  const at = c.taxones.map((tx) => keep.findIndex((i) => ex.taxa[i] === tx));
  const cols = groupCols.map((k) => fit.coef(k));
  const R = (key) => c[key].flat();
  const J = (key) => cols.flatMap((r) => at.map((i) => r[key][i]));
  const bias = groupCols.map((k) => fit.bias[k]);
  const rawJ = cols.flatMap((r, a) => at.map((i) => r.lfc[i] + bias[a]));
  const rawR = c.lfc.flatMap((v, a) => v.map((x) => x + [c.sesgo].flat()[a]));
  const f = fit.globalF(groupCols);
  const q = cols.flatMap((r) => { const all = benjaminiHochberg(r.p); return at.map((i) => all[i]); });
  const e = {
    bruto: maxRel(rawJ, rawR), ee: maxRel(J('se'), R('ee')),
    // el sesgo de R se detiene con tolerancia 1,5e-8 por paso (modeest) y aquí
    // con 1e-12: la diferencia, de 1e-7, pasa tal cual a log2FC y p
    sesgo: maxAbs(bias, [c.sesgo].flat()), lfc: maxAbs(J('lfc'), R('lfc')), p: maxAbs(J('p'), R('p')), q: maxAbs(q, R('q')),
    pF: maxAbs(at.map((i) => f.p[i]), c.pF), F: maxRel(at.map((i) => f.F[i]), c.F),
  };
  check(c.nombre + ': taxones, gl y ceros', keep.length === c.total && fit.df === c.gl && (fit.zeroMode === 'impute') === c.imputa, `${keep.length} · gl ${fit.df} · ${fit.zeroMode}`);
  check(c.nombre + ': coeficientes sin corregir y errores estándar', e.bruto < 1e-9 && e.ee < 1e-9, sci(e.bruto) + ' ' + sci(e.ee));
  check(c.nombre + ': sesgo, log2FC, p, q y F global', Math.max(e.sesgo, e.lfc, e.p, e.q, e.pF) < 1e-6 && e.F < 1e-5, Object.entries(e).slice(2).map(([k, v]) => k + ' ' + sci(v)).join(' · '));
}

console.log('--- 2. Etiquetas barajadas ---');
const groups = ex.samples.map((s) => groupOf[s]);
const levels = [...new Set(groups)];
const keep = prevalent(ex.matrix, 0.1);
const Y = keep.map((i) => ex.matrix[i]);
{
  const { X, groupCols } = groupDesign(groups, levels, levels[0], []);
  const real = countSignificant(lindaFit({ Y, X }), groupCols, 0.05);
  const s = lindaShuffle({ Y, groups, levels, ref: levels[0], B: 200, seed: 42, alpha: 0.05 });
  check('14 grupos, n=3: el azar da 5 géneros falsos o menos de media', s.B === 200 && s.mean <= 5, `reales ${real} de ${Y.length} · barajadas ${s.mean.toFixed(2)} · con alguno ${s.anyPct.toFixed(0)}%`);
  const again = lindaShuffle({ Y, groups, levels, ref: levels[0], B: 20, seed: 42, alpha: 0.05 });
  check('misma semilla, mismo resultado', again.counts.join() === s.counts.slice(0, 20).join());
}
{
  // 3 frente a 3: hay 10 repartos distintos y uno es el real, que no debe salir
  const two = groups.map((g, j) => j).filter((j) => ['Grupo D', 'Grupo N'].includes(groups[j]));
  const seen = new Set();
  const s = lindaShuffle({ Y: Y.map((r) => two.map((j) => r[j])), groups: two.map((j) => groups[j]), levels: ['Grupo N', 'Grupo D'], ref: 'Grupo N', B: 200, seed: 1, alpha: 0.05, onSplit: (g) => seen.add(g.map((v) => +(v === g[0])).join('')) });
  check('3 frente a 3: 9 repartos posibles sin contar el real', s.distinct === 9 && seen.size === 9, `${s.distinct} · vistos ${seen.size}`);
  check('el reparto real no aparece entre los barajados', !seen.has(two.map((j) => +(groups[j] === groups[two[0]])).join('')));
}
{
  // dentro de bloque: cada bloque conserva su número de muestras por grupo
  const g = ['a', 'b', 'a', 'b', 'a', 'b', 'a', 'b'], b = ['1', '1', '2', '2', '3', '3', '4', '4'];
  let intact = true;
  const s = lindaShuffle({ Y: Y.slice(0, 60).map((r) => r.slice(0, 8)), groups: g, blocks: b, levels: ['a', 'b'], ref: 'a', extra: ['2', '3', '4'].map((k) => b.map((v) => +(v === k))), B: 50, seed: 3, alpha: 0.05, onSplit: (p) => { for (let i = 0; i < 8; i += 2) if (p[i] === p[i + 1]) intact = false; } });
  check('con bloque, se baraja solo dentro de cada uno', intact && s.distinct === 7, `repartos ${s.distinct}`);
}
{
  const s = lindaShuffle({ Y: [[1, 2], [3, 4], [5, 1]], groups: ['a', 'b'], levels: ['a', 'b'], ref: 'a', B: 10, seed: 1, alpha: 0.05 });
  check('sin repartos alternativos, devuelve null', s === null);
}

console.log('--- 3. Diseños imposibles ---');
{
  const g = ['a', 'a', 'b', 'b'];
  const { X } = groupDesign(g, ['a', 'b'], 'a', [g.map((v) => +(v === 'b'))]);
  let err = '';
  try { lindaFit({ Y: [[1, 2, 3, 4], [4, 3, 2, 1]], X }); } catch (e) { err = e.message; }
  check('columnas colineales → libErr.singularMatrix', err === 'libErr.singularMatrix', err);
  const s = groupDesign(['a', 'b'], ['a', 'b'], 'a', []);
  err = '';
  try { lindaFit({ Y: [[1, 2], [2, 1]], X: s.X }); } catch (e) { err = e.message; }
  check('sin grados de libertad → libErr.fewDf', err === 'libErr.fewDf', err);
}

done('linda', ok);
