// Lector de tablas BIOM: la 2.1 (HDF5, lo que lleva dentro un table.qza) y la
// 1.0 (JSON). El HDF5 lo abre jsfive (js/vendor/jsfive), que solo se descarga
// cuando llega un archivo de ese tipo.
//
// Nada de lo que dice el archivo se da por bueno: jsfive no comprueba casi nada,
// así que aquí se valida todo antes de construir la tabla. Los errores salen
// como clave de i18n con sus parámetros, y los traduce quien pinta.

/** Celdas (taxones × muestras) que se abren como mucho. La app guarda la tabla
 *  entera, con sus ceros, a unos 25 bytes por celda. Medido en Chrome: con 10
 *  millones, 250 MB, 0,5 s de página bloqueada y una sesión guardada de 290 MB;
 *  con 25 millones, 620 MB y guardar la sesión falla (pasa del texto más largo
 *  que admite el navegador). */
export const MAX_CELLS = 10_000_000;

/** Nombre de la columna de taxones en las tablas que salen de un BIOM. */
export const FEATURE_KEY = 'Feature ID';

const TIMEOUT_MS = 30_000;
const HDF5_SIGNATURE = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];

class BiomError extends Error {
  constructor(key, params = {}) { super('ingest.' + key); this.params = params; }
}
const fail = (key, params) => { throw new BiomError(key, params); };

/** Dimensiones declaradas: se miran antes de leer ningún dato. */
function checkShape(shape, rows, cols) {
  if (!shape || shape[0] !== rows || shape[1] !== cols) fail('biomInconsistent');
  if (rows * cols > MAX_CELLS) fail('biomTooManyCells', { rows, cols, cells: rows * cols, max: MAX_CELLS });
  if (rows * cols === 0) fail('biomEmpty');
}

function cleanIds(ids) {
  const seen = new Set();
  return Array.from(ids, (raw) => {
    // el texto de longitud fija de HDF5 llega relleno con caracteres nulos
    const id = typeof raw === 'string' ? raw.replace(/\0+$/, '').trim() : '';
    // las muestras son claves de objeto: `__proto__` se perdería sin dar error
    if (!id || id === '__proto__' || id === FEATURE_KEY) fail('biomBadId');
    if (seen.has(id)) fail('biomDuplicateId', { id });
    seen.add(id);
    return id;
  });
}

/** Valida y devuelve { obsIds, sampleIds, row, col, values, taxonomy, taxonomyLost }.
 *  Las celdas van como tripletas; si una se repite, se suma (igual que en scipy). */
function buildTable({ obs, samples, row, col, data, taxonomy }) {
  const obsIds = cleanIds(obs);
  const sampleIds = cleanIds(samples);
  const inside = (i, n) => Number.isInteger(i) && i >= 0 && i < n;
  let any = false;
  for (let k = 0; k < data.length; k++) {
    if (!inside(row[k], obsIds.length) || !inside(col[k], sampleIds.length)) fail('biomInconsistent');
    if (!Number.isFinite(data[k]) || data[k] < 0) fail('biomBadValue', { taxon: obsIds[row[k]], sample: sampleIds[col[k]] });
    if (data[k] > 0) any = true;
  }
  if (!any) fail('biomEmpty');
  const taxonomyLost = taxonomy === undefined;
  return {
    obsIds, sampleIds,
    row: Uint32Array.from(row), col: Uint32Array.from(col), values: Float64Array.from(data),
    taxonomy: taxonomyLost || !taxonomy.some(Boolean) ? null : taxonomy,
    taxonomyLost,
  };
}

const lineage = (levels) => levels.map((l) => String(l ?? '').replace(/\0+$/, '').trim()).filter(Boolean).join('; ');

/** Linaje de cada taxón; [] si la tabla no trae, undefined si no se puede leer. */
function hdf5Taxonomy(observation, nObs) {
  if (!observation.keys.includes('metadata')) return [];
  try {
    const metadata = observation.get('metadata');
    if (!metadata.keys.includes('taxonomy')) return [];
    const dataset = metadata.get('taxonomy');
    const [n, levels = 1] = dataset.shape;
    if (n !== nObs || n * levels > MAX_CELLS) return undefined;
    const cells = dataset.value;
    return Array.from({ length: n }, (_, i) => lineage(cells.slice(i * levels, (i + 1) * levels)));
  } catch (e) {
    return undefined;
  }
}

