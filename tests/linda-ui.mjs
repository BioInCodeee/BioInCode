// tests/linda-ui.mjs — «Calcular desde conteos» en #/diferencial
// (js/modules/diffCompute.js): con los conteos de ejemplo calcula todos los
// contrastes en el worker, enseña el barajado, manda un contraste al volcano y
// a «Comparar varias», alimenta el panel de taxa candidatos y explica los datos que no sirven en vez de calcular.
//
//   node tests/linda-ui.mjs
//   SHOT_DIR=/ruta node tests/linda-ui.mjs   → además guarda capturas

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }

const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'linda-ui' });

const VIEW = '#app-view ';
const status = () => c.ev(`document.querySelector('${VIEW}[data-linda]')?.dataset.linda || null`);
const until = async (want, ms = 30000) => { for (let i = 0; i < ms / 150; i++) { const s = await status(); if (want.includes(s)) return s; await sleep(150); } return status(); };
const text = (sel) => c.ev(`document.querySelector(${JSON.stringify(VIEW + sel)})?.textContent || ''`);
const alerts = () => c.ev(`[...document.querySelectorAll('${VIEW}[data-linda-alert]')].map((x) => x.textContent)`);
const press = (key) => c.ev(`(() => { const b = [...document.querySelectorAll('${VIEW}[data-linda-key]')].find((x) => x.dataset.lindaKey === ${JSON.stringify(key)}); if (!b || b.disabled) return false; b.focus(); b.click(); return true; })()`);
const pick = (key, value) => c.ev(`(() => { const s = [...document.querySelectorAll('${VIEW}[data-linda-key]')].find((x) => x.dataset.lindaKey === ${JSON.stringify(key)}); if (!s) return false; s.focus(); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change')); return true; })()`);
const slot = (expr) => c.ev(`(async () => { const { state } = await import('/js/state.js'); return ${expr}; })()`);
const shot = async (name) => { if (process.env.SHOT_DIR) await c.screenshot(process.env.SHOT_DIR + '/' + name + '.png'); };
/** Sustituye los datos cargados por una tabla y unos metadatos a medida. */
const load = (table, metaRows, slotName = 'taxaCounts') => c.ev(`(async () => {
  const { state, setSlot } = await import('/js/state.js');
  ['taxaCounts', 'taxaBarplot', 'metadata', 'differentialAbundance'].forEach((k) => { state[k] = null; });
  state.diffComparisons = [];
  setSlot('metadata', { sourceFileId: 'm' + Math.random(), headers: ['id', 'grupo'], sampleIdKey: 'id', rows: ${JSON.stringify(metaRows)} });
  setSlot(${JSON.stringify(slotName)}, ${JSON.stringify(table)});
  location.hash = '#/'; await new Promise((r) => setTimeout(r, 400)); location.hash = '#/diferencial'; await new Promise((r) => setTimeout(r, 900));
})()`);
const counts = (groups, nTaxa, name = (i) => 'T' + i) => {
  let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const ids = groups.map((_, i) => 'S' + (i + 1));
  return {
    meta: ids.map((id, i) => ({ id, grupo: groups[i] })),
    table: { sourceFileId: 'c', headers: ['taxon', ...ids], taxonKey: 'taxon', rows: Array.from({ length: nTaxa }, (_, k) => ({ taxon: name(k), ...Object.fromEntries(ids.map((id) => [id, String(5 + Math.floor(200 * rnd()))])) })) },
  };
};

