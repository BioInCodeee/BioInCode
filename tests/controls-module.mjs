// tests/controls-module.mjs — «Controles y limpieza» (#/controles, js/modules/controls.js):
// el ejemplo sintético marca los contaminantes plantados, el tratamiento llamado
// «control» no se preselecciona como blanco, la lista para QIIME2 lleva los ids
// exactos, la tabla limpia se usa en la app y se vuelve atrás, y los nombres
// hostiles se muestran como texto.
//
//   QL_TEST_PORT=8981 node tests/controls-module.mjs
//   SHOT_DIR=/ruta node tests/controls-module.mjs   → además guarda capturas

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se salta)'); process.exit(2); }

const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'controls' });
const VIEW = '#app-view ';
const q = (expr) => c.ev(`(async () => { const { state, setSlot } = await import('/js/state.js'); return ${expr}; })()`);
const shot = async (name) => { if (process.env.SHOT_DIR) await c.screenshot(process.env.SHOT_DIR + '/' + name + '.png'); };
const go = async (hash) => { await c.ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(900); };

try {
  await c.setViewport(1280, 1600);
  await c.goto(); await sleep(1500);

  await go('#/controles');
  check('sin datos: estado vacío con el ejemplo sintético rotulado', await c.ev(`/sintético/i.test(document.querySelector('${VIEW}.ql-empty')?.textContent || '')`));
  await c.ev(`[...document.querySelectorAll('${VIEW}.ql-empty button')].find((b) => /sintético/i.test(b.textContent)).click()`); await sleep(1500);

  check('preselecciona 6 blancos', /Blancos elegidos: 6 de 30/.test(await c.ev(`document.querySelector('${VIEW}[data-controls-count]')?.textContent || ''`)));
  const planted = await c.ev(`(async () => { const m = await import('/js/lib/controlsExample.js'); return m.controlsExample().planted; })()`);
  const checkedIds = await c.ev(`[...document.querySelectorAll('${VIEW}[data-controls-list] input[data-i]:checked')].map((x) => x.getAttribute('aria-label'))`);
  const hit = planted.filter((id) => checkedIds.includes(id)).length;
  check('marca los contaminantes plantados (6 blancos)', hit >= 11, hit + ' de ' + planted.length);
  check('cloroplastos y mitocondrias van activados; eucariotas y sin asignar, no', await c.ev(`(() => { const g = Object.fromEntries([...document.querySelectorAll('${VIEW}[data-g]')].map((x) => [x.dataset.g, x.checked])); return g.chloroplast && g.mitochondria && !g.eukaryote && !g.unassigned; })()`));
  const alerts = await c.ev(`[...document.querySelectorAll('${VIEW}[data-controls-alert], ${VIEW}[data-controls-note]')].map((x) => x.textContent)`);
  const yellow = await c.ev(`[...document.querySelectorAll('${VIEW}[data-controls-alert]')].map((x) => x.textContent)`);
  check('límite, barajado y umbral van en una nota normal, no amarilla', yellow.every((a) => !/n taxón que esté en todos los blancos solo|por azar|tasa de falsos/.test(a)) && !!(await c.ev(`!!document.querySelector('${VIEW}[data-controls-note]')`)));
  check('el aviso de taxón abundante no nombra cloroplastos ni mitocondrias', yellow.every((a) => !/ASV11[78]/.test(a)), yellow.join(' | ').slice(0, 160));
  check('cabecera y paneles en orden: 1. Blancos y método, 2. Taxones, 3. Resultado', await c.ev(`(() => { const h = [...document.querySelectorAll('${VIEW}h2')].map((x) => x.textContent); const i = (r) => h.findIndex((x) => r.test(x)); return !!document.querySelector('${VIEW}h1.ql-page-title') && i(/^1\\. Blancos y método/) === 0 && i(/^2\\. Taxones/) > 0 && i(/^3\\. Resultado/) > i(/^2\\. Taxones/); })()`));
  check('avisa del límite de detección calculado', alerts.some((a) => /Blancos: 6\. Muestras: 24\. Un taxón que esté en todos los blancos solo se marca si aparece en 17 muestras o menos/.test(a)), alerts[0]);
  check('avisa del barajado junto a los marcados de verdad', alerts.some((a) => /se marcarían [\d.,]+ taxones por azar/.test(a)));
  check('avisa de que el umbral no es una tasa de falsos positivos', alerts.some((a) => /tasa de falsos positivos/.test(a)));
  await shot('controles-1280');

  // «control» como tratamiento no se preselecciona
  const guess = await c.ev(`(async () => { const m = await import('/js/modules/controls.js'); const meta = { sampleIdKey: 'id', headers: ['id', 'tratamiento'], rows: [{ id: 'S1', tratamiento: 'control' }, { id: 'S2', tratamiento: 'control' }, { id: 'S3', tratamiento: 'tratado' }, { id: 'S4', tratamiento: 'tratado' }] }; const g = m.guessControls(meta, ['S1', 'S2', 'S3', 'S4']); return { col: g.col, vals: [...g.values], names: [...g.names] }; })()`);
  check('el tratamiento «control» no se toma por blanco', guess.col === null && guess.vals.length === 0 && guess.names.length === 0, JSON.stringify(guess));
  const clinic = await c.ev(`(async () => { const m = await import('/js/modules/controls.js'); const meta = { sampleIdKey: 'id', headers: ['id', 'cultivo'], rows: ['negativo', 'positivo', 'negativo'].map((v, i) => ({ id: 'S' + i, cultivo: v })) }; return m.guessControls(meta, ['S0', 'S1', 'S2']).values.size; })()`);
  check('«negativo» frente a «positivo» no se toma por blanco', clinic === 0);
  const words = await c.ev(`(async () => { const m = await import('/js/lib/blanks.js'); const n = (vals) => { const meta = { sampleIdKey: 'id', headers: ['id', 'x'], rows: vals.map((v, i) => ({ id: 'S' + i, x: v })) }; return m.blankMask(meta, vals.map((_, i) => 'S' + i)).filter(Boolean).length; }; return [n(['PCR neg', 'PCR pos', 'PCR neg']), n(['Gram negativo', 'Gram positivo', 'Gram negativo']), n(['control negativo', 'control positivo', 'suelo']), m.blankMask(null, ['paciente_neg', 'paciente2_pos', 'paciente3_neg']).filter(Boolean).length, m.blankMask(null, ['neg_1', 'suelo_1', 'suelo_2']).filter(Boolean).length]; })()`);
  check('resultados «neg» y «pos» no son blancos; un control negativo entre muestras, sí', words.join() === '0,0,1,0,1', words.join());
  const names = await c.ev(`(async () => { const m = await import('/js/modules/controls.js'); return ['Blanco1', 'blank_2', 'NTC-3', 'PCR_control_1', 'Neg1', 'no template 2', 'Control', 'Control_3', 'negro1', 'Blankenship'].map((s) => m.BLANK_RE.test(s)); })()`);
  check('nombres de blanco reconocidos y «Control» rechazado', names.join() === 'true,true,true,true,true,true,false,false,false,false', names.join());

  // lista para QIIME2: ids exactos
  await c.ev(`window.__blobs = []; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__blobs.push(b); return o(b); };`);
  await c.ev(`document.querySelector('${VIEW}[data-act="qiime"]').click()`); await sleep(400);
  const qtext = await c.ev(`window.__blobs[window.__blobs.length - 1].text()`);
  const lines = qtext.trim().split('\n');
  const sel = await c.ev(`[...document.querySelectorAll('${VIEW}input[data-i]:checked')].length`);
  check('lista QIIME2: cabecera feature-id y los ids marcados', lines[0] === 'feature-id' && lines.length - 1 >= sel && planted.every((id) => !checkedIds.includes(id) || lines.includes(id)), lines.length - 1 + ' ids, ' + sel + ' marcados');
  check('muestra el comando de QIIME2', /--p-exclude-ids/.test(await c.ev(`document.querySelector('${VIEW}[data-controls-qiime]')?.textContent || ''`)) && /--m-metadata-file/.test(await c.ev(`document.querySelector('${VIEW}[data-controls-qiime]').textContent`)));

  // lo elegido sigue en pantalla después de usar la tabla limpia y al volver al módulo
  const setTh = (v) => c.ev(`(() => { const x = document.querySelector('${VIEW}[data-k="th"]'); x.value = '${v}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const choice = () => c.ev(`({ th: document.querySelector('${VIEW}[data-k="th"]').value, sel: [...document.querySelectorAll('${VIEW}input[data-i]:checked')].map((x) => x.getAttribute('aria-label')).sort().join() })`);
  await setTh('0.33'); await sleep(700);
  await c.ev(`document.querySelector('${VIEW}input[data-i]:checked').click()`); await sleep(400);
  const chosen = await choice();
  await c.ev(`document.querySelector('${VIEW}[data-act="use"]').click()`); await sleep(900);
  const kept1 = await choice();
  await go('#/venn'); await go('#/controles');
  const kept2 = await choice();
  check('usar la tabla limpia no vuelve a marcar lo desmarcado ni cambia el umbral', chosen.th === '0.33' && JSON.stringify(kept1) === JSON.stringify(chosen), kept1.th);
  check('al volver al módulo siguen el umbral y la selección', JSON.stringify(kept2) === JSON.stringify(chosen), kept2.th);
  await c.ev(`document.querySelector('${VIEW}[data-act="revert"]').click()`); await sleep(700);
  // el umbral cae dentro de una barra: la leyenda cuenta los marcados de verdad
  await setTh('0.02'); await sleep(700);
  const leg = await c.ev(`(async () => { const { state } = await import('/js/state.js'); const d = await import('/js/lib/decontam.js'); const tc = state.taxaCounts; const samples = tc.headers.slice(1); const Y = tc.rows.map((r) => samples.map((s) => Number(r[s]))); const meta = state.metadata; const chosen = [...document.querySelectorAll('${VIEW}input[data-k="val"]:checked')].map((x) => x.value); const col = document.querySelector('${VIEW}select[data-k="col"]').value; const isControl = samples.map((s) => chosen.includes(meta.rows.find((r) => r[meta.sampleIdKey] === s)[col])); const n = d.contaminants({ Y, samples, isControl, threshold: 0.02 }).flagged.filter(Boolean).length; return { n, txt: document.querySelector('${VIEW}svg [data-ce="legend"]').textContent }; })()`);
  check('la leyenda del histograma cuenta los marcados con umbral 0,02', leg.n > 0 && leg.txt.includes('(' + leg.n + ')'), JSON.stringify(leg));
  await setTh('0.1'); await sleep(700);

  // usar la tabla limpia y volver
  const before = await q(`({ id: state.taxaCounts.sourceFileId, n: state.taxaCounts.rows.length, h: state.taxaCounts.headers.length })`);
  await c.ev(`document.querySelector('${VIEW}[data-act="use"]').click()`); await sleep(900);
  const after = await q(`({ origin: state.taxaCounts.origin?.method, n: state.taxaCounts.rows.length, h: state.taxaCounts.headers.length, key: state.taxaCounts.taxonKey })`);
  check('usar la tabla limpia: menos taxones, sin los blancos, marcada como limpieza', after.origin === 'limpieza' && after.n < before.n && after.h === before.h - 6 && after.key === 'taxon', JSON.stringify({ before, after }));
  const methods = await c.ev(`import('/js/lib/methodsText.js').then((m) => JSON.stringify(m.methodsText(['controles'])))`).catch((e) => 'ERR ' + e);
  check('Métodos cuenta la limpieza con método y umbral', /prevalencia en los controles negativos; umbral 0.1\) y, tras revisar la lista, se quitaron \d+ taxones/.test(methods), methods.slice(0, 200));
  check('el módulo avisa de que la tabla limpia está en uso y ofrece volver', await c.ev(`!!document.querySelector('${VIEW}[data-controls-using]') && !!document.querySelector('${VIEW}[data-act="revert"]')`));
  // Venn y alfa desde conteos leen la tabla nueva
  const readers = await q(`(async () => { const m = await import('/js/lib/lindaData.js'); const t = m.countTables(state).find((x) => x.kind === 'counts'); return { taxa: t.taxa.length, samples: t.samples.length }; })()`);
  check('las demás herramientas leen la tabla nueva (countTables)', readers.taxa === after.n && readers.samples === after.h - 1, JSON.stringify(readers));
  await go('#/venn'); check('Venn abre con la tabla limpia sin errores', c.problems.length === 0);
  await go('#/controles');
  await c.ev(`document.querySelector('${VIEW}[data-act="revert"]').click()`); await sleep(700);
  const back = await q(`({ id: state.taxaCounts.sourceFileId, n: state.taxaCounts.rows.length, o: state.taxaCounts.origin?.method || null })`);
  check('volver restaura la tabla original', back.id === before.id && back.n === before.n && back.o === null, JSON.stringify(back));

  // frecuencia
  await c.ev(`(() => { const s = document.querySelector('${VIEW}select[data-k="method"]'); s.value = 'frequency'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(700);
  check('frecuencia con la columna de concentración elegida', await c.ev(`document.querySelector('${VIEW}select[data-k="conc"]')?.value === 'adn_ng_ul'`));
  await c.ev(`(() => { const s = document.querySelector('${VIEW}select[data-k="method"]'); s.value = 'prevalence'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(500);
  // una columna numérica cualquiera no se toma por ADN, y un «NA» no descarta la de ADN
  const realMeta = await q(`(() => { window.__meta = state.metadata; const m = state.metadata; const rows = m.rows.map((r, i) => { const o = { ...r, dia: String(i % 4) }; if (i === 0) o.adn_ng_ul = 'NA'; return o; }); setSlot('metadata', { ...m, headers: ['SampleID', 'dia', ...m.headers.filter((h) => h !== 'SampleID')], rows }); return true; })()`); await sleep(700);
  const setMethod = (v) => c.ev(`(() => { const s = document.querySelector('${VIEW}select[data-k="method"]'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await setMethod('frequency'); await sleep(600);
  check('con «dia» delante y un «NA», elige la columna de ADN', realMeta && await c.ev(`document.querySelector('${VIEW}select[data-k="conc"]').value === 'adn_ng_ul'`));
  await q(`(() => { const m = window.__meta; setSlot('metadata', { ...m, headers: ['SampleID', 'dia', ...m.headers.filter((h) => h !== 'SampleID' && h !== 'adn_ng_ul')], rows: m.rows.map((r, i) => ({ ...r, dia: String(i % 4) })) }); })()`); await sleep(600);
  await setMethod('frequency'); await sleep(600);
  check('sin columna que parezca de ADN, la pide en vez de usar «dia»', await c.ev(`document.querySelector('${VIEW}select[data-k="conc"]').value === '' && /Elige una columna/.test(document.querySelector('${VIEW}[data-controls-alert]').textContent)`));
  await q(`setSlot('metadata', window.__meta)`); await sleep(600);

  // sin blancos: no hay puntuación, pero la limpieza por taxonomía sigue disponible
  await c.ev(`(() => { const x = document.querySelector('${VIEW}input[data-k="val"]:checked'); x.checked = false; x.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(500);
  const noBlank = await c.ev(`({ list: !!document.querySelector('${VIEW}[data-controls-list]'), use: !!document.querySelector('${VIEW}[data-act="use"]'), n: document.querySelectorAll('${VIEW}[data-controls-list] input[data-i]:checked').length, txt: document.querySelector('${VIEW}[data-controls-alert]')?.textContent || '' })`);
  check('sin blancos se pueden quitar cloroplastos y mitocondrias', noBlank.list && noBlank.use && noBlank.n === 5 && /puedes quitar cloroplastos/.test(noBlank.txt), JSON.stringify(noBlank));
  await c.ev(`document.querySelector('${VIEW}[data-act="use"]').click()`); await sleep(500);
  const manual = await c.ev(`import('/js/lib/methodsText.js').then((m) => JSON.stringify(m.methodsText(['controles'])))`);
  check('Métodos no menciona decontam si no se usó', /cloroplastos, mitocondrias u otros elegidos a mano/.test(manual) && !/decontam/.test(manual));
  // otro archivo cargado después de limpiar: volver a limpiar no resucita el anterior
  await q(`(() => { const o = state.taxaCounts; setSlot('taxaCounts', { ...o, origin: undefined, sourceFileId: 9999, rows: o.rows.slice(0, 40) }); })()`); await sleep(500);
  await c.ev(`document.querySelector('${VIEW}[data-act="use"]').click()`); await sleep(500);
  await c.ev(`document.querySelector('${VIEW}[data-act="revert"]').click()`); await sleep(500);
  check('volver recupera el archivo cargado al final, no el primero', (await q(`state.taxaCounts.sourceFileId`)) === 9999);
  await q(`(() => { const o = state.metadata; setSlot('metadata', { ...o }); })()`); await sleep(400);

  // nombres hostiles
  const evil = '<img src=x onerror="window.__xss=1">';
  await q(`(() => { const ex = state.taxaCounts; ex.rows.forEach((r, i) => { if (i < 3) r.taxon = ${JSON.stringify(evil)} + i; }); ex.headers[3] = ${JSON.stringify(evil + 'S')}; ex.rows.forEach((r) => { r[ex.headers[3]] = r['M03']; delete r['M03']; }); setSlot('taxaCounts', { ...ex }); })()`);
  await sleep(1200);
  check('nombres hostiles se pintan como texto', await c.ev(`!window.__xss && !document.querySelector('${VIEW}img[src="x"]') && document.querySelector('${VIEW}[data-controls-list]').textContent.includes('<img')`));

  // móvil
  await c.setViewport(390, 1600);
  await q(`(() => { return 1; })()`);
  await c.goto(); await sleep(1200);
  await go('#/controles'); await c.ev(`[...document.querySelectorAll('${VIEW}.ql-empty button')].find((b) => /sintético/i.test(b.textContent)).click()`); await sleep(1500);
  await shot('controles-390');
  check('en 390 px no hay desborde horizontal de la página', await c.ev(`document.documentElement.scrollWidth <= 392`), await c.ev(`String(document.documentElement.scrollWidth)`));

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
