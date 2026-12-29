// tests/correlogram-network.mjs — #/correlograma, vista Red: taxones en escala CLR
// calculada con la tabla más completa, q corregido entre todas las parejas, y los
// avisos cuando hay pocos taxones o pocas muestras. El cálculo se prueba aparte
// (tests/stats/cooccurrence.mjs) y el script de R en tests/rscript-export.mjs.
//
//   node tests/correlogram-network.mjs
//   SHOT_DIR=/ruta node tests/correlogram-network.mjs   → además guarda capturas

import { readFileSync } from 'node:fs';
import { ensureServer } from './lib/server.mjs';
import { connect } from './lib/cdp.mjs';
import { APP_ROOT, findChrome, skip } from './lib/env.mjs';
import { sleep } from './lib/app.mjs';
import { modifiedClr } from '../js/lib/cooccurrence.js';
import { pearson, benjaminiHochberg } from '../js/lib/stats.js';

if (!findChrome()) skip('no se encontró Chrome/Chromium');
const server = await ensureServer();
if (!server) skip('no se pudo servir la app (¿python3?)');

const c = await connect({ url: server.url + '/index.html', label: 'correlogram-network' });
let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
const tab = (re) => c.ev(`(() => { const b = [...document.querySelectorAll('#app-view .ql-tab')].find((x) => ${re}.test(x.textContent)); if (b) b.click(); return !!b; })()`);
const setNum = (id, v) => c.ev(`(() => { const e = document.querySelector('#${id}'); e.value = '${v}'; e.dispatchEvent(new Event('change')); return true; })()`);
const read = () => c.ev(`(() => ({
  head: [...document.querySelectorAll('#app-view .ql-table thead th')].map((x) => x.textContent.replace(/[▲▼]/g, '').trim()),
  rows: [...document.querySelectorAll('#app-view .ql-table tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim())),
  lines: document.querySelectorAll('#app-view svg.ql-svg line[data-ei]').length,
  notes: [...document.querySelectorAll('#app-view .ql-field-help')].map((x) => x.textContent),
  groups: [...document.querySelectorAll('#app-view .ql-checkgroup-h')].map((x) => x.textContent),
}))()`);
const shot = async (name) => { if (process.env.SHOT_DIR) await c.screenshot(process.env.SHOT_DIR + '/' + name + '.png'); };
// al cambiar los datos se sale y se vuelve a entrar, como haría cualquiera
const reload = async () => { await c.ev(`location.hash = '#/'`); await sleep(600); await c.ev(`location.hash = '#/correlograma'`); await sleep(1500); await tab('/^Red/'); await sleep(1000); };
const num = (s) => (s.startsWith('<') ? 0 : parseFloat(s));

try {
  await c.goto(); await sleep(1500);
  await c.ev(`(async () => { const m = await import('/js/lib/exampleData.js'); await m.loadRealCommunityData(); })()`); await sleep(1000);
  await c.ev(`location.hash = '#/correlograma'`); await sleep(2000);
  await tab('/^Matriz/'); await sleep(800);
  const matrix = await read();
  await tab('/^Red/'); await sleep(1000);

  console.log('--- 1. Ejemplo real: barplot recortado a 14 géneros + tabla completa ---');
  const net = await read();
  await shot('red-ejemplo');
  const lines = readFileSync(APP_ROOT + '/datos-ejemplo/venn/genero_conteos_absolutos.csv', 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
  const samples = lines[0].slice(1);
  const clr = modifiedClr(Object.fromEntries(lines.slice(1).map((r) => [r[0], new Map(samples.map((s, i) => [s, parseFloat(r[i + 1])]))])));
  check('la escala CLR usa la tabla completa, no el barplot recortado', net.notes.some((x) => x.includes('calculada con los ' + (lines.length - 1) + ' taxones')), net.notes.find((x) => /CLR/.test(x)));
  check('sin aviso de pocos taxones ni de pocas muestras', !net.notes.some((x) => /solo tiene|sin probar/.test(x)));
  check('la lista de variables dice que los taxones van en escala CLR', net.groups.some((x) => /CLR/.test(x)) && !matrix.groups.some((x) => /CLR/.test(x)), net.groups.join(' · '));
  check('la tabla tiene p y q', JSON.stringify(net.head.slice(2)) === '["r","p","q","n"]', net.head.join(' '));
  check('cada arista de la tabla está dibujada y cumple los dos umbrales', net.lines === net.rows.length && net.lines > 0 && net.rows.every((r) => Math.abs(parseFloat(r[2])) >= 0.2995 && num(r[4]) <= 0.05), net.lines + ' aristas');

  await setNum('clR', 0); await sleep(500); await setNum('clQ', 1); await sleep(800);
  const all = await read();
  const k = matrix.rows.length;
  check('con |r| ≥ 0 y q ≤ 1 salen todas las parejas', all.rows.length === k, `${all.rows.length} de ${k}`);
  const q = benjaminiHochberg(all.rows.map((r) => num(r[3])));
  check('q es Benjamini-Hochberg sobre esas parejas', all.rows.every((r, i) => Math.abs(q[i] - num(r[4])) < 2e-3), all.rows.slice(0, 2).map((r) => r.join(' ')).join(' | '));
  const taxa = all.rows.filter((r) => clr[r[0]] && clr[r[1]]);
  const rOf = (a, b) => pearson(samples.map((s) => clr[a].get(s)), samples.map((s) => clr[b].get(s))).r;
  check('r entre taxones es el de la escala CLR', taxa.length >= 6 && taxa.every((r) => Math.abs(rOf(r[0], r[1]) - parseFloat(r[2])) < 6e-4), taxa.length + ' parejas de taxones');

  console.log('--- 2. La matriz sigue en porcentajes ---');
  await tab('/^Matriz/'); await sleep(800);
  const again = await read();
  check('la matriz no cambia al pasar por la red', JSON.stringify(again.rows) === JSON.stringify(matrix.rows) && !again.head.includes('q'));

  console.log('--- 3. Tabla con pocos taxones ---');
  await c.ev(`(async () => { const s = await import('/js/state.js'); s.clearAllState(); (await import('/js/lib/exampleData.js')).loadExampleCommunityData(); })()`); await sleep(1000);
  await reload();
  const few = await read();
  await shot('red-pocos-taxones');
  check('avisa de que con pocos taxones el CLR corrige peor', few.notes.some((x) => /La tabla solo tiene \d+ taxones\. Con menos de 30/.test(x)), few.notes.find((x) => /solo tiene/.test(x)));

  console.log('--- 4. Cuatro muestras: nada que probar ---');
  await c.ev(`(async () => { const s = await import('/js/state.js'); s.clearAllState();
    const taxa = Array.from({ length: 40 }, (_, i) => 'T' + i);
    s.setSlot('taxaCounts', { headers: ['taxon', 'a', 'b', 'c', 'd'], taxonKey: 'taxon', rows: taxa.map((taxon, i) => ({ taxon, a: 100 + i, b: 200 + 3 * i, c: 300 + 7 * i, d: 900 + (i * 37) % 50 })) }); })()`); await sleep(1000);
  await reload();
  await c.ev(`[...document.querySelectorAll('#app-view .ql-seg-btn')].find((x) => /^Spearman/.test(x.textContent)).click()`); await sleep(800);
  const tiny = await read();
  check('ninguna arista con 4 muestras, y se explica', tiny.lines === 0 && tiny.notes.some((x) => /Parejas sin probar por tener menos de 7 muestras en común: 10\./.test(x)), tiny.notes.filter((x) => /sin probar|probadas:/.test(x)).join(' | '));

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
