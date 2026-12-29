// Qué muestras parecen blancos (controles negativos), por los metadatos o por el
// nombre. Lo usan «Controles y limpieza» y la beta desde conteos.

import { matchSampleId } from './sampleMatch.js';

const cell = (row, col) => String(row[col] ?? '').trim();

// Solo estas palabras (con cifras detrás): «control» a secas suele ser el tratamiento testigo.
export const BLANK_RE = /(^|[^\p{L}])(blank|blanco|ntc|neg|negative|negativo|no[\s_-]?template|extraction[\s_-]?control|pcr[\s_-]?control)(?=$|[^\p{L}])/iu;

/** id de muestra → fila de metadatos, con ids que pueden llevar sufijo */
export function metaLookup(meta, samples) {
  if (!meta) return () => null;
  const byId = new Map(meta.rows.map((r) => [cell(r, meta.sampleIdKey), r]).filter(([id]) => id));
  const ids = [...byId.keys()];
  return (sid) => { const k = matchSampleId(ids, String(sid).trim()); return k == null ? null : byId.get(k); };
}

// «negativo» en una columna que también dice «positivo» es un resultado clínico, no un blanco
const POSITIVE_RE = /^(pos|positive|positivo|\+)$/i;
// «PCR neg» y «PCR pos», «Gram negativo» y «Gram positivo»: si todo es una cosa o la otra, tampoco
const POSITIVE_WORD = /(^|[^\p{L}])(pos|positive|positivo)(?=$|[^\p{L}])/iu;
const isResult = (vals) => vals.some((v) => POSITIVE_RE.test(v)) ||
  (vals.some((v) => POSITIVE_WORD.test(v)) && vals.every((v) => POSITIVE_WORD.test(v) || BLANK_RE.test(v)));

/** Columna de metadatos con valores de blanco y esos valores; si no hay, los nombres de muestra. */
export function guessControls(meta, samples) {
  if (meta) {
    const rowOf = metaLookup(meta, samples);
    const cols = meta.headers.filter((h) => h !== meta.sampleIdKey);
    for (const col of cols) {
      const vals = [...new Set(samples.map((s) => { const r = rowOf(s); return r ? cell(r, col) : ''; }).filter(Boolean))];
      const hits = vals.filter((v) => BLANK_RE.test(v));
      if (hits.length && hits.length < vals.length && !isResult(vals)) return { mode: 'column', col, values: new Set(hits), names: new Set() };
    }
  }
  const names = new Set(isResult(samples) ? [] : samples.filter((s) => BLANK_RE.test(s)));
  return { mode: names.size || !meta ? 'manual' : 'column', col: null, values: new Set(), names };
}

/** Un booleano por muestra: ¿parece un blanco? */
export function blankMask(meta, samples) {
  const g = guessControls(meta, samples);
  if (g.col == null) return samples.map((s) => g.names.has(s));
  const rowOf = metaLookup(meta, samples);
  return samples.map((s) => { const r = rowOf(s); return !!r && g.values.has(cell(r, g.col)); });
}
