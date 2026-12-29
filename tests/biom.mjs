// tests/biom.mjs — lectura de tablas BIOM (js/lib/biom.js) y su entrada por
// ingestFile(), sin navegador. Las tablas son inventadas: las genera
// tests/fixtures/biom-fixtures.py, que también guarda en ref.json lo que leen de
// ellas el paquete `biom` de Python y h5py. Aquí se compara contra eso.
//
//   node tests/biom.mjs

import { readFileSync } from 'node:fs';
import { APP_ROOT } from './lib/env.mjs';
import { qzaFile } from './lib/zip.mjs';

const { parseBiom, MAX_CELLS } = await import(APP_ROOT + '/js/lib/biom.js');
const { ingestFile } = await import(APP_ROOT + '/js/lib/ingest.js');

let failed = false;
const check = (name, ok, extra = '') => {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : ''));
  if (!ok) failed = true;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const close = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1e-9 * Math.max(1, Math.abs(b[i])));

const bytes = (name) => new Uint8Array(readFileSync(APP_ROOT + '/tests/fixtures/biom/' + name));
const buffer = (name) => bytes(name).buffer;
const json = (o) => new TextEncoder().encode(JSON.stringify(o)).buffer;
const ref = JSON.parse(readFileSync(APP_ROOT + '/tests/fixtures/biom/ref.json', 'utf8'));

const dense = (t) => {
  const M = t.obsIds.map(() => t.sampleIds.map(() => 0));
  t.values.forEach((v, k) => { M[t.row[k]][t.col[k]] += v; });
  return M;
};
const colSums = (M) => M[0].map((_, j) => M.reduce((a, r) => a + r[j], 0));
const rowSums = (M) => M.map((r) => r.reduce((a, v) => a + v, 0));

console.log('--- 1. BIOM 2.1 (HDF5) contra lo que lee el paquete biom de Python ---');
for (const name of ['conteos.biom', 'relativa.biom', 'trozos.biom']) {
  const t = await parseBiom(buffer(name));
  const r = ref[name];
  check(name + ': se lee sin error', !t.error, t.error || '');
  if (t.error) continue;
  const M = dense(t);
  check(name + ': mismos taxones y muestras, en el mismo orden', same(t.obsIds, r.obs) && same(t.sampleIds, r.muestras), `${t.obsIds.length} × ${t.sampleIds.length}`);
  check(name + ': misma suma por muestra', close(colSums(M), r.suma));
  check(name + ': misma suma por taxón', close(rowSums(M), r.sumaObs));
  check(name + ': mismo número de celdas con dato', t.values.length === r.nnz, `${t.values.length}`);
  if (r.valores) check(name + ': mismos valores celda a celda', M.every((row, i) => close(row, r.valores[i])));
  check(name + ': misma taxonomía', same(t.taxonomy, r.taxonomia && r.taxonomia.map((l) => l.join('; '))), JSON.stringify(t.taxonomy)?.slice(0, 80));
}
for (const name of ['ids-utf8.biom', 'ids-fijos.biom']) {
  const t = await parseBiom(buffer(name));
  check(name + ': mismos ids que h5py', same(t.obsIds, ref[name].obs) && same(t.sampleIds, ref[name].muestras), JSON.stringify(t.sampleIds ?? t));
}

console.log('\n--- 2. BIOM 1.0 (JSON), sparse y dense: la misma tabla ---');
for (const name of ['conteos-v1.biom', 'conteos-v1-densa.biom']) {
  const t = await parseBiom(buffer(name));
  const r = ref['conteos.biom'];
  check(name + ': igual que su versión 2.1', !t.error && same(t.obsIds, r.obs) && same(t.sampleIds, r.muestras)
    && same(dense(t), r.valores) && same(t.taxonomy, r.taxonomia.map((l) => l.join('; '))), t.error || '');
}

