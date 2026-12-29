// Barplots, árbol de calor, correlograma, temporal, inferencia y LinDA con SOLO
// tabla de conteos + taxonomía + metadatos (sin taxa-bar-plots.qzv): dibujan y dicen
// que está calculado; un barplot subido manda, y al quitarlo vuelve lo calculado.
//
//   QL_TEST_PORT=<puerto> node tests/community-modules.mjs

import { ensureServer } from './lib/server.mjs';
import { connect } from './lib/cdp.mjs';
import { findChrome, skip } from './lib/env.mjs';
import { sleep } from './lib/app.mjs';

if (!findChrome()) skip('no se encontró Chrome/Chromium');
const server = await ensureServer();
if (!server) skip('no se pudo servir la app (¿python3?)');

const c = await connect({ url: server.url + '/index.html', label: 'community-modules' });
let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
const SHOTS = process.env.SHOTS_DIR || '';

// datos sintéticos deterministas: 120 ASV, 10 muestras (2 grupos × 5), 6 rangos + especie
const LOAD = `(async () => {
  const { setSlot } = await import('/js/state.js');
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const samples = Array.from({ length: 10 }, (_, i) => 'S' + (i + 1));
  const rows = []; const trows = [];
  for (let i = 0; i < 120; i++) {
    const r = { 'Feature ID': 'asv' + String(i).padStart(3, '0') };
    samples.forEach((s, j) => {
      const base = 5 + ((i * 7) % 50);
      const eff = (i < 20 && j >= 5) ? 4 : 1;
      r[s] = String(Math.round(base * eff * (0.6 + rnd())));
    });
    rows.push(r);
    const tax = ['d__Bacteria', 'p__Phylum' + (i % 4), 'c__Class' + (i % 8), 'o__Order' + (i % 12), 'f__Family' + (i % 20), 'g__Genus' + (i % 40), 's__Sp' + i];
    trows.push({ 'Feature ID': 'asv' + String(i).padStart(3, '0'), Taxon: tax.slice(0, i % 9 === 0 ? 5 : 7).join(';'), Confidence: '0.95' });
  }
  rows.push({ 'Feature ID': 'asvHUERFANO', ...Object.fromEntries(samples.map((s) => [s, '3'])) });
  setSlot('metadata', { sourceFileId: 'm', headers: ['sample-id', 'grupo', 'dia'], sampleIdKey: 'sample-id',
    rows: samples.map((s, j) => ({ 'sample-id': s, grupo: j < 5 ? 'Control' : 'Tratado', dia: String((j % 5) + 1) })) });
  setSlot('taxonomy', { sourceFileId: 't', headers: ['Feature ID', 'Taxon', 'Confidence'], rows: trows });
  setSlot('taxaCounts', { sourceFileId: 'c', headers: ['Feature ID', ...samples], taxonKey: 'Feature ID', rows });
})()`;

const go = async (route) => { await c.ev(`location.hash = '#/'`); await sleep(250); await c.ev(`location.hash = '#/${route}'`); await sleep(1500); };
const note = () => c.ev(`(() => { const n = document.querySelector('[data-community-note]'); return n ? n.textContent : null; })()`);
const drawn = (sel) => c.ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const empty = () => c.ev(`!!document.querySelector('.ql-empty')`);

