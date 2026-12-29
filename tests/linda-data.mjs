// js/lib/lindaData.js — del estado de la app a la matriz de LinDA: qué tablas
// sirven, emparejado de muestras, suma por unidad biológica, diseños que no se
// pueden ajustar (con su explicación) y avisos.
//
//   node tests/linda-data.mjs

import { countTables, buildLindaInput, guessReference, columnKind } from '../js/lib/lindaData.js';
import { matchSampleId, makeGroupResolver } from '../js/lib/sampleMatch.js';
import { groupDesign, lindaFit } from '../js/lib/linda.js';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  ' + extra : '')); if (!ok) failed = true; };
const J = JSON.stringify;

console.log('--- 1. Emparejado de muestras ---');
check('S10 no hereda los metadatos de S1', matchSampleId(['S1', 'S2'], 'S10') === null);
check('S1 no casa con S10 al revés', matchSampleId(['S10'], 'S1') === null);
check('A-1 sigue casando con A-1-16S-L001', matchSampleId(['A-1', 'A-2'], 'A-1-16S-L001') === 'A-1');
check('A-1-16S en metadatos casa con A-1', matchSampleId(['A-1-16S'], 'A-1') === 'A-1-16S');
check('el resolutor de grupos tampoco confunde S1 y S10', makeGroupResolver({ sampleIdKey: 'id', rows: [{ id: 'S1', g: 'x' }] }, 'g')('S10') === null);

console.log('--- 2. Tablas ---');
const counts = { headers: ['taxon', 'S1', 'S2'], taxonKey: 'taxon', rows: [{ taxon: 'a', S1: '3.0', S2: '0' }, { taxon: 'b', S1: '5', S2: '2' }] };
const level = (v) => ({ levels: { 6: { headers: ['index', 'a', 'Otros'], rows: [{ index: 'S1', a: v, Otros: '4' }, { index: 'S2', a: '1', Otros: '2' }] } } });
{
  const T = countTables({ taxaCounts: counts, taxaBarplot: level('12') });
  check('conteos y nivel de barplot', T.length === 2 && T[0].kind === 'counts' && T[1].kind === 'level' && T[1].level === '6', J(T.map((x) => x.id)));
  check('«3.0» es un conteo', T[0].isCounts && J(T[0].Y) === '[[3,0],[5,2]]', J(T[0].Y));
  check('el nivel se da la vuelta a taxón × muestra y «Otros» no es un taxón', J(T[1].taxa) === '["a"]' && J(T[1].Y) === '[[12,1]]');
  check('una tabla con decimales no son conteos', countTables({ taxaBarplot: level('12.4') })[0].isCounts === false);
  check('un hueco o un negativo tampoco', !countTables({ taxaCounts: { ...counts, rows: [{ taxon: 'a', S1: '', S2: '1' }] } })[0].isCounts && !countTables({ taxaCounts: { ...counts, rows: [{ taxon: 'a', S1: '-1', S2: '1' }] } })[0].isCounts);
  check('sin tablas, lista vacía', countTables({}).length === 0);
}

console.log('--- 3. Referencia y tipo de columna ---');
check('elige el que parece control', guessReference(['Dosis alta', 'Control', 'Dosis baja']) === 'Control' && guessReference(['b', 'T0', 'a']) === 'T0');
check('«Controlado» o «actriz» no cuentan como control', guessReference(['B', 'actriz']) === 'B');
check('sin control, el primero', guessReference(['b', 'c']) === 'b');
{
  const m = { rows: [{ ph: '7.1', lote: '1', s: 'x' }, { ph: '6', lote: '2', s: 'y' }, { ph: '5,5', lote: '1', s: '3' }] };
  check('columna numérica (también con coma decimal), de dos valores y de texto', columnKind(m, 'ph') === 'num' && columnKind(m, 'lote') === 'cat' && columnKind(m, 's') === 'cat');
}

