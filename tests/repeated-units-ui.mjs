// tests/repeated-units-ui.mjs — el aviso de muestras repetidas de la misma pila sale en
// alfa, PERMANOVA y LinDA, desaparece al elegir el bloque o la unidad, y el
// nombre de la columna se pinta como texto.
//
//   QL_TEST_PORT=8979 node tests/repeated-units-ui.mjs

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }
const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'repeated' });
const hint = () => c.ev(`document.querySelector('#app-view [data-repeated-units]')?.textContent || ''`);
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(150); } return false; };
const go = async (hash) => { await c.ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(900); };
const COL = 'pila<img src=x onerror="window.__xss=1">';

try {
  await c.setViewport(1280, 1400);
  await c.goto(); await sleep(1200);
  // la promesa se guarda en window: sin referencia, Chrome cargado la recoge («Promise was collected»)
  await c.ev(`(window.__seed = (async () => {
    const { setSlot, registerFile } = await import('/js/state.js');
    const COL = ${JSON.stringify(COL)};
    let s = 5; const u = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const ids = Array.from({ length: 32 }, (_, i) => 'S' + (i + 1));
    const pile = (i) => i >> 2;
    const f = registerFile('prueba.tsv', 0, '');
    setSlot('metadata', { sourceFileId: f, sampleIdKey: 'id', headers: ['id', 'trat', 'dia', COL], rows: ids.map((id, i) => ({ id, trat: pile(i) % 2 ? 'A' : 'B', dia: String((i % 4) * 7), [COL]: 'P' + pile(i) })) });
    setSlot('taxaCounts', { sourceFileId: f, taxonKey: 'taxon', headers: ['taxon', ...ids], rows: Array.from({ length: 30 }, (_, k) => { const pe = Array.from({ length: 8 }, () => u() * 60); return Object.fromEntries([['taxon', 'g__T' + k], ...ids.map((id, i) => [id, String(Math.round(5 + pe[pile(i)] + u() * 20))])]); }) });
    const pts = ids.map((_, i) => [pile(i) * 0.05 + u() * 0.1, u() * 0.2]);
    setSlot('betaDiversity', { metrics: { bray: { sourceFileId: f, sampleIds: ids, matrix: ids.map((_, i) => ids.map((_, j) => Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]))) } } });
  })())`);

  await go('#/beta');
  const card = `document.querySelector('#app-view [data-perm-body]')`;
  if (!(await waitFor(() => c.ev(`!!${card}`), 1500))) {
    // la PERMANOVA puede estar en otra pestaña del módulo
    await c.ev(`[...document.querySelectorAll('#app-view [role="tab"], #app-view .ql-tab')].find((b) => /PERMANOVA|estad/i.test(b.textContent))?.click()`);
  }
  check('PERMANOVA sin bloque: el aviso nombra la columna', await waitFor(async () => (await hint()).includes('«pila<img')), (await hint()).slice(0, 90));
  await c.ev(`(() => { const s = [...${card}.closest('section').querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '')); s.value = ${JSON.stringify(COL)}; s.dispatchEvent(new Event('change')); })()`);
  check('con la pila como bloque, el aviso desaparece y se reparten bloques', await waitFor(async () => /bloques enteros/.test(await c.ev(`${card}?.textContent || ''`))) && (await hint()) === '');

  await go('#/alfa');
  check('alfa: el aviso sale junto al test de grupos', await waitFor(async () => /marca la casilla/.test(await hint())), (await hint()).slice(0, 90) || (await c.ev(`location.hash + ' ' + document.querySelector('#app-view').textContent.slice(0, 120)`)));
  const view = () => c.ev(`document.querySelector('#app-view').textContent`);
  const rows = () => c.ev(`document.querySelector('#app-view table.ql-table').querySelectorAll('tbody tr').length`);
  const omni = () => c.ev(`document.querySelector('#app-view [data-omnibus]')?.textContent || ''`);
  const before = await omni();
  check('sin marcar, una fila por muestra', (await rows()) === 32, String(await rows()));
  await c.ev(`document.querySelector('#app-view [data-unit-toggle]').click()`);
  check('al marcarlo, una fila por pila', await waitFor(async () => (await rows()) === 8), String(await rows()));
  check('el test se repite con las medias y el aviso desaparece', (await omni()) !== before && (await hint()) === '', (await omni()).slice(0, 80));
  check('dice cuántas unidades hay por grupo', /A: 4 unidades/.test(await view()) && /B: 4 unidades/.test(await view()));
  check('la nota del gráfico habla de medias', /Cada punto es la media/.test(await view()) && !/Cada punto es una muestra/.test(await view()));
  await go('#/informe');
  await c.ev(`document.querySelector('#app-view .ql-btn-primary').click()`);
  check('los Métodos del informe lo dicen', await waitFor(async () => /se promediaron/.test(await view())), (await view()).slice(0, 100));

  await go('#/diferencial');
  check('LinDA: el aviso sale en los controles', await waitFor(async () => /Unidad biológica/.test(await hint())), (await hint()).slice(0, 90) || (await c.ev(`location.hash + ' ' + document.querySelector('#app-view').textContent.slice(0, 120)`)));
  await c.ev(`(() => { const s = document.querySelector('#app-view [data-linda-key="unit"]'); s.value = ${JSON.stringify(COL)}; s.dispatchEvent(new Event('change')); })()`); await sleep(500);
  check('con la unidad elegida, el aviso desaparece', (await hint()) === '');

  check('el nombre de la columna no se ejecuta', !(await c.ev(`!!window.__xss || !!document.querySelector('#app-view img[src="x"]')`)));
  check('sin errores de consola', c.problems.length === 0, c.problems.slice(0, 3).join(' | '));
} catch (e) {
  check('sin excepciones', false, String(e && e.stack || e));
} finally {
  c.kill();
  if (server.started) server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