try {
  await c.goto();
  await sleep(1500);
  await c.setViewport(1280, 1000);
  await c.ev(LOAD);
  await sleep(500);

  console.log('--- Barplots ---');
  await go('barplots');
  let n = await note();
  check('sin estado vacío', !(await empty()));
  check('dibuja barras', (await drawn('svg.ql-svg rect')) > 10, String(await drawn('svg.ql-svg rect')));
  check('nota «Calculado…» con 120 ASV y 1 fuera de la taxonomía', !!n && /Calculado con tu tabla de conteos y tu taxonomía/.test(n) && /121 ASV/.test(n) && /taxonomía: 1\./.test(n), n);
  check('el selector de nivel ofrece los 7 niveles y arranca en el 6', await c.ev(`(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].map((o) => o.value).join() === '1,2,3,4,5,6,7'); return !!s && s.value === '6'; })()`));
  if (SHOTS) await c.screenshot(SHOTS + '/barplots-calculado.png');

  console.log('--- Árbol de calor ---');
  await go('arbolcalor');
  n = await note();
  const tree = await c.ev(`({ svg: document.querySelectorAll('svg').length, circle: document.querySelectorAll('svg circle').length, line: document.querySelectorAll('svg line').length })`);
  check('dibuja el árbol (nodos y ramas)', tree.circle > 10 && tree.line > 10 && !(await empty()), JSON.stringify(tree));
  check('nota «Calculado…»', !!n && /Calculado con tu tabla/.test(n), n);
  if (SHOTS) await c.screenshot(SHOTS + '/arbolcalor-calculado.png');

  console.log('--- Temporal ---');
  await go('temporal');
  await c.ev(`(() => { const b = [...document.querySelectorAll('.ql-seg-btn')].find((x) => /Abundancia de un taxón/.test(x.textContent)); if (b) b.click(); })()`);
  await sleep(800);
  n = await note();
  check('dibuja puntos con un taxón como Y', (await drawn('svg.ql-svg circle')) > 0 && !(await empty()));
  check('nota «Calculado…»', !!n && /Calculado con tu tabla/.test(n), n);

  console.log('--- Correlograma ---');
  await go('correlograma');
  n = await note();
  check('hay taxones en la matriz', await c.ev(`document.querySelectorAll('svg.ql-svg').length > 0 && !document.querySelector('.ql-empty')`));
  check('nota «Calculado…»', !!n && /Calculado con tu tabla/.test(n), n);

  console.log('--- Inferencia ---');
  await go('inferencia');
  n = await note();
  check('sin estado vacío y con figura', !(await empty()) && (await drawn('svg')) > 0);
  check('nota «Calculado…»', !!n && /Calculado con tu tabla/.test(n), n);

  console.log('--- LinDA (abundancia diferencial) ---');
  await go('diferencial');
  check('el selector de tabla trae los ASV y los 7 niveles', await c.ev(`(() => { const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'level:6')); return !!s && [...s.options].some((o) => o.value === 'counts') && [...s.options].filter((o) => /^level:/.test(o.value)).length === 7; })()`));
  await go('barplots');
  await c.ev(`(() => { const b = [...document.querySelectorAll('.ql-tab')].find((x) => /candidatos/i.test(x.textContent)); if (b) b.click(); })()`);
  await sleep(1200);
  check('taxa candidatos dibuja con los niveles calculados', !(await empty()) && (await note()) !== null && (await drawn('svg')) > 0);

  console.log('--- Lo subido manda; al quitarlo vuelve lo calculado ---');
  await c.ev(`(async () => { const { addTaxaBarplotLevel } = await import('/js/state.js');
    addTaxaBarplotLevel('up', 6, ['index', 'Alfa', 'Beta', 'Otros'], ['S1','S2','S3','S4'].map((s, i) => ({ index: s, Alfa: String(10 + i), Beta: String(20 - i), Otros: '5' }))); })()`);
  await go('barplots');
  check('con barplot subido no hay nota y salen sus taxones', (await note()) === null && await c.ev(`/Alfa/.test(document.body.textContent)`));
  const meth = await c.ev(`(async () => { const m = await import('/js/lib/methodsText.js'); return m.methodsText(['barplots']).paragraphs.join(' '); })()`);
  check('métodos: con barplot subido no dice que se sumó en BioInCode', !/qiime taxa collapse/.test(meth));
  await c.ev(`(async () => { const { setSlot } = await import('/js/state.js'); setSlot('taxaBarplot', null); })()`);
  await go('barplots');
  check('al quitarlo, vuelve el calculado', (await note()) !== null && !(await c.ev(`/Alfa/.test(document.body.textContent)`)));
  const meth2 = await c.ev(`(async () => { const m = await import('/js/lib/methodsText.js'); return m.methodsText(['barplots']).paragraphs.join(' '); })()`);
  check('métodos: dice que se sumó por rango en BioInCode con el criterio de qiime taxa collapse', /sumando los ASV/.test(meth2) && /qiime taxa collapse/.test(meth2) && !/[{}]/.test(meth2), meth2.slice(0, 260));

  check('sin errores de consola', c.problems.length === 0, c.problems.join('; '));
} catch (e) {
  console.error('EXCEPCIÓN:', e.message);
  failed = true;
} finally {
  c.kill();
  if (server.started) server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