console.log('\n--- 3. ingestFile(): entra como un TSV de conteos ---');
{
  const r = ref['conteos.biom'];
  const viaBiom = await ingestFile(new File([bytes('conteos.biom')], 'conteos.biom'));
  const viaQza = await ingestFile(qzaFile('table.qza', [{ name: 'feature-table.biom', data: bytes('conteos.biom') }]));
  const counts = viaBiom.results.find((x) => x.kind === 'taxaCounts');
  check('.biom suelto: sin avisos, conteos y taxonomía', viaBiom.warnings.length === 0 && same(viaBiom.results.map((x) => x.kind), ['taxaCounts', 'taxonomy']), JSON.stringify(viaBiom.warnings));
  check('.qza con el .biom dentro: el mismo resultado', viaQza.warnings.length === 0 && same(viaQza.results, viaBiom.results), JSON.stringify(viaQza.warnings));
  check('cabeceras = columna de taxón + muestras', same(counts?.headers, [counts?.taxonKey, ...r.muestras]));
  check('filas = objetos por taxón con las muestras como claves', !!counts && counts.rows.every((row, i) => row[counts.taxonKey] === r.obs[i]
    && same(r.muestras.map((s) => row[s]), r.valores[i])), JSON.stringify(counts?.rows[0]));

  const tsv = '#OTU ID\t' + r.muestras.join('\t') + '\n' + r.obs.map((o, i) => o + '\t' + r.valores[i].join('\t')).join('\n') + '\n';
  const viaTsv = (await ingestFile(new File([tsv], 'conteos.tsv'))).results[0];
  check('el TSV equivalente da el mismo tipo, muestras y números', viaTsv.kind === 'taxaCounts' && same(viaTsv.headers.slice(1), counts?.headers.slice(1))
    && viaTsv.rows.every((row, i) => r.muestras.every((s) => Number(row[s]) === counts?.rows[i][s])));

  const tax = viaBiom.results.find((x) => x.kind === 'taxonomy');
  const taxTsv = 'Feature ID\tTaxon\n' + r.obs.map((o, i) => o + '\t' + r.taxonomia[i].join('; ')).join('\n') + '\n';
  const viaTaxTsv = (await ingestFile(new File([taxTsv], 'taxonomy.tsv'))).results[0];
  check('la taxonomía sale igual que la de un taxonomy.tsv', same(tax, viaTaxTsv), JSON.stringify(tax?.rows?.[3]));
}
{
  const { results, warnings } = await ingestFile(new File([bytes('relativa.biom')], 'relativa.biom'));
  const r = ref['relativa.biom'];
  const tsv = '#OTU ID\t' + r.muestras.join('\t') + '\n' + r.obs.map((o, i) => o + '\t' + r.valores[i].join('\t')).join('\n') + '\n';
  const viaTsv = (await ingestFile(new File([tsv], 'relativa.tsv'))).results[0];
  check('frecuencias relativas: mismo camino que un TSV con decimales', warnings.length === 0 && results.length === 1 && results[0].kind === viaTsv.kind, results[0]?.kind);
}
{
  const ko = { matrix_type: 'sparse', shape: [6, 2], rows: [1, 2, 3, 4, 5, 6].map((k) => ({ id: 'K0000' + k, metadata: null })),
    columns: [{ id: 'S1' }, { id: 'S2' }], data: [[0, 0, 5.5], [5, 1, 2]] };
  const { results } = await ingestFile(new File([json(ko)], 'ko_metagenome.biom'));
  check('códigos KO de PICRUSt2: van a la tabla de KOs, como su TSV', results.length === 1 && results[0].kind === 'functionalKO' && results[0].koKey === results[0].headers[0], results[0]?.kind);
}
{
  const { results, warnings, provenance } = await ingestFile(qzaFile('table.qza', [{ name: 'feature-table.biom', data: bytes('mal-forma.biom') }]));
  check('.qza con un BIOM dañado: 0 resultados, 1 aviso con el nombre del archivo', results.length === 0 && warnings.length === 1 && warnings[0].includes('table.qza'), warnings[0]);
  check('la procedencia del .qza se sigue leyendo', provenance != null);
}