async function readHdf5(buffer) {
  const { File } = await import('../vendor/jsfive/index.js').catch(() => fail('biomNoReader'));
  const file = new File(buffer);
  const obs = file.get('observation/ids');
  const samples = file.get('sample/ids');
  const [nObs] = obs.shape;
  checkShape(file.attrs.shape, nObs, samples.shape[0]);

  const [data, indices, indptr] = ['data', 'indices', 'indptr'].map((k) => file.get('observation/matrix/' + k));
  const [nnz] = data.shape;
  if (indices.shape[0] !== nnz || indptr.shape[0] !== nObs + 1 || nnz > MAX_CELLS) fail('biomInconsistent');
  const start = indptr.value;
  if (start[0] !== 0 || start[nObs] !== nnz) fail('biomInconsistent');
  const row = new Uint32Array(nnz);
  for (let i = 0; i < nObs; i++) {
    if (!(start[i] <= start[i + 1])) fail('biomInconsistent');
    row.fill(i, start[i], start[i + 1]);
  }
  return buildTable({
    obs: obs.value, samples: samples.value, row, col: indices.value, data: data.value,
    taxonomy: hdf5Taxonomy(file.get('observation'), nObs),
  });
}

function readJson(buffer) {
  const j = JSON.parse(new TextDecoder().decode(buffer));
  if (![j.rows, j.columns, j.data].every(Array.isArray) || !['sparse', 'dense'].includes(j.matrix_type)) fail('biomUnreadable');
  checkShape(j.shape, j.rows.length, j.columns.length);
  const row = [], col = [], data = [];
  const add = (r, c, v) => { row.push(r); col.push(c); data.push(v); };
  if (j.matrix_type === 'dense') {
    if (j.data.length !== j.rows.length || !j.data.every((r) => Array.isArray(r) && r.length === j.columns.length)) fail('biomInconsistent');
    j.data.forEach((values, r) => values.forEach((v, c) => { if (v !== 0) add(r, c, v); }));
  } else {
    if (j.data.length > j.rows.length * j.columns.length) fail('biomInconsistent');
    j.data.forEach((cell) => (Array.isArray(cell) ? add(...cell) : fail('biomInconsistent')));
  }
  const taxonomy = j.rows.map((r) => r?.metadata?.taxonomy ?? '').map((x) => (Array.isArray(x) ? lineage(x) : lineage([x])));
  return buildTable({ obs: j.rows.map((r) => r?.id), samples: j.columns.map((c) => c?.id), row, col, data, taxonomy });
}

/**
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{ obsIds:string[], sampleIds:string[], row:Uint32Array, col:Uint32Array, values:Float64Array,
 *   taxonomy:string[]|null, taxonomyLost:boolean } | { error:string, params:object }>}
 *   Nunca rechaza: lo que no se puede leer vuelve como `error`.
 */
export async function parseBiom(buffer) {
  try {
    const head = new Uint8Array(buffer).subarray(0, HDF5_SIGNATURE.length);
    const isHdf5 = HDF5_SIGNATURE.every((b, i) => head[i] === b);
    return isHdf5 ? await readHdf5(buffer) : readJson(buffer);
  } catch (e) {
    // jsfive lanza cadenas sueltas y RangeError: para el usuario son lo mismo
    return e instanceof BiomError ? { error: e.message, params: e.params } : { error: 'ingest.biomUnreadable', params: {} };
  }
}

/**
 * parseBiom() en un worker con tiempo límite. No es por velocidad: un HDF5
 * manipulado puede meter a jsfive en un bucle de horas, y un bucle solo se puede
 * cortar desde fuera. `buffer` se transfiere y deja de ser utilizable.
 */
export function readBiom(buffer, timeoutMs = TIMEOUT_MS) {
  if (typeof Worker === 'undefined') return parseBiom(buffer);
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../workers/biomWorker.js', import.meta.url), { type: 'module' });
    const finish = (result) => { clearTimeout(timer); worker.terminate(); resolve(result); };
    const timer = setTimeout(() => finish({ error: 'ingest.biomTooSlow', params: { s: timeoutMs / 1000 } }), timeoutMs);
    worker.onmessage = (ev) => finish(ev.data);
    worker.onerror = () => finish({ error: 'ingest.biomNoReader', params: {} });
    worker.postMessage(buffer, [buffer]);
  });
}
