// tests/linda-rscript.mjs — el script de R de «Calcular desde conteos»
// (js/lib/lindaRScript.js) se ejecuta con MicrobiomeStat y da los mismos
// log2FC, errores, p, q y F global que la app. Cubre las dos vías de ceros,
// covariables, bloque, réplicas sumadas y nombres con comillas y espacios.
//
//   R_LIBS=<biblioteca con MicrobiomeStat> node tests/linda-rscript.mjs

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasRPackage } from './lib/env.mjs';
import { buildLindaInput } from '../js/lib/lindaData.js';
import { lindaAnalysis } from '../js/lib/linda.js';
import { lindaScript } from '../js/lib/lindaRScript.js';

if (!hasRPackage('MicrobiomeStat') || !hasRPackage('jsonlite')) { console.log('(sin MicrobiomeStat en R: se salta)'); process.exit(2); }

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

let s = 99;
const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const norm = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());

/** Comunidad con ceros; con `effect` 0 la profundidad no depende del grupo, y `deep` da más profundidad al segundo grupo (fuerza la imputación). */
function dataset({ levels, perGroup, nTaxa, deep = 1, reps = 1, effect = 1.8 }) {
  const rows = [], samples = [];
  levels.forEach((g, gi) => { for (let i = 0; i < perGroup; i++) {
    const effort = Math.exp(0.05 * norm()) * (gi === 1 ? deep : 1), pH = (6 + rnd()).toFixed(2).replace('.', ',');
    const own = Array.from({ length: nTaxa }, (_, k) => Math.exp((k % 9) * 0.6 - 0.5 + 0.7 * norm() + (gi && k % 10 === 0 ? effect : 0)));
    for (let r = 0; r < reps; r++) {
      const id = `S${samples.length + 1}`;
      samples.push({ id, v: own.map((m) => Math.floor(m * effort * (0.7 + 0.6 * rnd()))) });
      rows.push({ id, 'grupo "x"': g, pH, turno: 'mt'[i % 2], parcela: 'P' + (i % 3), tubo: 'tubo ' + gi + '-' + i });
    }
  } });
  return {
    table: { isCounts: true, taxa: Array.from({ length: nTaxa }, (_, k) => (k < 2 ? 'g__uncultured' : `d__Bacteria;g__T"${k}`)), samples: samples.map((x) => x.id), Y: Array.from({ length: nTaxa }, (_, k) => samples.map((x) => x.v[k])) },
    meta: { headers: ['id', 'grupo "x"', 'pH', 'turno', 'parcela', 'tubo'], sampleIdKey: 'id', rows },
  };
}

const two = ['control', 'con # y "comillas"'], three = [...two, "l'été 3"];
const CASES = [
  ['dos grupos, pseudoconteo', dataset({ levels: two, perGroup: 8, nTaxa: 80, effect: 0 }), {}, 'pseudo'],
  ['dos grupos, imputación', dataset({ levels: two, perGroup: 8, nTaxa: 80, deep: 4 }), {}, 'impute'],
  ['tres grupos, pH, turno y parcela', dataset({ levels: three, perGroup: 9, nTaxa: 70, deep: 3 }), { covariates: ['pH', 'turno'], blockCol: 'parcela' }, 'impute'],
  ['tres grupos con réplicas sumadas', dataset({ levels: three, perGroup: 6, nTaxa: 60, reps: 2 }), { unitCol: 'tubo' }, null],
  ['tabla grande, en archivo aparte', dataset({ levels: two, perGroup: 6, nTaxa: 700 }), {}, null],
];

const dir = mkdtempSync(join(tmpdir(), 'bioincode-linda-'));
const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
for (const [i, [name, d, o, zero]] of CASES.entries()) {
  const input = buildLindaInput({ ...d, groupCol: 'grupo "x"', ref: 'control', ...o });
  if (!input.ok) { check(name, false, input.error); continue; }
  const fit = lindaAnalysis(input);
  if (zero) check(name + ': vía de ceros prevista', fit.zeroMode === zero, fit.zeroMode);
  const script = lindaScript({ input, fit, groupCol: 'grupo "x"', blockCol: o.blockCol, unitCol: o.unitCol, minPrev: 10 });
  script.dataFiles.forEach((f) => writeFileSync(join(dir, f.filename), f.text));
  const file = join(dir, `caso${i}.R`), out = join(dir, `caso${i}.json`);
  // la variante mixta va comentada: con bloque, se descomenta para ver que corre
  const mixed = o.blockCol ? script.text.split('\n').map((l) => l.replace(/^# (mixto <-|str\(mixto)/, '$1').replace(/^# {15}(?= )/, '')).join('\n') : script.text;
  writeFileSync(file, mixed + `\nwriteLines(jsonlite::toJSON(list(r = resultado, g = if (exists("global") && is.data.frame(global)) global else NULL, m = if (exists("mixto")) names(mixto$output) else NULL), digits = NA, null = "null"), ${JSON.stringify(out)})\n`);
  try { execFileSync('Rscript', ['--vanilla', file], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { check(name, false, String(e.stderr).slice(-400)); continue; }
  const { readFileSync } = await import('node:fs');
  const r = JSON.parse(readFileSync(out, 'utf8'));
  const app = fit.contrasts.flatMap((c) => input.taxa.map((taxon, k) => ({ contraste: c.level, taxon, log2FoldChange: c.lfc[k], lfcSE: c.se[k], pvalue: c.p[k], padj: c.q[k] })));
  const same = r.r.length === app.length && app.every((a, k) => a.contraste === r.r[k].contraste && a.taxon === r.r[k].taxon);
  const diff = Object.fromEntries(['log2FoldChange', 'lfcSE', 'pvalue', 'padj'].map((k) => [k, far(app.map((x) => x[k]), r.r.map((x) => x[k]))]));
  check(name + ': mismas filas y valores que la app', same && Object.values(diff).every((v) => v < 1e-6), `${app.length} filas, dif. máx. ${Math.max(...Object.values(diff)).toExponential(1)}`);
  if (fit.global) check(name + ': misma F global', far(fit.global.F, r.g.map((x) => x.F)) < 1e-4 && far(fit.global.q, r.g.map((x) => x.padj)) < 1e-6, 'dif. máx. ' + far(fit.global.F, r.g.map((x) => x.F)).toExponential(1));
  if (o.blockCol) check(name + ': la variante mixta corre', Array.isArray(r.m) && r.m.length >= 2, (r.m || []).join(' | '));
}

console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
