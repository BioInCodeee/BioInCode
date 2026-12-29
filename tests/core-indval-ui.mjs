// tests/core-indval-ui.mjs — IndVal en Biomarcadores y el modo núcleo de la
// página de compartidos: blancos fuera, pilas como bloque y como unidad.
//
//   QL_TEST_PORT=8987 node tests/core-indval-ui.mjs

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }
const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'indval' });
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(150); } return false; };
const go = async (hash) => { await c.ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(900); };
const q = (sel) => c.ev(`document.querySelector('#app-view ${sel}')?.textContent || ''`);
const view = () => c.ev(`document.querySelector('#app-view').textContent`);
const set = (sel, value) => c.ev(`(() => { const s = document.querySelector('#app-view ${sel}'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change')); })()`);
const COL = 'pila<img src=x onerror="window.__xss=1">';

try {
  await c.setViewport(1280, 1400);
  await c.goto(); await sleep(1200);
  // 8 pilas × 4 muestras + 1 blanco. g__SoloA marca A; g__SoloP0 está en una sola pila
  // la promesa se guarda en window: sin referencia, Chrome cargado la recoge («Promise was collected»)
  await c.ev(`(window.__seed = (async () => {
    const { setSlot, registerFile } = await import('/js/state.js');
    const COL = ${JSON.stringify(COL)};
    let s = 5; const u = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const ids = Array.from({ length: 32 }, (_, i) => 'S' + (i + 1)).concat('blanco1');
    const pile = (i) => i >> 2, isA = (i) => i < 32 && pile(i) % 2 === 0;
    const f = registerFile('prueba.tsv', 0, '');
    setSlot('metadata', { sourceFileId: f, sampleIdKey: 'id', headers: ['id', 'trat', 'dia', COL], rows: ids.map((id, i) => ({ id, trat: i === 32 ? '' : isA(i) ? 'A' : 'B', dia: String((i % 4) * 7), [COL]: i === 32 ? '' : 'P' + pile(i) })) });
    const row = (name, fn) => Object.fromEntries([['taxon', name], ...ids.map((id, i) => [id, String(fn(i))])]);
    setSlot('taxaCounts', { sourceFileId: f, taxonKey: 'taxon', headers: ['taxon', ...ids], rows: [
      row('d__B;g__Comun', (i) => 500 + Math.round(u() * 50)), row('d__B;g__SoloA', (i) => (isA(i) ? 50 + Math.round(u() * 20) : 0)),
      row('d__B;g__SoloP0', (i) => (i < 4 ? 40 : 0)), row('d__B;g__Ruido', (i) => (u() < 0.5 ? 0 : Math.round(u() * 80))),
      row('d__B;g__Blanco', (i) => (i === 32 ? 900 : 0)),
    ] });
  })())`);

  // ---- IndVal ----
  await go('#/barplots');
  await c.ev(`[...document.querySelectorAll('#app-view .ql-tab')].find((b) => /candidatos/i.test(b.textContent)).click()`); await sleep(500);
  await c.ev(`[...document.querySelectorAll('#app-view .ql-seg-btn')].find((b) => b.textContent === 'IndVal').click()`); await sleep(500);
  const table = () => q('[data-indval-table]');
  check('sin bloque: avisa de la columna de pila', /sin él salen indicadores falsos/.test(await view()));
  check('dice el blanco que deja fuera', /Blancos fuera del cálculo: 1\./.test(await view()));
  check('el indicador de A sale con grupo A', /SoloA.*A/.test(await table()), (await table()).slice(0, 120));
  check('el taxón del blanco no está', !/Blanco/.test(await table()));
  await set('[data-indval-block]', COL); await sleep(500);
  check('con la pila como bloque: pilas enteras, 70 repartos y p mínimo 0,029', /se reparten enteros/.test(await q('[data-indval-arr]')) && /: 70;/.test(await q('[data-indval-arr]')) && /0\.028/.test(await q('[data-indval-arr]')), await q('[data-indval-arr]'));
  check('el aviso de pila desaparece', (await q('[data-repeated-units]')) === '');
  check('hay barras y botón de script de R', await c.ev(`!!document.querySelector('#app-view svg [data-ce="bars"] rect')`) && /script R/i.test(await view()));
  await go('#/informe');
  await c.ev(`document.querySelector('#app-view .ql-btn-primary').click()`);
  check('los Métodos del informe cuentan el IndVal y el bloque', await waitFor(async () => /IndVal\.g/.test(await view()) && /valores enteros de/.test(await view())), (await view()).slice(0, 100));

  // ---- núcleo ----
  await go('#/venn');
  await c.ev(`document.querySelector('#app-view [data-venn-tab="core"]').click()`); await sleep(600);
  await set('[data-core-group]', 'trat'); await sleep(500);
  const n = () => q('[data-core-n]');
  check('por defecto cuenta por pila: 8 unidades', (await n()) === '8', await n());
  check('el taxón de una sola pila no es núcleo', !/SoloP0/.test(await q('[data-core-table]')) && /Comun/.test(await q('[data-core-table]')));
  await set('[data-core-prevalence]', '12'); await sleep(400);
  check('con prevalencia 12 % por pila entra (1 de 8)', /SoloP0/.test(await q('[data-core-table]')));
  await set('[data-core-unit]', ''); await sleep(400);
  check('por muestra: 32, sin el blanco', (await n()) === '32', await n());
  check('dibuja el Venn de los dos grupos y la rejilla', await c.ev(`!!document.querySelector('#app-view .vn-region') && document.querySelectorAll('#app-view svg rect').length >= 48`));
  await set('[data-core-detection]', '0.5'); await sleep(400);
  check('sin aviso de profundidad con 0,5 % y unas 600 lecturas', (await q('[data-core-warn]')) === '');
  await set('[data-core-detection]', '0.01'); await sleep(400);
  check('con 0,01 % avisa de la profundidad', /una sola lectura/.test(await q('[data-core-warn]')));

  await set('[data-core-unit]', 'dia'); await sleep(400);
  check('unidad con valores en los dos grupos: avisa de que se juntan', /aparecen en varios grupos/.test(await q('[data-core-warn]')) || /aparecen en varios grupos/.test(await view()));
  await set('[data-core-group]', 'dia'); await sleep(500);
  check('al agrupar por la columna de unidad, deja de usarla como unidad', (await n()) === '32' && (await c.ev(`document.querySelector('#app-view [data-core-unit]').value`)) === '', await n());

  await go('#/barplots');
  await c.ev(`[...document.querySelectorAll('#app-view .ql-tab')].find((b) => /candidatos/i.test(b.textContent)).click()`); await sleep(400);
  await c.ev(`[...document.querySelectorAll('#app-view .ql-seg-btn')].find((b) => b.textContent === 'IndVal').click()`); await sleep(500);
  await c.ev(`[...document.querySelectorAll('#app-view .ql-seg-btn')].find((b) => b.textContent === 'Kruskal-Wallis').click()`); await sleep(500);
  await go('#/informe');
  await c.ev(`document.querySelector('#app-view .ql-btn-primary').click()`); await sleep(1500);
  check('al volver a Kruskal-Wallis, los Métodos ya no citan IndVal', !/IndVal\.g/.test(await view()) && /barplots apilados/.test(await view()));

  check('el nombre de la columna no se ejecuta', !(await c.ev(`!!window.__xss || !!document.querySelector('#app-view img[src="x"]')`)));
  check('sin errores de consola', c.problems.length === 0, c.problems.slice(0, 3).join(' | '));
  if (process.env.QL_SHOT) {
    await set('[data-core-detection]', '0.1'); await sleep(500);
    await c.screenshot(process.env.QL_SHOT + '-core.png');
    await go('#/barplots');
    await c.ev(`[...document.querySelectorAll('#app-view .ql-tab')].find((b) => /candidatos/i.test(b.textContent)).click()`); await sleep(400);
    await c.ev(`[...document.querySelectorAll('#app-view .ql-seg-btn')].find((b) => b.textContent === 'IndVal').click()`); await sleep(600);
    await c.screenshot(process.env.QL_SHOT + '-indval.png');
  }
} catch (e) {
  check('sin excepciones', false, String(e && e.stack || e));
} finally {
  c.kill();
  if (server.started) server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
