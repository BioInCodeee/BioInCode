// tests/beta-rscript.mjs — el script de R de las distancias calculadas desde conteos
// (js/lib/betaRScript.js), ejecutado en R: misma matriz y mismos porcentajes de la
// PCoA que la app; con rarefacción, parecida (R sortea otras lecturas).
//
//   node tests/beta-rscript.mjs

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasR, hasRPackage, skip } from './lib/env.mjs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
if (!hasR() || !hasRPackage('vegan') || !hasRPackage('jsonlite')) skip('falta R, vegan o jsonlite');
const { betaDistanceScript } = await import('../js/lib/betaRScript.js');
const { distancesFromCounts, pcoa, BETA_SEED, MIN_PREV, PSEUDO } = await import('../js/lib/betaDistances.js');

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
const WORK = mkdtempSync(join(tmpdir(), 'bioincode-beta-r-'));
let s = 5; const u = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const samples = ['S1', 'S-2', '3', 'S "4"', "S'5", 'S#6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12'];

for (const T of [60, 400]) { // incrustada en el script y en un archivo aparte
  const p = Array.from({ length: T }, () => u());
  const Y = p.map((q, i) => samples.map((_, j) => (u() < q ? Math.ceil(-Math.log(u()) * (j < 6 === i % 2 < 1 ? 90 : 25)) : 0)));
  const taxa = Y.map((_, i) => 'd__B; g__"G' + i + '"');
  for (const [metric, norm] of [['Bray-Curtis', 'prop'], ['Jaccard', 'prop'], ['Aitchison', ''], ['Bray-Curtis', 'rarefy'], ['Jaccard', 'rarefy']]) {
    const app = distancesFromCounts({ Y, samples }, { metric, norm });
    const script = betaDistanceScript({ taxa, samples, Y, metric, norm, depth: app.depth, seed: BETA_SEED, minPrev: MIN_PREV, pseudo: PSEUDO });
    writeFileSync(join(WORK, 'script.R'), script.text);
    script.dataFiles.forEach((f) => writeFileSync(join(WORK, f.filename), f.text));
    writeFileSync(join(WORK, 'probe.R'), 'pdf(NULL)\ninvisible(capture.output(source("script.R", encoding = "UTF-8")))\nwriteLines(as.character(jsonlite::toJSON(list(D = as.matrix(D), pct = porcentaje, n = rownames(X)), digits = NA)), "out.json")');
    const tag = `${metric} ${norm} (${T} taxones)`;
    let r = null, err = '';
    try { execFileSync('Rscript', ['probe.R'], { cwd: WORK, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }); r = JSON.parse(readFileSync(join(WORK, 'out.json'), 'utf8')); } catch (e) { err = String(e.stderr || e.message).slice(-400); }
    if (!r) { check(tag + ': el script corre en R', false, err); continue; }
    const diff = Math.max(...app.matrix.flatMap((row, i) => row.map((v, j) => Math.abs(v - r.D[i][j]))));
    const pct = pcoa(app.matrix).proportionExplained;
    const dp = Math.max(Math.abs(pct[0] - r.pct[0]), Math.abs(pct[1] - r.pct[1]));
    const named = r.n.join('|') === samples.join('|');
    if (norm === 'rarefy') check(tag + ': parecida a la de R', diff < 0.12 && dp < 4 && named, 'máx. diferencia ' + diff.toFixed(3) + '; eje 1 ' + pct[0].toFixed(1) + ' % y ' + r.pct[0].toFixed(1) + ' %');
    else check(tag + ': misma matriz y mismos porcentajes', diff < 1e-12 && dp < 1e-9 && named, diff.toExponential(1));
  }
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
