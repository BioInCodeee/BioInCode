// Microbioma núcleo: taxones con abundancia relativa por encima de la detección
// en al menos una fracción de las muestras (o de las unidades). Descriptivo.
// Biblioteca pura, comprobada contra microbiome::core_members en tests/indval-r.mjs.

/** media de las filas que comparten clave, en el orden de aparición */
function meanBy(rel, keys) {
  const acc = new Map();
  keys.forEach((key, i) => {
    let a = acc.get(key);
    if (!a) acc.set(key, a = { n: 0, sum: new Float64Array(rel[i].length) });
    a.n++;
    for (let j = 0; j < a.sum.length; j++) a.sum[j] += rel[i][j];
  });
  return [...acc.values()].map((a) => Array.from(a.sum, (v) => v / a.n));
}

function prevalences(matrix, detection) {
  const nTaxa = matrix.length ? matrix[0].length : 0;
  return Array.from({ length: nTaxa }, (_, j) => matrix.reduce((c, row) => c + (row[j] > detection ? 1 : 0), 0) / matrix.length);
}

const members = (prev, min) => prev.flatMap((v, j) => (v > 0 && v >= min - 1e-9 ? [j] : []));

/**
 * @param {{rel:number[][], detection:number, prevalence:number,
 *          units?:string[]|null, groups?:(string|null)[]|null}} o
 *   con `units`, la prevalencia se cuenta por unidad (media de sus muestras)
 */
export function coreAnalysis(o) {
  const { rel, detection, units = null, groups = null } = o;
  const matrix = units ? meanBy(rel, units) : rel;
  const prevalence = prevalences(matrix, detection);
  const names = groups ? [...new Set(groups.filter(Boolean))].sort() : [];
  return {
    n: matrix.length, matrix, prevalence,
    core: members(prevalence, o.prevalence),
    groups: names.map((name) => {
      const idx = groups.flatMap((g, i) => (g === name ? [i] : []));
      const sub = idx.map((i) => rel[i]);
      const m = units ? meanBy(sub, idx.map((i) => units[i])) : sub;
      return { name, n: m.length, core: members(prevalences(m, detection), o.prevalence) };
    }),
  };
}

/** Nº de taxones del núcleo por [prevalencia][detección]. */
export function coreGrid(matrix, detections, prevalenceCuts) {
  const byDet = detections.map((d) => prevalences(matrix, d));
  return prevalenceCuts.map((p) => byDet.map((prev) => members(prev, p).length));
}