console.log('--- 4. Matriz y avisos ---');
// 60 taxones, 12 muestras: 2 grupos × 3 unidades × 2 réplicas técnicas
let seed = 9;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const ids = Array.from({ length: 12 }, (_, i) => 'M' + (i + 1));
const table = (depth = () => 1) => ({ id: 'counts', kind: 'counts', isCounts: true, taxa: Array.from({ length: 60 }, (_, i) => 't' + i), samples: ids, Y: Array.from({ length: 60 }, () => ids.map((_, j) => Math.round((20 + 80 * rnd()) * depth(j)))) });
const meta = {
  sampleIdKey: 'id',
  rows: ids.map((id, j) => ({ id, grupo: j < 6 ? 'Control' : 'Trat', unidad: 'u' + Math.floor(j / 2), planta: 'p' + (Math.floor(j / 2) % 3), lote: j < 6 ? 'L1' : 'L2', ph: String(6 + j / 10), igual: 'x', mixta: 'u' + (j % 5) })),
};
const base = { meta, groupCol: 'grupo', ref: 'Control', minPrev: 0.1 };
const keys = (r) => (r.notes || []).map((n) => n.key).sort().join();
{
  const r = buildLindaInput({ ...base, table: table() });
  check('caso limpio: 12 unidades, sin avisos', r.ok && r.units.length === 12 && r.levels.join() === 'Control,Trat' && keys(r) === '', J(r.notes));
  const u = buildLindaInput({ ...base, table: table(), unitCol: 'unidad' });
  check('réplicas técnicas sumadas: 6 unidades', u.ok && u.units.length === 6 && u.groups.join() === 'Control,Control,Control,Trat,Trat,Trat');
  const T = table();
  const s = buildLindaInput({ ...base, table: T, unitCol: 'unidad' });
  check('la suma es la de sus réplicas', s.Y[0][0] === T.Y[0][0] + T.Y[0][1]);
  const e = buildLindaInput({ ...base, table: table(), unitCol: 'mixta' });
  check('unidad repartida entre dos grupos → error con su nombre', !e.ok && e.error === 'unitMixed' && /^u\d$/.test(e.params.unit) && e.params.col === 'grupo', J(e));
}
{
  const r = buildLindaInput({ ...base, table: table(), blockCol: 'planta', covariates: ['ph'] });
  const { X } = groupDesign(r.groups, r.levels, r.ref, r.extra);
  check('bloque y covariable: el modelo se ajusta', r.ok && X[0].length === 5 && lindaFit({ Y: r.Y, X }).df === 7, J(r.extraNames));
  check('la covariable numérica va tipificada', Math.abs(r.extra[0].reduce((a, v) => a + v, 0)) < 1e-9);
  const c = buildLindaInput({ ...base, table: table(), blockCol: 'lote' });
  check('grupo y bloque confundidos → nombra las dos columnas', !c.ok && c.error === 'confounded' && c.params.a === 'lote' && c.params.b === 'grupo', J(c));
  const n = buildLindaInput({ ...base, table: table(), blockCol: 'unidad' });
  check('bloque anidado en el grupo → confundido', !n.ok && n.error === 'confounded', J(n));
  const k = buildLindaInput({ ...base, table: table(), covariates: ['igual'] });
  check('covariable constante → error con su nombre', !k.ok && k.error === 'constant' && k.params.col === 'igual');
}
{
  const r = buildLindaInput({ ...base, table: table((j) => (j < 6 ? 1 : 1.6)) });
  const d = r.notes.find((n) => n.key === 'depth');
  check('profundidad 1,6 veces mayor → aviso con la razón', !!d && Math.abs(d.params.ratio - 1.6) < 0.1 && d.params.hi === 'Trat', J(d));
  const few = { ...meta, rows: meta.rows.filter((_, j) => j < 6 || j > 9) };
  const f = buildLindaInput({ ...base, meta: few, table: table() });
  check('2 unidades en un grupo → aviso; muestras sin metadatos contadas', /fewUnits/.test(keys(f)) && f.notes.find((n) => n.key === 'dropped').params.n === 4, keys(f));
  const t = table(); t.taxa = t.taxa.slice(0, 20); t.Y = t.Y.slice(0, 20);
  check('20 taxones → aviso', keys(buildLindaInput({ ...base, table: t })) === 'fewTaxa');
}
{
  const t = table();
  t.Y[0] = ids.map(() => 0); t.Y[1] = ids.map((_, j) => (j === 0 ? 5 : 0));
  const r = buildLindaInput({ ...base, table: t });
  check('fuera los taxones a cero y los de prevalencia < 10 %', r.taxa.length === 58 && !r.taxa.includes('t0') && !r.taxa.includes('t1'));
  check('prevalencia 0: solo se quitan los que son todo ceros', buildLindaInput({ ...base, table: t, minPrev: 0 }).taxa.length === 59);
  t.Y.forEach((row) => { row[3] = 0; });
  const z = buildLindaInput({ ...base, table: t });
  check('una muestra sin lecturas se quita y se avisa', z.ok && z.units.length === 11 && /empty/.test(keys(z)), keys(z));
}
check('una tabla de porcentajes no se analiza', buildLindaInput({ ...base, table: { ...table(), isCounts: false } }).error === 'notCounts');
check('sin muestras en común', buildLindaInput({ ...base, meta: { ...meta, rows: [{ id: 'zz', grupo: 'a' }] }, table: table() }).error === 'noOverlap');
check('un solo grupo', buildLindaInput({ ...base, groupCol: 'igual', ref: 'x', table: table() }).error === 'twoGroups');
{
  const one = { ...meta, rows: [meta.rows[0], meta.rows[6]] };
  check('una muestra por grupo → sin réplicas', buildLindaInput({ ...base, meta: one, table: table() }).error === 'noReplicates');
}

console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
