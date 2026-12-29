// tests/permanova-rscript.mjs — el script de R de la PERMANOVA con covariables y
// bloque (permanovaScript) corre en R real y da las mismas SS y pseudo-F que
// permanovaModel(); los p (estocásticos) coinciden dentro del error de Monte Carlo.
//
//   node tests/permanova-rscript.mjs

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasR, hasRPackage, skip } from './lib/env.mjs';
import { permanovaScript } from '../js/lib/rScriptBuilders.js';
import { permanovaModel } from '../js/lib/permanovaModel.js';

if (!hasR()) skip('no hay Rscript');
if (!hasRPackage('vegan') || !hasRPackage('jsonlite')) skip('faltan vegan/jsonlite');

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

function mb(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mb(2026);
const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const dist = (P) => P.map((a) => P.map((b) => Math.hypot(...a.map((x, k) => x - b[k]))));

function run(s, hasBlockP) {
  const dir = mkdtempSync(join(tmpdir(), 'bioincode-permr-'));
  writeFileSync(join(dir, 'script.R'), s.text);
  s.dataFiles.forEach((f) => writeFileSync(join(dir, f.filename), f.text));
  execFileSync('Rscript', ['script.R'], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 64 << 20 });
  writeFileSync(join(dir, 'probe.R'), 'invisible(capture.output(source("script.R")))\n' +
    'o <- list(terms = rownames(resultado), SS = resultado$SumOfSqs, F = resultado$F, p = resultado$`Pr(>F)`' +
    (hasBlockP ? ', pentre = as.list(p_entre)' : '') + ')\n' +
    'writeLines(as.character(jsonlite::toJSON(o, digits = NA, na = "null")), "out.json")');
  execFileSync('Rscript', ['probe.R'], { cwd: dir, stdio: ['ignore', 'ignore', 'ignore'], maxBuffer: 64 << 20 });
  return JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
}

const PERMS = 499, SEED = 7;
function scenario(name, { ids, groups, covs, block, P }) {
  const D = dist(P);
  const spec = { group: groups, covariates: covs, block, groupName: 'grupo', blockName: 'bloque' };
  const js = permanovaModel(D, spec, { permutations: PERMS, seed: SEED });
  if (js.error) { check(name + ': sin error en JS', false, js.error); return; }
  const s = permanovaScript({
    metricName: 'euclidea', groupCol: 'grupo', sampleIds: ids, groups, matrix: D, permutations: PERMS, seed: SEED, nDropped: 0,
    covariates: covs, block, blockCol: 'bloque', scheme: js.scheme, covSchemes: js.terms.filter((t) => t.kind === 'cov').map((t) => t.scheme),
  });
  let r;
  try { r = run(s, js.scheme === 'between'); } catch (e) { check(name + ': el script corre en R', false, String(e.stderr || e.message).slice(-400)); return; }
  check(name + ': el script corre en R sin errores', true);
  const names = ['grupo', ...covs.map((_, i) => 'cov' + (i + 1))];
  const ok = names.every((nm, i) => {
    const k = r.terms.indexOf(nm), t = js.terms[i];
    return k >= 0 && Math.abs(r.SS[k] - t.SS) < 1e-8 * Math.abs(t.SS) && Math.abs(r.F[k] - t.F) < 1e-8 * Math.abs(t.F);
  });
  check(name + ': SS y pseudo-F de R = permanovaModel (' + js.terms.map((t) => t.F == null ? '-' : t.F.toFixed(3)).join(', ') + ')', ok);
  const pTol = (p) => 4 * Math.sqrt(Math.max(p, 0.02) * (1 - Math.min(p, 0.98)) / PERMS) + 2 / (PERMS + 1);
  const pR = js.scheme === 'between' ? r.pentre.grupo[0] : r.p[r.terms.indexOf('grupo')];
  check(`${name}: p del grupo compatible (R ${pR.toFixed(3)} vs JS ${js.terms[0].p.toFixed(3)})`, Math.abs(pR - js.terms[0].p) <= pTol(js.terms[0].p));
}

{ // libre: covariable numérica
  const n = 30, ids = Array.from({ length: n }, (_, i) => 'S' + i), groups = ids.map((_, i) => 'G' + (i % 3));
  const x = ids.map((_, i) => g() + 0.4 * (i % 3));
  const P = ids.map((_, i) => [g() + 0.6 * (i % 3), g() + 0.5 * x[i], g()]);
  scenario('libre', { ids, groups, covs: [{ name: 'pH', type: 'num', values: x }], block: null, P });
}
{ // within: 6 bloques con los dos grupos dentro, y una covariable categórica
  const ids = [], groups = [], block = [], k = [];
  for (let b = 0; b < 6; b++) for (let r = 0; r < 4; r++) { ids.push(`S${b}_${r}`); block.push('B' + b); groups.push(r < 2 ? 'A' : 'B'); k.push(r % 2 ? 'u' : 'v'); }
  const off = Array.from({ length: 6 }, () => [g() * 2, g() * 2, g() * 2]);
  const P = ids.map((_, i) => off[+block[i].slice(1)].map((o, d) => o + g() + (groups[i] === 'A' && d === 0 ? 0.8 : 0)));
  scenario('within', { ids, groups, covs: [{ name: 'k', type: 'cat', values: k }], block, P });
}
{ // between: 8 pilas × 3, un tratamiento por pila, covariable que varía dentro
  const ids = [], groups = [], block = [], x = [];
  for (let b = 0; b < 8; b++) for (let r = 0; r < 3; r++) { ids.push(`S${b}_${r}`); block.push('P' + b); groups.push(b % 2 ? 'T1' : 'T2'); x.push(g()); }
  const off = Array.from({ length: 8 }, () => [g() * 1.5, g() * 1.5, g() * 1.5]);
  const P = ids.map((_, i) => off[+block[i].slice(1)].map((o, d) => o + g() + (d === 1 ? 0.5 * x[i] : 0)));
  scenario('between', { ids, groups, covs: [{ name: 'temperatura', type: 'num', values: x }], block, P });
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
