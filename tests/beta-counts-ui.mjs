// tests/beta-counts-ui.mjs — Diversidad beta con solo la tabla de conteos, la taxonomía y los
// metadatos: calcula, dice con qué opciones, deja fuera los blancos, y lo que
// el usuario sube manda. Con una matriz subida, la PCoA sale de ella.
//
//   QL_TEST_PORT=8979 node tests/beta-counts-ui.mjs
//   SHOT_DIR=/ruta node tests/beta-counts-ui.mjs   → además guarda capturas

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }
const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'betacounts' });
const V = '#app-view ';
const P = V + '[data-beta-source] ';
const waitFor = async (fn, ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(150); } return false; };
const go = async (hash) => { await c.ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(900); };
const set = (key, v) => c.ev(`(() => { const x = document.querySelector('${P}[data-beta="${key}"]'); x.value = ${JSON.stringify(v)}; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const panel = () => c.ev(`document.querySelector('${P}')?.textContent || ''`);
const tabs = () => c.ev(`[...document.querySelectorAll('${V}.ql-tab')].map((x) => x.textContent).join('|')`);
const tab = (re) => c.ev(`[...document.querySelectorAll('${V}.ql-tab')].find((x) => ${re}.test(x.textContent)).click()`);
const methods = () => c.ev(`import('/js/lib/methodsText.js').then((m) => JSON.stringify(m.methodsText(['beta'])))`);
const shot = async (name) => { if (process.env.SHOT_DIR) await c.screenshot(process.env.SHOT_DIR + '/' + name + '.png'); };
const EVIL = 'M<img src=x onerror="window.__xss=1">';

try {
  await c.setViewport(1280, 1700);
  await c.goto(); await sleep(1300);
  // 20 muestras y 3 blancos: 2 grupos con comunidades distintas; una muestra con pocas lecturas
  await c.ev(`(async () => {
    const { setSlot, registerFile } = await import('/js/state.js');
    let s = 77; const u = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const ids = Array.from({ length: 23 }, (_, i) => (i < 20 ? (i === 4 ? ${JSON.stringify(EVIL)} : 'M' + (i + 1)) : 'Blanco' + (i - 19)));
    const f = registerFile('table.qza', 0, ''), g = registerFile('taxonomy.qza', 0, ''), h = registerFile('metadatos.tsv', 0, '');
    const depth = ids.map((_, i) => (i === 7 ? 900 : i >= 20 ? 60 : 4000 + Math.floor(u() * 6000)));
    const base = Array.from({ length: 80 }, (_, k) => [Math.exp(3 * u()), Math.exp(3 * u())]);
    const w = ids.map((_, i) => base.map((b) => b[i < 10 ? 0 : 1] * (0.5 + u())));
    const rows = base.map((_, k) => Object.fromEntries([['Feature ID', 'asv' + k], ...ids.map((id, i) => [id, String(Math.round((depth[i] * w[i][k]) / w[i].reduce((a, b) => a + b, 0)))])]));
    setSlot('metadata', { sourceFileId: h, sampleIdKey: 'id', headers: ['id', 'grupo'], rows: ids.map((id, i) => ({ id, grupo: i >= 20 ? 'blanco' : i < 10 ? 'A' : 'B' })) });
    setSlot('taxaCounts', { sourceFileId: f, taxonKey: 'Feature ID', headers: ['Feature ID', ...ids], rows });
    setSlot('taxonomy', { sourceFileId: g, headers: ['Feature ID', 'Taxon'], rows: base.map((_, k) => ({ 'Feature ID': 'asv' + k, Taxon: 'd__Bacteria; p__P; c__C; o__O; f__F; g__G' + (k % 25) })) });
  })()`);

  await go('#/beta');
  check('con la tabla de conteos hay mapa de calor y PCoA', await waitFor(async () => /PCoA/.test(await tabs()) && !!(await c.ev(`!!document.querySelector('${V}svg.ql-svg')`))), await tabs());
  const p1 = await panel();
  check('dice la profundidad, la semilla y cuántas muestras entran', /se sortearon 9\d\d lecturas|se sortearon 8\d\d lecturas/.test(p1) && /semilla fija \(42\)/.test(p1) && /Entran 20 de 20 muestras/.test(p1), p1.replace(/\s+/g, ' ').slice(0, 260));
  check('los blancos quedan fuera y se nombran', /Fuera por parecer blancos: Blanco1, Blanco2, Blanco3/.test(p1));
  check('la tabla de profundidades está disponible', await c.ev(`document.querySelectorAll('${P}[data-beta-depths] tbody tr').length === 5`));
  check('la PERMANOVA usa las distancias calculadas', await waitFor(async () => /Diferencia significativa/.test(await c.ev(`document.querySelector('${V}[data-perm-body]')?.textContent || ''`))));
  await shot('beta-conteos');
  // la matriz de la página es la de la biblioteca
  const eq = await c.ev(`(async () => { const { state } = await import('/js/state.js'); const s = await import('/js/lib/betaSource.js'); const b = await import('/js/lib/betaDistances.js'); const i = s.betaInput(); const r = b.distancesFromCounts({ Y: i.table.Y, samples: i.table.samples, excluded: i.excluded }, { metric: 'Bray-Curtis', norm: 'rarefy' }); const got = s.cachedBeta(i.key).dist; return JSON.stringify(got.matrix) === JSON.stringify(r.matrix) && got.sampleIds.length === 20 && state.betaDiversity === null && state.ordination === null; })()`);
  check('las distancias son las de la biblioteca y no se guardan en el estado', eq);
  check('Métodos cuenta la rarefacción', /Bray-Curtis/.test(await methods()) && /rarefaccionar cada muestra a \d+ lecturas \(semilla 42; 20 de 20 muestras\)/.test(await methods()), (await methods()).slice(0, 80));

  const stale = await c.ev(`(async () => { const { betaOpt, betaInput } = await import('/js/lib/betaSource.js'); const m = await import('/js/lib/methodsText.js'); betaOpt.norm = 'prop'; const s = JSON.stringify(m.methodsText(['beta'])); betaOpt.norm = 'rarefy'; betaOpt.depth = 1e9; const i = betaInput(); betaOpt.depth = null; return [/rarefaccionar/.test(s), i.depth === Math.max(...i.totals.filter((_, j) => !i.excluded[j]))]; })()`);
  check('Métodos no cita un cálculo hecho con otras opciones', stale[0] === false);
  check('la profundidad máxima sale de las muestras que entran', stale[1] === true);

  await set('depth', '3000'); await sleep(700);
  check('a 3.000 lecturas sale la muestra pobre y se nombra', /Fuera por tener menos de 3000 lecturas: M8\./.test(await panel()) && /Entran 19 de 20/.test(await panel()));
  await set('depth', '999999'); await sleep(700);
  check('profundidad imposible: se explica y no se rompe', /al menos 3 muestras/.test(await panel()), (await panel()).slice(-140));
  await set('depth', String(await c.ev(`import('/js/lib/betaSource.js').then((s) => s.betaInput().defaultDepth)`))); await sleep(500);

  await set('norm', 'prop'); await sleep(600);
  check('proporciones con Bray-Curtis: nota normal', /entre su total de lecturas/.test(await panel()));
  await set('metric', 'Jaccard'); await sleep(600);
  check('proporciones con Jaccard: aviso', await c.ev(`/Usa rarefacción/.test(document.querySelector('${P}[data-beta-alert]')?.textContent || '')`));
  check('Métodos no habla de abundancias relativas en Jaccard', /presencia y ausencia/.test(await methods()) && !/abundancias relativas/.test(await methods()));
  await set('metric', 'Aitchison'); await sleep(600);
  check('Aitchison: sin rarefacción y con el pseudoconteo a la vista', /pseudoconteo 0\.5/.test(await panel()) && !(await c.ev(`!!document.querySelector('${P}[data-beta="depth"]')`)));
  await set('metric', 'Bray-Curtis'); await set('norm', 'rarefy'); await sleep(400);
  await set('rank', '6'); await sleep(700);
  check('por género', await c.ev(`import('/js/lib/betaSource.js').then((s) => s.betaInput().table.Y.length === 25)`) && /sumada por género/.test(await methods()));
  await set('rank', 'counts'); await sleep(400);
  await c.ev(`document.querySelector('${P}[data-beta="blanks"]').click()`); await sleep(600);
  check('al incluir los blancos, la profundidad baja y se avisa de las lecturas perdidas', /más del 90 %/.test(await panel()) && /de 23 muestras/.test(await panel()));
  await c.ev(`document.querySelector('${P}[data-beta="blanks"]').click()`); await sleep(600);

  await tab(/PCoA/); await sleep(800);
  check('la PCoA dibuja las 20 muestras', await waitFor(() => c.ev(`document.querySelectorAll('${V}svg.ql-svg circle').length >= 20`)));
  await shot('beta-conteos-pcoa');
  await c.ev(`window.__blobs = []; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__blobs.push(b); return o(b); };`);
  await c.ev(`document.querySelector('${P}[data-beta="download"]').click()`); await sleep(400);
  const tsv = await c.ev(`window.__blobs.at(-1).text()`);
  check('la matriz se descarga cuadrada', tsv.trim().split('\n').length === 21 && tsv.trim().split('\n')[1].split('\t').length === 21);

  // lo subido manda, y se puede volver a lo calculado
  await c.ev(`(async () => { const { state, addBetaMetric } = await import('/js/state.js'); const ids = Array.from({ length: 12 }, (_, i) => 'M' + (i + 9)); const x = ids.map((_, i) => [i % 4, i * 0.3]); const D = (k) => ids.map((_, i) => ids.map((_, j) => k * Math.hypot(x[i][0] - x[j][0], x[i][1] - x[j][1]))); state.betaDiversity = null; const f = (await import('/js/state.js')).registerFile('uni.qza', 0, ''); addBetaMetric('weighted_unifrac', f, ids, D(0.1)); addBetaMetric('unweighted_unifrac', f, ids, D(0.2)); const s = await import('/js/state.js'); s.setSlot('betaDiversity', state.betaDiversity); })()`); await sleep(900);
  await go('#/'); await go('#/beta');
  check('con una matriz subida se usa esa', await c.ev(`document.querySelector('${P}[data-beta="source"]')?.value === 'uploaded' && /weighted_unifrac/.test(document.querySelector('${V}').textContent)`));
  check('Métodos vuelve a citar la matriz subida', /weighted_unifrac/.test(await methods()) && !/rarefaccionar/.test(await methods()));
  await tab(/PCoA/); await sleep(800);
  check('la PCoA sale de la matriz subida y lo dice', await waitFor(() => c.ev(`/con la matriz «weighted_unifrac» que subiste/.test(document.querySelector('${V}').textContent) && document.querySelectorAll('${V}svg.ql-svg circle').length >= 12`)));
  await c.ev(`(() => { const x = document.querySelector('${V}[data-beta="pcoaMetric"]'); x.value = 'unweighted_unifrac'; x.dispatchEvent(new Event('change')); })()`); await sleep(700);
  check('se puede elegir la otra matriz', await c.ev(`/con la matriz «unweighted_unifrac»/.test(document.querySelector('${V}').textContent)`));
  await set('source', 'counts'); await sleep(800);
  check('se puede pasar a las calculadas', /se sortearon/.test(await panel()));

  check('los nombres de muestra no se ejecutan', !(await c.ev(`!!window.__xss || !!document.querySelector('${V}img[src="x"]')`)));
  await c.setViewport(390, 1700); await sleep(500);
  check('en 390 px no hay desborde horizontal', await c.ev(`document.documentElement.scrollWidth <= 392`), await c.ev(`String(document.documentElement.scrollWidth)`));
  await shot('beta-conteos-390');
  check('sin errores de consola', c.problems.length === 0, c.problems.slice(0, 3).join(' | '));
} catch (e) {
  check('sin excepciones', false, String(e && e.stack || e));
} finally {
  c.kill();
  if (server.started) server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