console.log('\n--- 4. tablas dañadas u hostiles: siempre un aviso, nunca una excepción ---');
const base = { matrix_type: 'sparse', shape: [2, 2], rows: [{ id: 'a' }, { id: 'b' }], columns: [{ id: 'S1' }, { id: 'S2' }], data: [[0, 0, 1], [1, 1, 2]] };
check('la base JSON de estos casos es válida', !(await parseBiom(json(base))).error);
const bad = [
  ['mal-indptr-corto.biom', 'biomInconsistent'],
  ['mal-indptr-baja.biom', 'biomInconsistent'],
  ['mal-indptr-final.biom', 'biomInconsistent'],
  ['mal-indices-fuera.biom', 'biomInconsistent'],
  ['mal-indices-negativos.biom', 'biomInconsistent'],
  ['mal-indices-faltan.biom', 'biomInconsistent'],
  ['mal-forma.biom', 'biomInconsistent'],
  ['mal-repetida.biom', 'biomDuplicateId'],
  ['mal-repetido-taxon.biom', 'biomDuplicateId'],
  ['mal-proto.biom', 'biomBadId'],
  ['mal-id-vacio.biom', 'biomBadId'],
  ['mal-nan.biom', 'biomBadValue'],
  ['mal-negativo.biom', 'biomBadValue'],
  ['mal-vacia.biom', 'biomEmpty'],
  ['mal-ceros.biom', 'biomEmpty'],
  ['mal-enorme.biom', 'biomTooManyCells'],
  ['mal-otro-hdf5.biom', 'biomUnreadable'],
  ['JSON: índice fuera de rango', 'biomInconsistent', { ...base, data: [[0, 0, 1], [2, 0, 1]] }],
  ['JSON: índice con decimales', 'biomInconsistent', { ...base, data: [[0.5, 0, 1]] }],
  ['JSON: celda que no es una lista', 'biomInconsistent', { ...base, data: [null, 'x'] }],
  ['JSON: más celdas que huecos', 'biomInconsistent', { ...base, data: Array(5).fill([0, 0, 1]) }],
  ['JSON: forma que no cuadra', 'biomInconsistent', { ...base, shape: [3, 2] }],
  ['JSON: sin forma', 'biomInconsistent', { ...base, shape: undefined }],
  ['JSON: densa con una fila corta', 'biomInconsistent', { ...base, matrix_type: 'dense', data: [[1, 2], [3]] }],
  ['JSON: id repetido', 'biomDuplicateId', { ...base, columns: [{ id: 'S1' }, { id: 'S1' }] }],
  ['JSON: id repetido salvo por un espacio', 'biomDuplicateId', { ...base, columns: [{ id: 'S1' }, { id: 'S1 ' }] }],
  ['JSON: muestra que se llama como la columna de taxones', 'biomBadId', { ...base, columns: [{ id: 'S1' }, { id: 'Feature ID' }] }],
  ['JSON: fila sin id', 'biomBadId', { ...base, rows: [{ id: 'a' }, null] }],
  ['JSON: valor de texto', 'biomBadValue', { ...base, data: [[0, 0, '5']] }],
  ['JSON: valor negativo', 'biomBadValue', { ...base, data: [[0, 0, -5]] }],
  ['JSON: sin filas', 'biomEmpty', { ...base, shape: [0, 2], rows: [], data: [] }],
  ['JSON: sin ningún conteo', 'biomEmpty', { ...base, data: [] }],
  ['JSON: demasiadas celdas', 'biomTooManyCells', { ...base, shape: [MAX_CELLS + 1, 1], rows: Array(MAX_CELLS + 1).fill(0), columns: [{ id: 'S1' }] }],
  ['JSON: otro JSON cualquiera', 'biomUnreadable', { hola: 1 }],
  ['JSON: null', 'biomUnreadable', null],
];
for (const [name, key, obj] of bad) {
  const r = await parseBiom(obj === undefined ? buffer(name) : json(obj));
  check(name + ' → ' + key, r.error === 'ingest.' + key, r.error === 'ingest.' + key ? '' : JSON.stringify(r).slice(0, 120));
}
check('archivo vacío', (await parseBiom(new ArrayBuffer(0))).error === 'ingest.biomUnreadable');
check('texto que no es BIOM', (await parseBiom(new TextEncoder().encode('Feature ID\tS1\na\t1\n').buffer)).error === 'ingest.biomUnreadable');
{
  const t = await parseBiom(buffer('mal-taxonomia.biom'));
  check('taxonomía interna estropeada: la tabla entra sin ella', !t.error && t.taxonomy === null && t.taxonomyLost === true);
  const { results, warnings } = await ingestFile(new File([bytes('mal-taxonomia.biom')], 'mal-taxonomia.biom'));
  check('…y se avisa', same(results.map((x) => x.kind), ['taxaCounts']) && warnings.length === 1, warnings[0]);
}
{
  const { warnings } = await ingestFile(new File([bytes('mal-enorme.biom')], 'mal-enorme.biom'));
  check('demasiado grande: dice cuánto ocupa y el comando para reducirla', /200.?000/.test(warnings[0]) && warnings[0].includes('qiime taxa collapse') && warnings[0].includes('qiime feature-table filter-features'), warnings[0]);
  const big = { name: 'enorme.biom', size: 2 ** 31, arrayBuffer() { throw new Error('no debería leerse'); } };
  const r = await ingestFile(big);
  check('.biom de 2 GB: se rechaza sin leerlo', r.results.length === 0 && r.warnings.length === 1 && r.warnings[0].includes('qiime'), r.warnings[0]);
}
{
  const { warnings } = await ingestFile(new File([bytes('mal-nan.biom')], 'mal-nan.biom'));
  check('valor no válido: el aviso dice en qué taxón y muestra', warnings[0].includes('«b»') && warnings[0].includes('«S1»'), warnings[0]);
}

