// tests/controls-rscript.mjs — el script de R descargable de «Controles y
// limpieza» (js/lib/decontamRScript.js), ejecutado en R de verdad, con prevalencia
// y con frecuencia: marca los mismos taxones que la app y deja la misma tabla limpia.
//
//   QL_TEST_PORT=8981 node tests/controls-rscript.mjs

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { findChrome, hasR, hasRPackage, skip } from './lib/env.mjs';

if (!findChrome()) skip('no se encontró Chrome/Chromium');
if (!hasR() || !hasRPackage('decontam') || !hasRPackage('jsonlite')) skip('falta R, decontam o jsonlite');
const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'controls-rscript' });
const VIEW = '#app-view ';
let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
const WORK = mkdtempSync(join(tmpdir(), 'bioincode-controls-r-'));

try {
  await c.setViewport(1280, 1600);
  await c.goto(); await sleep(1500);
  await c.ev(`location.hash = '#/controles'`); await sleep(800);
  await c.ev(`[...document.querySelectorAll('${VIEW}.ql-empty button')].find((b) => /sintético/i.test(b.textContent)).click()`); await sleep(1500);
  await c.ev(`window.__blobs = []; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__blobs.push(b); return o(b); };`);

  // una muestra sin concentración medida: la app la deja fuera del ajuste y el script también
  await c.ev(`(async () => { const { state, setSlot } = await import('/js/state.js'); const m = state.metadata; setSlot('metadata', { ...m, rows: m.rows.map((r) => (r.SampleID === 'M05' ? { ...r, adn_ng_ul: '' } : r)) }); })()`); await sleep(800);
  for (const method of ['prevalence', 'frequency']) {
    await c.ev(`(() => { const s = document.querySelector('${VIEW}select[data-k="method"]'); s.value = ${JSON.stringify(method)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(900);
    // los marcados por la puntuación (motivo «puntuación…») y la selección completa
    const app = await c.ev(`(() => { const rows = [...document.querySelectorAll('${VIEW}[data-controls-list] tbody tr')]; return { flagged: rows.filter((r) => /puntuación/.test(r.cells[7].textContent)).map((r) => r.cells[1].textContent), } })()`);
    await c.ev(`window.__blobs.length = 0; document.querySelector('${VIEW}.ql-rscript-btn').click()`); await sleep(400);
    const script = await c.ev(`window.__blobs[0].text()`);
    await c.ev(`window.__blobs.length = 0; document.querySelector('${VIEW}[data-act="tsv"]').click()`); await sleep(400);
    const tsv = (await c.ev(`window.__blobs[0].text()`)).trim().split('\n').map((l) => l.split('\t'));
    const dir = join(WORK, method);
    execFileSync('mkdir', ['-p', dir]);
    writeFileSync(join(dir, 'script.R'), script);
    let ran = true, err = '';
    try { execFileSync('Rscript', ['script.R'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 << 20 }); } catch (e) { ran = false; err = String(e.stderr || e.message).slice(-500); }
    check(method + ': el script corre en R sin errores', ran, err);
    writeFileSync(join(dir, 'probe.R'), 'invisible(capture.output(suppressWarnings(source("script.R"))))\n' +
      'writeLines(as.character(jsonlite::toJSON(list(flagged = rownames(res)[res$contaminant], taxa = rownames(limpia), samples = colnames(limpia), values = as.vector(t(limpia))), digits = NA, auto_unbox = FALSE)), "out.json")');
    execFileSync('Rscript', ['probe.R'], { cwd: dir, stdio: ['ignore', 'ignore', 'ignore'], maxBuffer: 64 << 20 });
    const r = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
    const same = (a, b) => a.length === b.length && [...a].sort().join('\u0001') === [...b].sort().join('\u0001');
    check(method + ': R marca los mismos taxones que la app (' + app.flagged.length + ')', same(r.flagged, app.flagged) && app.flagged.length > 0, 'R ' + r.flagged.length + ' app ' + app.flagged.length);
    const head = tsv[0].slice(1), rowsT = tsv.slice(1);
    const vals = rowsT.flatMap((x) => x.slice(1).map(Number));
    check(method + ': misma tabla limpia (taxones, muestras y conteos)', same(r.taxa, rowsT.map((x) => x[0])) && same(r.samples, head) &&
      r.taxa.join() === rowsT.map((x) => x[0]).join() && r.samples.join() === head.join() && vals.length === r.values.length && vals.every((v, i) => v === r.values[i]), r.taxa.length + ' taxones, ' + r.samples.length + ' muestras');
  }
} catch (e) {
  console.error('EXCEPCIÓN:', e.message);
  failed = true;
} finally {
  c.kill();
  if (server.started) server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
