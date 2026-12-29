// Niveles taxonómicos derivados de la tabla de conteos y la taxonomía.
//
// Quien sale de DADA2 tiene table.qza + taxonomy.qza + metadatos, no el
// taxa-bar-plots.qzv. collapseLevels() suma los ASV con el mismo linaje a cada
// rango con el criterio de `qiime taxa collapse` y devuelve la MISMA forma que
// state.taxaBarplot.levels. communityLevels() es lo que leen los módulos: lo
// que el usuario sube manda siempre; si no hay barplot, se usa lo derivado.
//
// Biblioteca sin DOM. No escribe en `state` ni en la sesión.

import { state } from '../state.js';

const MAX_LEVELS = 15;            // tope de seguridad ante linajes absurdos
const SAMPLE_KEY = 'index';       // cabecera de la 1.ª columna en un barplot de QIIME2
export const UNASSIGNED = 'Unassigned';

const norm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const split = (s) => String(s ?? '').split(';').map((p) => p.trim());
const hasLineage = (name) => String(name ?? '').includes(';');

/** Columnas de id y de linaje en una taxonomía de QIIME2 (Feature ID, Taxon). */
function taxonomyColumns(taxonomy) {
  const h = taxonomy && Array.isArray(taxonomy.headers) ? taxonomy.headers : [];
  const idCol = h.find((x) => ['featureid', 'id', 'asv', 'otuid', 'otu'].includes(norm(x))) ?? h[0];
  const taxCol = h.find((x) => ['taxon', 'taxonomy'].includes(norm(x)));
  return idCol != null && taxCol != null ? { idCol, taxCol } : null;
}

/** Rellena con `__` hasta `level` y recorta, como `qiime taxa collapse`. */
function lineageAtLevel(parts, level) {
  const out = parts.slice(0, level);
  while (out.length < level) out.push('__');
  return out.join(';');
}

/**
 * Suma los ASV con el mismo linaje a cada nivel.
 *
 * @param {{headers:string[], rows:Object[], taxonKey?:string}|null} taxaCounts  taxón × muestra
 * @param {{headers:string[], rows:Object[]}|null} taxonomy  Feature ID + Taxon
 * @returns {{levels:Object, unmatched:number, total:number, fromNames:boolean}|null}
 *   `levels[n] = {headers, rows}` con muestras en filas y CONTEOS (no porcentajes);
 *   los niveles se calculan al pedirlos. `null` si no hay linajes de ninguna fuente.
 */
export function collapseLevels(taxaCounts, taxonomy) {
  if (!taxaCounts || !Array.isArray(taxaCounts.rows) || !Array.isArray(taxaCounts.headers)) return null;
  const taxonKey = taxaCounts.taxonKey || taxaCounts.headers[0];
  const samples = taxaCounts.headers.filter((h) => h !== taxonKey);
  const names = taxaCounts.rows.map((r) => String(r[taxonKey] ?? '').trim());
  const total = names.length;
  if (!total || !samples.length) return null;

  // 1) linaje de cada ASV: el propio nombre si ya es un linaje, si no la taxonomía
  const nameIsLineage = names.filter(hasLineage).length >= total / 2;
  let lineages;
  let unmatched = 0;
  if (nameIsLineage) {
    lineages = names.map(split);
  } else {
    const cols = taxonomyColumns(taxonomy);
    if (!cols) return null;
    const byId = new Map();
    taxonomy.rows.forEach((r) => {
      const id = String(r[cols.idCol] ?? '').trim();
      if (id && !byId.has(id)) byId.set(id, String(r[cols.taxCol] ?? '').trim());
    });
    lineages = names.map((n) => {
      if (!byId.has(n)) { unmatched++; return [UNASSIGNED]; }
      const tx = byId.get(n);
      return tx === '' ? [UNASSIGNED] : split(tx);
    });
  }

  // rangos que existen en la taxonomía (los no asignados no cuentan)
  let maxLevel = 1;
  lineages.forEach((p) => { if (p.length > maxLevel && !(p.length === 1 && p[0] === UNASSIGNED)) maxLevel = Math.min(p.length, MAX_LEVELS); });

  // 2) matriz de conteos, una sola vez
  const nS = samples.length;
  const Y = taxaCounts.rows.map((r) => {
    const row = new Float64Array(nS);
    for (let j = 0; j < nS; j++) { const v = parseFloat(r[samples[j]]); row[j] = Number.isFinite(v) ? v : 0; }
    return row;
  });

  // 3) un nivel: suma por cadena, columnas en orden alfabético estable
  const build = (level) => {
    const idx = new Map();
    const sums = [];
    const labels = [];
    for (let i = 0; i < total; i++) {
      const key = lineageAtLevel(lineages[i], level);
      let k = idx.get(key);
      if (k === undefined) { k = labels.length; idx.set(key, k); labels.push(key); sums.push(new Float64Array(nS)); }
      const acc = sums[k], y = Y[i];
      for (let j = 0; j < nS; j++) acc[j] += y[j];
    }
    const order = labels.map((_, k) => k).sort((a, b) => (labels[a] < labels[b] ? -1 : labels[a] > labels[b] ? 1 : 0));
    const headers = [SAMPLE_KEY, ...order.map((k) => labels[k])];
    const rows = samples.map((s, j) => {
      const o = { [SAMPLE_KEY]: s };
      order.forEach((k) => { o[labels[k]] = sums[k][j]; });
      return o;
    });
    return { headers, rows };
  };

  const levels = {};
  for (let n = 1; n <= maxLevel; n++) {
    let cached = null;
    Object.defineProperty(levels, String(n), { enumerable: true, get: () => (cached || (cached = build(n))) });
  }
  return { levels, unmatched, total, fromNames: nameIsLineage };
}

// Memoria por identidad de los dos huecos: se recalcula si cambia cualquiera.
const memo = new WeakMap(); // taxaCounts -> { taxonomy, value }

/**
 * Lo que los módulos leen en lugar de `state.taxaBarplot`: el barplot subido si
 * lo hay; si no, los niveles derivados de la tabla de conteos y la taxonomía
 * `{ sourceFileId, levels, derived: true, unmatched, total, fromNames }`; si no, null.
 */
export function communityLevels(src = state) {
  if (src.taxaBarplot) return src.taxaBarplot;
  const tc = src.taxaCounts;
  if (!tc) return null;
  const tx = src.taxonomy || null;
  const hit = memo.get(tc);
  if (hit && hit.taxonomy === tx) return hit.value;
  const c = collapseLevels(tc, tx);
  const value = c ? { sourceFileId: tc.sourceFileId, levels: c.levels, derived: true, unmatched: c.unmatched, total: c.total, fromNames: c.fromNames } : null;
  memo.set(tc, { taxonomy: tx, value });
  return value;
}

/** ¿Hay niveles (subidos o derivados)? Para el estado vacío de la barra lateral. */
export function hasCommunityLevels(src = state) {
  const c = communityLevels(src);
  return !!(c && c.levels && Object.keys(c.levels).length);
}

/** Niveles ordenados de menor a mayor. */
export function levelKeys(c) {
  return c && c.levels ? Object.keys(c.levels).sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(b)) : [];
}