console.log('\n--- 5. truncados y bytes cambiados al azar: ni excepción ni tabla incoherente ---');
{
  const coherent = (t) => typeof t.error === 'string' || (t.obsIds.length * t.sampleIds.length <= MAX_CELLS
    && t.row.length === t.values.length && t.col.length === t.values.length
    && t.row.every((r) => r < t.obsIds.length) && t.col.every((c) => c < t.sampleIds.length) && t.values.every((v) => v >= 0));
  for (const name of ['conteos.biom', 'conteos-v1.biom']) {
    const full = bytes(name);
    const good = JSON.stringify(dense(await parseBiom(full.slice().buffer)));
    let errors = 0, wrong = 0;
    for (let k = 0; k < 200; k++) {
      const t = await parseBiom(full.slice(0, Math.floor(full.length * k / 200)).buffer);
      if (t.error) errors++; else if (JSON.stringify(dense(t)) !== good) wrong++;
    }
    check(name + ' cortado en 200 puntos: error, o la tabla correcta si no faltaba nada de ella', wrong === 0 && errors > 0, `${errors} errores`);
  }
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let ok = true, errors = 0;
  for (const name of ['conteos.biom', 'ids-utf8.biom', 'conteos-v1.biom']) {
    const full = bytes(name);
    for (let k = 0; k < 1000; k++) {
      const b = full.slice();
      for (let j = 0; j < 3; j++) b[rnd(b.length)] = rnd(256);
      const t = await parseBiom(b.buffer);
      if (t.error) errors++;
      ok = ok && coherent(t);
    }
  }
  check('3.000 archivos con 3 bytes cambiados: siempre un error con clave o una tabla coherente', ok, `${errors} con error`);
}

if (failed) { console.error('\n❌ Algún test de BIOM falló.'); process.exit(1); }
console.log('\n✅ TODOS LOS TESTS DE BIOM PASARON.');
