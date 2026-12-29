// tests/permanova-ui.mjs — PERMANOVA con covariables y bloque en #/beta
// (js/modules/betaDiversity.js + js/lib/permanovaModel.js), con los datos de ejemplo.
//
//   QL_TEST_PORT=<puerto> node tests/permanova-ui.mjs
//   SHOT_DIR=/ruta node tests/permanova-ui.mjs   → además guarda capturas

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }

const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'permanova-ui' });

const CARD = `[...document.querySelectorAll('#app-view section.ql-card')].find((s) => /PERMANOVA/.test(s.querySelector('h2')?.textContent || '') && !/PERMDISP/.test(s.querySelector('h2').textContent))`;
const body = () => c.ev(`(${CARD})?.querySelector('[data-perm-body]')?.textContent.replace(/\\s+/g, ' ') || ''`);
const waitTable = async () => { for (let i = 0; i < 100; i++) { if (await c.ev(`!!(${CARD})?.querySelector('[data-perm-body] table')`)) return true; await sleep(150); } return false; };
const pickSel = (idx, value) => c.ev(`(() => { const s = (${CARD}).querySelectorAll('select')[${idx}]; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change')); })()`);
const tick = (col) => c.ev(`(() => { const b = (${CARD}).querySelector('input[data-perm-cov=${JSON.stringify(col)}]'); b.checked = !b.checked; b.dispatchEvent(new Event('change')); })()`);
const rows = () => c.ev(`[...(${CARD}).querySelectorAll('[data-perm-body] tbody tr')].map((tr) => [...tr.cells].map((x) => x.textContent.trim()))`);
const shot = async (name) => { if (process.env.SHOT_DIR) await c.screenshot(process.env.SHOT_DIR + '/' + name + '.png'); };

try {
  await c.setViewport(1280, 1600);
  await c.goto(); await sleep(1500);
  await c.ev(`(async () => { const m = await import('/js/lib/exampleData.js'); await m.loadRealCommunityData(); })()`);
  await sleep(1500);
  await c.ev(`location.hash = '#/beta'`); await sleep(2500);
  await c.ev(`(() => { const b = [...document.querySelectorAll('#app-view .ql-tab, #app-view .ql-seg-btn')].find((x) => /^Mapa de calor$/.test(x.textContent.trim())); if (b) b.click(); })()`); await sleep(1500);

  check('un factor: tabla de grupo, residual y total', await waitTable() && (await rows()).length === 3);
  check('sin bloque: permutación libre', /Permutación libre/.test(await body()));
  const sel0 = await c.ev(`[...(${CARD}).querySelectorAll('select')].map((s) => s.options.length + ':' + [...s.options].map((o) => o.textContent).slice(0, 2).join('/'))`);
  check('hay selector de bloque con «Ninguno» y casillas de «Ajustar por»', sel0.some((s) => /Ninguno/.test(s)) && await c.ev(`(${CARD}).querySelectorAll('input[data-perm-cov]').length > 2`), JSON.stringify(sel0));

  // grupo constante en cada bloque → between, con el tiempo como covariable
  await pickSel(0, 'variable_1'); await sleep(600); await waitTable();
  await pickSel(1, 'grupo'); await sleep(600); await waitTable();
  await tick('tiempo_dias'); await sleep(600);
  check('con covariable y bloque se calcula', await waitTable());
  const r = await rows();
  const text = await body();
  check('una fila por término: grupo, covariable, bloque, residual, total', r.length === 5, r.map((x) => x[0]).join(' | '));
  check('esquema entre bloques enteros y unidad de réplica', /bloques enteros/.test(text) && /unidad de réplica es el bloque/.test(text));
  check('aviso de pocos repartos si los hay', /repartos posibles/.test(text) === /Solo hay/.test(text));
  check('aviso en el PERMDISP: no tiene en cuenta los bloques', await c.ev(`/no tiene en cuenta los bloques/.test(document.querySelector('#app-view').textContent)`));
  await shot('permanova-between');

  // grupo que varía dentro de bloque → within
  await tick('tiempo_dias'); await sleep(500);
  await pickSel(0, 'replicate'); await sleep(600); await waitTable();
  await pickSel(1, 'grupo'); await sleep(600);
  check('«replicate» dentro de cada grupo → permutación dentro de bloques', await waitTable() && /solo dentro de cada bloque/.test(await body()));
  await tick('tiempo_dias'); await sleep(1200);
  check('covariable constante por bloque con el bloque en el modelo → error llano', /tiempo_dias.*misma información/.test(await body()), (await body()).slice(0, 160));
  await tick('tiempo_dias'); await sleep(800); await waitTable();
  await shot('permanova-within');

  // error con texto llano: covariable que repite el grupo
  await pickSel(0, 'variable_1'); await sleep(500); await waitTable();
  await pickSel(1, ''); await sleep(500);
  await c.ev(`(() => { const cov = (${CARD}).querySelector('input[data-perm-cov="variable_1"]'); return !!cov; })()`);
  check('el desplegable de bloque vuelve a «Ninguno»', await c.ev(`(${CARD}).querySelectorAll('select')[1].value === ''`));
} catch (e) {
  check('sin excepciones', false, String(e && e.stack || e));
} finally {
  c.kill && c.kill();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