try {
  await c.setViewport(1400, 1500);
  await c.goto(); await sleep(1500);

  await c.ev(`location.hash = '#/diferencial'`); await sleep(900);
  check('sin datos: el estado vacío ofrece calcular desde conteos', await c.ev(`!!document.querySelector('${VIEW}[data-go-compute]')`));
  await c.ev(`document.querySelector('${VIEW}[data-go-compute]').click()`); await sleep(400);
  check('sin conteos: dice qué falta y ofrece el ejemplo', /Faltan los conteos/.test(await text('.ql-empty')));

  // --- ejemplo real ---
  await c.ev(`(async () => { const m = await import('/js/lib/exampleData.js'); await m.loadRealCounts(); })()`);
  await sleep(1200);
  check('con conteos y metadatos se abre lista para calcular', await until(['idle'], 3000) === 'idle');
  const sel = await c.ev(`Object.fromEntries([...document.querySelectorAll('${VIEW}select[data-linda-key]')].map((s) => [s.dataset.lindaKey, s.value]))`);
  check('propone grupo y referencia', sel.group === 'grupo' && sel.ref === 'Control', JSON.stringify(sel));
  await shot('linda-antes');
  check('Calcular', await press('run'));
  check('termina con el barajado hecho', await until(['done', 'error']) === 'done');
  const rows = await c.ev(`[...document.querySelectorAll('${VIEW}.ql-table tbody tr')].map((tr) => [...tr.cells].slice(0, 3).map((x) => x.textContent))`);
  check('una fila por grupo frente a la referencia', rows.length === 13 && rows.every((r) => r[0].endsWith(' vs Control')), rows.length + ' filas');
  const real = Number(await text('[data-linda-real]')), mean = Number(await text('[data-linda-mean]'));
  check('barajado al lado del resultado, muy por debajo', real > 150 && mean < 5, `${real} con los grupos, ${mean} de media al barajar`);
  check('prueba global visible', / de 242 /.test(await text('[data-linda-global]')), await text('[data-linda-global]'));
  const globalN = Number((await text('[data-linda-global]')).match(/\d+/)[0]);
  await shot('linda-resultado');

  const level = await c.ev(`[...document.querySelectorAll('${VIEW}[data-linda-key^="volcano:"]')][0].dataset.lindaKey.slice(8)`);
  await press('volcano:' + level); await sleep(900);
  const da = await slot(`({ rows: state.differentialAbundance.rows.length, origin: state.differentialAbundance.origin, file: state.files.find((f) => f.id === state.differentialAbundance.sourceFileId)?.name })`);
  check('«Ver en el volcano» llena el hueco con todos los taxones', da.rows === 242 && da.origin.level === level && da.file === `LinDA_${level}_vs_Control.csv`, JSON.stringify(da.file));
  const circles = await c.ev(`document.querySelectorAll('${VIEW}.ql-chartwrap svg circle').length`);
  check('el volcano se dibuja y dice de dónde sale', circles >= 242 && /LinDA/.test(await text('[data-linda-origin]')), circles + ' puntos');
  check('las tablas de linaje salen con nombre corto', !(await c.ev(`[...document.querySelectorAll('${VIEW}.ql-chartwrap svg text')].some((x) => x.textContent.includes(';'))`)));
  await shot('linda-volcano');
  check('el texto de métodos describe el cálculo, no una tabla ajena', await c.ev(`(async () => { const { methodsText } = await import('/js/lib/methodsText.js'); const p = methodsText(['diferencial']).paragraphs.join(' '); return /LinDA/.test(p) && /al menos el 10 %/.test(p) && !/precalculada/.test(p) && !/[{}]/.test(p); })()`));

  await c.ev(`[...document.querySelectorAll('${VIEW}.ql-tab')].find((b) => /Calcular desde conteos/.test(b.textContent)).click()`); await sleep(500);
  check('al volver, el resultado sigue ahí', await status() === 'done');
  const levels = await c.ev(`[...document.querySelectorAll('${VIEW}[data-linda-key^="add:"]')].slice(0, 2).map((b) => b.dataset.lindaKey)`);
  for (const k of levels) { await press(k); await sleep(500); }
  check('se añaden a «Comparar varias» una sola vez', (await slot('state.diffComparisons.length')) === 2 && !(await press(levels[0])));

  // --- la sesión guardada conserva cómo se calculó ---
  check('la sesión exportada e importada conserva el origen', await c.ev(`(async () => {
    const s = await import('/js/lib/session.js'); const { state } = await import('/js/state.js');
    const raw = JSON.parse(JSON.stringify(s.exportSession()));
    const r = s.importSession(raw);
    return r.ok && state.differentialAbundance.origin.method === 'linda' && state.differentialAbundance.origin.level === ${JSON.stringify(level)};
  })()`));

  // --- un cálculo viejo no pisa a uno nuevo ---
  await sleep(800);
  await c.ev(`[...document.querySelectorAll('${VIEW}.ql-tab')].find((b) => /Calcular desde conteos/.test(b.textContent)).click()`); await sleep(500);
  await press('run'); await pick('ref', 'Grupo D');
  await sleep(4000);
  check('cambiar la referencia a mitad del cálculo lo cancela', await status() === 'idle');
  check('el foco se queda en el control cambiado', await c.ev(`document.activeElement?.dataset?.lindaKey`) === 'ref');
  await press('run'); await until(['done', 'error']);
  check('el nuevo usa la referencia elegida', (await text('.ql-table tbody tr td')).endsWith(' vs Grupo D'));

  // --- una covariable que pasa a ser la unidad biológica sale del modelo ---
  await press('cov:replicate'); await pick('unit', 'replicate'); await pick('unit', ''); await sleep(300);
  check('una covariable elegida como unidad deja de ajustarse', await c.ev(`[...document.querySelectorAll('${VIEW}[data-linda-key]')].find((x) => x.dataset.lindaKey === 'cov:replicate')?.checked`) === false);

  // --- panel de taxa candidatos: LinDA con conteos, con el motivo si son % ---
  await c.ev(`(async () => {
    const { state, setSlot } = await import('/js/state.js');
    const { headers, rows, taxonKey } = state.taxaCounts;
    const level = { headers: ['index', ...rows.map((r) => r[taxonKey])], rows: headers.filter((h) => h !== taxonKey).map((s) => ({ index: s, ...Object.fromEntries(rows.map((r) => [r[taxonKey], r[s]])) })) };
    setSlot('taxaBarplot', { sourceFileId: 'b', levels: { 6: level } });
    location.hash = '#/barplots';
  })()`); await sleep(1800);
  const seg = (re) => c.ev(`(() => { const b = [...document.querySelectorAll('${VIEW}.ql-tab, ${VIEW}.ql-seg-btn')].find((x) => ${re}.test(x.textContent)); if (!b || b.disabled) return false; b.click(); return true; })()`);
  await seg('/Taxa candidatos/'); await sleep(1500);
  check('con conteos, LinDA se puede elegir en taxa candidatos', await seg('/^LinDA$/')); await sleep(1500);
  const col = await c.ev(`(() => { const s = [...document.querySelectorAll('${VIEW}select')].find((x) => [...x.options].some((o) => o.value === 'grupo')); const was = s.value; s.value = 'grupo'; s.dispatchEvent(new Event('change')); return was; })()`);
  console.log('    (columna de grupo por defecto del panel: ' + col + ')'); await sleep(1200);
  const n = await c.ev(`document.querySelector('${VIEW}.ql-chartwrap').parentElement.textContent.match(/(\\d+) de (\\d+) taxones/)?.slice(1).map(Number)`);
  check('da los mismos taxones que la prueba global del módulo', n && n[0] === globalN && n[1] === 242, JSON.stringify(n) + ' y ' + globalN);
  check('con aviso Nivel B, no C', await c.ev(`!!document.querySelector('${VIEW}[data-method-level="B"]') && !document.querySelector('${VIEW}[data-method-level="C"]')`));
  await seg('/Consenso/'); await sleep(3500);
  check('el consenso cuenta los tres métodos', await c.ev(`[...document.querySelectorAll('${VIEW}.ql-table th')].map((x) => x.textContent.trim()).filter((x) => /Kruskal|LinDA|Random/.test(x)).length`) === 3);

  // --- datos que no sirven ---
  const small = counts(['a', 'a', 'b', 'b', 'b', 'b'], 60);
  await load(small.table, small.meta); await until(['idle'], 5000); await press('run'); await until(['done', 'error']);
  check('avisa de los grupos con menos de 3 muestras', (await alerts()).some((x) => /menos de 3 muestras: a \(2\)/.test(x)), (await alerts()).join(' | ').slice(0, 160));
  const pct = counts(['a', 'a', 'a', 'b', 'b', 'b'], 8);
  await load({ sourceFileId: 'p', levels: { 6: { headers: ['id', ...pct.table.rows.map((r) => r.taxon)], rows: pct.meta.map((m) => ({ id: m.id, ...Object.fromEntries(pct.table.rows.map((r) => [r.taxon, String(Number(r[m.id]) / 7)])) })) } } }, pct.meta, 'taxaBarplot');
  await c.ev(`[...document.querySelectorAll('${VIEW}.ql-tab')].find((b) => /Calcular desde conteos/.test(b.textContent)).click()`); await sleep(400);
  await press('run'); await sleep(300);
  check('una tabla de porcentajes se rechaza con el motivo', await status() === 'error' && /no contiene conteos enteros/.test((await alerts())[0]));

  await c.ev(`location.hash = '#/barplots'`); await sleep(1500);
  await seg('/Taxa candidatos/'); await sleep(1200);
  check('con porcentajes, LinDA sale desactivado y dice por qué', !(await seg('/^LinDA$/')) && /conteos enteros/.test(await text('[data-bm-needs-counts]')));

  // --- nombres hostiles ---
  const evil = '<img src=x onerror="window.__xss=1">';
  const h = counts(['a', 'a', 'a', evil, evil, evil], 60, (i) => (i ? 'T' + i : evil));
  await load(h.table, h.meta); await until(['idle'], 5000); await press('run'); await until(['done', 'error']);
  // la referencia propuesta es el nombre hostil, que va primero al ordenar
  check('el grupo hostil se calcula', await press('volcano:a')); await sleep(700);
  check('nombres con HTML se muestran como texto', (await text('[data-linda-origin] h2')).includes('<img') && !(await c.ev(`!!window.__xss || !!document.querySelector('${VIEW}img[src="x"]')`)));

  check('sin errores de consola', c.problems.length === 0, c.problems.slice(0, 3).join(' | '));
} catch (e) {
  console.error('EXCEPCIÓN:', e.message);
  failed = true;
} finally {
  c.kill();
  if (server.started) server.stop();
}

console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
