// tests/repeated-units.mjs — aviso de muestras repetidas de la misma pila, planta o animal
// (js/lib/repeatedUnits.js): cuándo nombra una columna, cuándo calla, y cuánto
// se equivocan de verdad los tests si se ignora.
//
//   node tests/repeated-units.mjs

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { repeatedUnitColumn } = await import('../js/lib/repeatedUnits.js');
const { kruskalWallis } = await import('../js/lib/stats.js');
const { es } = await import('../js/i18n/es.js').then((m) => ({ es: m.default || m.es || Object.values(m)[0] }));

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

const build = (rows) => { const headers = Object.keys(rows[0]); return { meta: { headers, rows, sampleIdKey: 'id' }, ids: rows.map((r) => r.id) }; };
const ask = (rows, col) => { const { meta, ids } = build(rows); return repeatedUnitColumn(meta, col, ids); };
const grid = (fn, piles = 8, times = 4) => Array.from({ length: piles * times }, (_, i) => ({ id: 'S' + i, ...fn(Math.floor(i / times), i % times) }));

console.log('Cuándo avisa');
check('pilas con 4 muestras cada una', ask(grid((p, t) => ({ trat: p % 2 ? 'A' : 'B', dia: String(t * 7), pila: 'P' + p })), 'trat') === 'pila');
check('pilas numeradas 1 a 8', ask(grid((p, t) => ({ trat: p % 2 ? 'A' : 'B', pila: String(p + 1), dia: String(t * 7) })), 'trat') === 'pila');
check('columna con otro nombre («codigo»), no determinada por el diseño', ask(grid((p, t) => ({ trat: p % 2 ? 'A' : 'B', dia: String(t * 7), codigo: 'c' + p })), 'trat') === 'codigo');
check('ids con sufijo en la tabla', (() => { const { meta, ids } = build(grid((p) => ({ trat: p % 2 ? 'A' : 'B', pila: 'P' + p }))); return repeatedUnitColumn(meta, 'trat', ids.map((s) => s + '-16S-L001')) === 'pila'; })());

console.log('Cuándo calla');
check('una muestra por pila', ask(grid((p) => ({ trat: p % 2 ? 'A' : 'B', pila: 'P' + p }), 8, 1), 'trat') === null);
check('la pila tiene los dos tratamientos (diseño apareado)', ask(grid((p, t) => ({ trat: t % 2 ? 'A' : 'B', pila: 'P' + p })), 'trat') === null);
check('«tratamiento_día» es una combinación de otras columnas', ask(grid((p, t) => ({ trat: p % 2 ? 'A' : 'B', dia: String(t * 7), trat_dia: (p % 2 ? 'A' : 'B') + '_' + t })), 'trat') === null);
check('un sinónimo del grupo', ask(grid((p) => ({ trat: p % 2 ? 'A' : 'B', color: p % 2 ? 'rojo' : 'azul' })), 'trat') === null);
check('una medida con decimales', ask(grid((p) => ({ trat: p % 2 ? 'A' : 'B', ph: '7.' + p })), 'trat') === null);
check('un solo grupo, sin metadatos o columna vacía', ask(grid((p) => ({ trat: 'A', pila: 'P' + p })), 'trat') === null && repeatedUnitColumn(null, 'x', ['a']) === null && ask(grid(() => ({ trat: 'A', pila: '' })), 'trat') === null);

// los metadatos de ejemplo tienen una columna que combina tratamientos
{
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../datos-ejemplo/metadatos/', import.meta.url);
  const f = readdirSync(dir).find((x) => /\.tsv$/.test(x));
  const lines = readFileSync(new URL(f, dir), 'utf8').trim().split(/\r?\n/).filter((l) => !l.startsWith('#q2'));
  const headers = lines[0].split('\t');
  const rows = lines.slice(1).map((l) => Object.fromEntries(l.split('\t').map((v, i) => [headers[i], v])));
  const meta = { headers, rows, sampleIdKey: headers[0] };
  const said = headers.slice(1).map((h) => [h, repeatedUnitColumn(meta, h, rows.map((r) => r[headers[0]]))]).filter(([, c]) => c);
  check('los metadatos de ejemplo no disparan el aviso', said.length === 0, JSON.stringify(said));
}

console.log('Lo que dice el aviso es cierto (Kruskal-Wallis, sin ningún efecto, 8 pilas de 4)');
{
  let s = 7; const u = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  let each = 0, means = 0; const N = 2000;
  for (let r = 0; r < N; r++) {
    const A = [[], []], M = [[], []];
    for (let p = 0; p < 8; p++) { const c = 1.5 * g(); const v = Array.from({ length: 4 }, () => c + g()); A[p % 2].push(...v); M[p % 2].push(v.reduce((x, y) => x + y, 0) / 4); }
    if (kruskalWallis(A).p < 0.05) each++;
    if (kruskalWallis(M).p < 0.05) means++;
  }
  check('contando muestras, p < 0,05 en más del 25 % de los casos', each / N > 0.25, (100 * each / N).toFixed(1) + ' %');
  check('con la media de cada pila, 7 % o menos', means / N <= 0.07, (100 * means / N).toFixed(1) + ' %');
}

console.log('LinDA sin ningún efecto, 8 pilas de 4 y variación entre pilas');
{
  const { buildLindaInput, countTables } = await import('../js/lib/lindaData.js');
  const { lindaAnalysis, lindaShuffle } = await import('../js/lib/linda.js');
  let s = 11; const u = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const pois = (m) => { if (m > 30) return Math.max(0, Math.round(m + Math.sqrt(m) * g())); let k = 0, p = 1; const e = Math.exp(-m); do { k++; p *= u(); } while (p > e); return k - 1; };
  const ids = Array.from({ length: 32 }, (_, i) => 'S' + i);
  const meta = { headers: ['id', 'trat', 'pila'], sampleIdKey: 'id', rows: ids.map((id, i) => ({ id, trat: (i >> 2) % 2 ? 'A' : 'B', pila: 'P' + (i >> 2) })) };
  const N = 20; let without = 0, withUnit = 0, shuffled = 0;
  for (let r = 0; r < N; r++) {
    const rows = Array.from({ length: 100 }, (_, k) => { const b = 2 + 1.5 * g(), pe = Array.from({ length: 8 }, () => 0.8 * g()); const o = { taxon: 't' + k }; ids.forEach((id, i) => { o[id] = pois(Math.exp(b + pe[i >> 2] + 0.5 * g())); }); return o; });
    const table = countTables({ taxaCounts: { sourceFileId: 1, headers: ['taxon', ...ids], rows, taxonKey: 'taxon' } })[0];
    const run = (unitCol) => buildLindaInput({ table, meta, groupCol: 'trat', ref: 'A', unitCol });
    const hits = (input) => lindaAnalysis(input).contrasts[0].q.filter((q) => q < 0.05).length;
    without += hits(run(null)); withUnit += hits(run('pila'));
    shuffled += lindaShuffle({ ...run(null), B: 20 }).mean;
  }
  check('sin unidad salen más de 5 taxones falsos de 100', without / N > 5, (without / N).toFixed(1));
  check('con la pila como unidad, menos de 1', withUnit / N < 1, (withUnit / N).toFixed(2));
  check('barajar las etiquetas no lo detecta (menos de 1 taxón de media)', shuffled / N < 1, (shuffled / N).toFixed(2));
}

for (const k of ['beta.permUnitHint', 'alpha.unitHint', 'linda.unitHint']) {
  const v = k.split('.').reduce((o, x) => o && o[x], es);
  check('texto ' + k + ' con la columna', typeof v === 'string' && v.includes('{col}'));
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
