// tests/constrained-test-ui.mjs — dbRDA y test de permutaciones en la pestaña de
// ordenación restringida de Diversidad beta.
//
//   QL_TEST_PORT=8987 node tests/constrained-test-ui.mjs
//   SHOT_DIR=/ruta node tests/constrained-test-ui.mjs   → además guarda capturas

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }
const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'constrained' });
const V = '#app-view ';
const waitFor = async (fn, ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(150); } return false; };
const go = async (hash) => { await c.ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(900); };
const panel = () => c.ev(`document.querySelector('${V}[data-constr-test]')?.textContent || ''`);
const click = (sel, re) => c.ev(`[...document.querySelectorAll('${V}${sel}')].find((x) => ${re}.test(x.textContent))?.click()`);
const block = (v) => c.ev(`(() => { const x = document.querySelector('${V}select[data-constr-block]'); x.value = ${JSON.stringify(v)}; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const tick = (name) => c.ev(`[...document.querySelectorAll('${V}input[data-constr-var]')].find((x) => x.dataset.constrVar === ${JSON.stringify(name)}).click()`);
const methods = () => c.ev(`import('/js/lib/methodsText.js').then((m) => JSON.stringify(m.methodsText(['beta'])))`);
const points = () => c.ev(`document.querySelectorAll('${V}svg.ql-svg circle[data-i]').length`);
const shot = async (name) => { if (process.env.SHOT_DIR) await c.screenshot(process.env.SHOT_DIR + '/' + name + '.png'); };
const EVIL = 'pH<img src=x onerror="window.__xss=1">';

try {
  await c.setViewport(1280, 1900);
  await c.goto(); await sleep(1300);
  await c.ev(`(async () => {
    const { setSlot, registerFile } = await import('/js/state.js');
    let s = 77; const u = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const ids = Array.from({ length: 20 }, (_, i) => 'M' + (i + 1));
    const f = registerFile('table.qza', 0, ''), g = registerFile('taxonomy.qza', 0, ''), h = registerFile('metadatos.tsv', 0, '');
    const base = Array.from({ length: 60 }, () => [Math.exp(3 * u()), Math.exp(3 * u())]);
    const w = ids.map((_, i) => base.map((b) => b[i < 8 ? 0 : 1] * (0.5 + u())));
    const rows = base.map((_, k) => Object.fromEntries([['Feature ID', 'asv' + k], ...ids.map((id, i) => [id, String(Math.round((5000 * w[i][k]) / w[i].reduce((a, b) => a + b, 0)))])]));
    setSlot('metadata', { sourceFileId: h, sampleIdKey: 'id', headers: ['id', ${JSON.stringify(EVIL)}, 'grupo', 'pila'], rows: ids.map((id, i) => ({ id, [${JSON.stringify(EVIL)}]: (6 + 2 * u()).toFixed(2), grupo: i < 8 ? 'A' : 'B', pila: 'P' + Math.floor(i / 4) })) });
    setSlot('taxaCounts', { sourceFileId: f, taxonKey: 'Feature ID', headers: ['Feature ID', ...ids], rows });
    setSlot('taxonomy', { sourceFileId: g, headers: ['Feature ID', 'Taxon'], rows: base.map((_, k) => ({ 'Feature ID': 'asv' + k, Taxon: 'd__Bacteria; p__P; c__C; o__O; f__F; g__G' + (k % 25) })) });
  })()`);

  await go('#/beta');
  await waitFor(async () => /dbRDA/.test(await c.ev(`[...document.querySelectorAll('${V}.ql-tab')].map((x) => x.textContent).join()`)));
  await click('.ql-tab', /dbRDA/); await sleep(700);
  check('la RDA trae la tabla del test', await waitFor(async () => /R²/.test(await panel())), (await panel()).slice(0, 120));
  check('la RDA avisa de la unidad repetida', await c.ev(`!!document.querySelector('${V}[data-constr-unit-hint]')`));
  await click('.ql-seg-btn', /^dbRDA$/); await sleep(700);
  check('dbRDA: modelo con p entre 0 y 1', await waitFor(async () => await c.ev(`(() => { const tr = document.querySelector('${V}[data-constr-test] tbody tr'); const p = tr && tr.lastElementChild.textContent.replace(',', '.').match(/[0-9.]+/); return !!p && +p[0] >= 0 && +p[0] <= 1; })()`)));
  check('sin control de top-N ni de especies', await c.ev(`!document.querySelector('${V}#rdaTopN') && !document.querySelector('${V}input[data-constr-species]')`));
  check('20 puntos y los ejes dicen dbRDA', await points() === 20 && /dbRDA1 \(/.test(await c.ev(`document.querySelector('${V}svg.ql-svg').textContent`)));
  check('dice que no es evidencia independiente de la PERMANOVA', /PERMANOVA/.test(await panel()));
  const met = await c.ev(`import('/js/lib/methodsText.js').then((m) => JSON.stringify(m.methodsText(['beta'])))`);
  check('Métodos cuenta la dbRDA con su métrica, variables y permutaciones', /dbRDA/.test(met) && /Bray-Curtis/.test(met) && /999 permutaciones/.test(met), met.slice(0, 200));
  const pmin0 = await panel();
  await shot('dbrda');

  await block('pila'); await sleep(900);
  check('con bloque cambia el esquema y desaparece el aviso', (await panel()) !== pmin0 && !(await c.ev(`!!document.querySelector('${V}[data-constr-unit-hint]')`)));
  await tick('grupo'); await sleep(900);
  check('variable constante y variable que cambia: sin p y se explica', await waitFor(async () => /de las dos clases/.test(await panel())), (await panel()).slice(0, 200));
  check('la categórica sale como centroide', /grupo=A/.test(await c.ev(`document.querySelector('${V}svg.ql-svg').textContent`)) && await c.ev(`document.querySelectorAll('${V}svg.ql-svg [data-constr-centroid]').length === 2`));
  check('sin test, Métodos no dice que lo hubo', !/999 permutaciones del modelo/.test(await methods()), (await methods()).slice(-200));
  await block(''); await tick('grupo'); await sleep(900);
  await tick(EVIL); await tick('pila'); await sleep(900);
  await tick('pila'); await sleep(900);
  check('sin variables no queda un test citado en Métodos', !/permutaciones del modelo/.test(await methods()));
  await c.ev(`(async () => { const { state, setSlot } = await import('/js/state.js'); setSlot('metadata', { ...state.metadata, headers: [...state.metadata.headers, 'sitio'], rows: state.metadata.rows.map((r) => ({ ...r, sitio: 'uno' })) }); })()`); await sleep(900);
  await go('#/'); await go('#/beta'); await click('.ql-tab', /dbRDA/); await sleep(700);
  await c.ev(`[...document.querySelectorAll('${V}input[data-constr-var]')].filter((x) => x.checked).forEach((x) => x.click())`); await sleep(500);
  await tick('sitio'); await sleep(900);
  check('una variable constante se llama así', /«sitio» vale lo mismo/.test(await c.ev(`document.querySelector('${V}').textContent`)));
  await tick('sitio'); await tick(EVIL); await sleep(900);

  // matriz subida y sin abundancias: solo dbRDA
  await c.ev(`(async () => { const { state, setSlot, addBetaMetric, registerFile } = await import('/js/state.js'); const ids = Array.from({ length: 20 }, (_, i) => 'M' + (i + 1)); const x = ids.map((_, i) => [i % 4, i * 0.3, i < 8 ? 2 : 0]); const D = ids.map((_, i) => ids.map((_, j) => Math.hypot(...x[i].map((v, k) => v - x[j][k])))); setSlot('taxaCounts', null); setSlot('taxonomy', null); addBetaMetric('weighted_unifrac', registerFile('uni.qza', 0, ''), ids, D); setSlot('betaDiversity', state.betaDiversity); })()`); await sleep(900);
  await go('#/'); await go('#/beta');
  await click('.ql-tab', /dbRDA/); await sleep(900);
  check('sin abundancias solo se ofrece dbRDA', await c.ev(`(() => { const b = [...document.querySelectorAll('${V}.ql-seg-btn')].map((x) => x.textContent); return b.includes('dbRDA') && !b.includes('RDA') && !b.includes('CCA'); })()`));
  check('y se calcula', await waitFor(async () => await points() === 20 && /R²/.test(await panel())));
  check('los nombres de columna no se ejecutan', !(await c.ev(`!!window.__xss || !!document.querySelector('${V}img[src="x"]')`)));
  await c.setViewport(390, 1900); await sleep(500);
  check('en 390 px no hay desborde horizontal', await c.ev(`document.documentElement.scrollWidth <= 392`), await c.ev(`String(document.documentElement.scrollWidth)`));
  await shot('dbrda-390');
  check('sin errores de consola', c.problems.length === 0, c.problems.slice(0, 3).join(' | '));
} catch (e) {
  check('sin excepciones', false, String(e && e.stack || e));
} finally {
  c.kill();
  if (server.started) server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
