// tests/repeated-units.mjs — aviso de muestras repetidas de la misma pila, planta o animal
// (js/lib/repeatedUnits.js): cuándo nombra una columna, cuándo calla, y cuánto
// se equivocan de verdad los tests si se ignora.
//
//   node tests/repeated-units.mjs

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { repeatedUnitColumn, summarizeByUnit } = await import('../js/lib/repeatedUnits.js');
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

console.log('Una fila por unidad (summarizeByUnit)');
{
  const { meta } = build([
    { id: 'S1', trat: 'A', pila: 'P1' }, { id: 'S2', trat: 'A', pila: 'P1' }, { id: 'S3', trat: 'A', pila: 'P1' },
    { id: 'S4', trat: 'A', pila: 'P2' }, { id: 'S5', trat: 'B', pila: ' P3 ' }, { id: 'S6', trat: 'B', pila: 'NA' }]);
  const rows = [1, 2, 6, 10, 7, 100].map((v, i) => ({ sampleId: 'S' + (i + 1) + '-16S', group: i < 4 ? 'A' : 'B', value: v }));
  const r = summarizeByUnit(rows, meta, 'pila');
  check('media y número de muestras por pila', JSON.stringify(r.rows) === JSON.stringify([
    { sampleId: 'P1', group: 'A', value: 3, n: 3 }, { sampleId: 'P2', group: 'A', value: 10, n: 1 }, { sampleId: 'P3', group: 'B', value: 7, n: 1 }]), JSON.stringify(r.rows));
  check('la muestra sin pila queda fuera y se cuenta', r.dropped.length === 1 && r.dropped[0] === 'S6-16S');
  check('las muestras usadas llevan su pila', r.used.length === 5 && r.used[4].unit === 'P3' && r.used[4].value === 7);
  const tie = summarizeByUnit([0.1, 0.2, 0.3, 0.3, 0.2, 0.1].map((v, i) => ({ sampleId: 'S' + (i + 1), group: 'A', value: v })),
    build(Array.from({ length: 6 }, (_, i) => ({ id: 'S' + (i + 1), pila: i < 3 ? 'P1' : 'P2' }))).meta, 'pila');
  check('dos medias iguales salen iguales aunque la suma vaya en otro orden', tie.rows[0].value === tie.rows[1].value);
}

console.log('Lo que dice el aviso es cierto (Kruskal-Wallis, sin ningún efecto, pilas de 4)');
{
  let s = 7; const u = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const { recommendTest, welchAnova } = await import('../js/lib/statAutoSelect.js');
  const { studentT, welchT, mannWhitneyU } = await import('../js/lib/pairwiseStats.js');
  const { oneWayAnova } = await import('../js/lib/stats.js');
  // la prueba global que elige la página de alfa (omnibusTest en modo automático)
  const autoP = (groups) => {
    const t = recommendTest(groups).recommended;
    if (groups.length === 2) return (t === 'student' ? studentT : t === 'welch' ? welchT : mannWhitneyU)(...groups).p;
    if (t === 'anova-tukey') return oneWayAnova(groups).p;
    if (t === 'welch-anova-gh') return welchAnova(groups).p;
    return kruskalWallis(groups).p;
  };
  const N = 2000;
  for (const [k, P, sizes] of [[2, 8, null], [4, 16, null], [2, 8, [6, 2, 5, 3, 6, 2, 5, 3]]]) {
    let each = 0, means = 0, auto = 0;
    for (let r = 0; r < N; r++) {
      const rows = [], meta = { headers: ['id', 'pila'], sampleIdKey: 'id', rows: [] };
      for (let p = 0; p < P; p++) {
        const c = 1.5 * g();
        for (let j = 0; j < (sizes ? sizes[p] : 4); j++) { const id = 'S' + rows.length; meta.rows.push({ id, pila: 'P' + p }); rows.push({ sampleId: id, group: 'g' + (p % k), value: c + g() }); }
      }
      const split = (rs) => Array.from({ length: k }, (_, i) => rs.filter((x) => x.group === 'g' + i).map((x) => x.value));
      const M = split(summarizeByUnit(rows, meta, 'pila').rows);
      if (kruskalWallis(split(rows)).p < 0.05) each++;
      if (kruskalWallis(M).p < 0.05) means++;
      if (autoP(M) < 0.05) auto++;
    }
    const tag = `${k} grupos, ${P} pilas${sizes ? ', pilas desiguales' : ''}: `, pc = (x) => (100 * x / N).toFixed(1) + ' %';
    check(tag + 'contando muestras, p < 0,05 en más del 20 %', each / N > 0.2, pc(each));
    check(tag + 'con la media de cada pila, Kruskal-Wallis 7 % o menos', means / N <= 0.07, pc(means));
    check(tag + 'con la media y el test automático, 8 % o menos', auto / N <= 0.08, pc(auto));
  }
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
