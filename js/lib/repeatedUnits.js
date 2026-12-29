// ¿Hay una columna que parezca la unidad de muestreo (pila, planta, animal) con
// varias muestras cada una y un solo grupo? Si la hay, los tests que cuentan
// cada muestra como réplica independiente dan p demasiado bajos. Solo sugiere:
// quien sabe si son unidades de muestreo es quien diseñó el experimento.
//
// Biblioteca pura: recibe los metadatos y los ids de muestra del análisis.

import { matchSampleId } from './sampleMatch.js';

const UNIT_RE = /(^|[^\p{L}])(pilas?|piles?|plantas?|plants?|animal(es)?|sujetos?|subjects?|individuos?|individuals?|pacientes?|patients?|hosts?|hu[eé]sped|bloques?|blocks?|parcelas?|plots?|macetas?|pots?|reactor(es)?|tanques?|tanks?|jaulas?|cages?|unidad(es)?|units?|donantes?|donors?)(?=$|[^\p{L}])/iu;
const REP_RE = /(^|[^\p{L}])(r[eé]plica[s]?|replicates?|repetici[oó]n(es)?|reps?|id)(?=$|[^\p{L}])/iu;
const SKIP = new Set(['', 'na', 'nan', 'n/a']);
const val = (r, c) => { const v = String(r[c] ?? '').trim(); return SKIP.has(v.toLowerCase()) ? '' : v; };

/**
 * Una fila por unidad: la media de sus muestras (en R, aggregate(valor ~ unidad
 * + grupo, FUN = mean)). Las muestras sin valor en la columna quedan fuera.
 *
 * @param {{sampleId:string, group:string, value:number}[]} rows
 * @returns {{rows:{sampleId:string, group:string, value:number, n:number}[],
 *            used:Object[], dropped:string[]}} en `rows`, sampleId es la unidad;
 *          `used` son las muestras que entran, con su `unit`
 */
export function summarizeByUnit(rows, meta, unitCol) {
  const byId = new Map(meta.rows.map((r) => [String(r[meta.sampleIdKey] ?? '').trim(), r]));
  const ids = [...byId.keys()].filter(Boolean);
  const used = [], dropped = [], units = new Map();
  rows.forEach((r) => {
    const key = matchSampleId(ids, r.sampleId);
    const unit = key == null ? '' : val(byId.get(key), unitCol);
    if (!unit) { dropped.push(r.sampleId); return; }
    used.push({ ...r, unit });
    const k = JSON.stringify([r.group, unit]);
    if (!units.has(k)) units.set(k, { sampleId: unit, group: r.group, sum: 0, n: 0 });
    const u = units.get(k);
    u.sum += r.value; u.n++;
  });
  // a 12 cifras: medias iguales en aritmética exacta tienen que empatar en los
  // rangos, y la suma en coma flotante las separa según el orden
  return { rows: [...units.values()].map((u) => ({ sampleId: u.sampleId, group: u.group, value: Number((u.sum / u.n).toPrecision(12)), n: u.n })), used, dropped };
}

/**
 * @param {{headers:string[], rows:Object[], sampleIdKey:string}|null} meta
 * @param {string} groupCol
 * @param {string[]} sampleIds muestras que entran en el test
 * @returns {string|null} nombre de la columna, o null
 */
export function repeatedUnitColumn(meta, groupCol, sampleIds) {
  if (!meta || !groupCol || !Array.isArray(meta.headers)) return null;
  const byId = new Map(meta.rows.map((r) => [String(r[meta.sampleIdKey] ?? '').trim(), r]));
  const ids = [...byId.keys()].filter(Boolean);
  const rows = sampleIds.map((s) => matchSampleId(ids, s)).filter((k) => k != null).map((k) => byId.get(k)).filter((r) => val(r, groupCol));
  if (rows.length < 4) return null;
  const nGroups = new Set(rows.map((r) => val(r, groupCol))).size;
  if (nGroups < 2) return null;
  const others = meta.headers.filter((h) => h !== meta.sampleIdKey && h !== groupCol);

  const found = others.filter((c) => {
    const use = rows.filter((r) => val(r, c));
    if (use.length < rows.length * 0.8) return false;
    if (use.some((r) => /^-?\d+[.,]\d+$/.test(val(r, c)))) return false; // medidas, no etiquetas
    const levels = new Map();
    use.forEach((r) => { const k = val(r, c); if (!levels.has(k)) levels.set(k, []); levels.get(k).push(r); });
    if (levels.size <= nGroups || levels.size >= use.length) return false;
    if ([...levels.values()].some((g) => new Set(g.map((r) => val(r, groupCol))).size > 1)) return false;
    const repeated = [...levels.values()].filter((g) => g.length > 1).reduce((s, g) => s + g.length, 0);
    if (repeated < use.length / 2) return false;
    if (UNIT_RE.test(c)) return true;
    // «tratamiento_día» también tiene varias muestras por valor, pero sale de
    // combinar otras columnas del diseño: esa no es una unidad de muestreo
    const design = [groupCol, ...others.filter((h) => h !== c && !REP_RE.test(h) && !UNIT_RE.test(h))];
    const combo = new Map();
    return use.some((r) => {
      const k = JSON.stringify(design.map((h) => val(r, h)));
      if (!combo.has(k)) { combo.set(k, val(r, c)); return false; }
      return combo.get(k) !== val(r, c);
    });
  });
  return found.find((c) => UNIT_RE.test(c)) ?? found[0] ?? null;
}
