// Del estado de la app a la entrada de LinDA (js/lib/linda.js): qué tablas
// sirven, a qué grupo va cada muestra, suma de réplicas técnicas por unidad
// biológica, columnas del diseño y avisos sobre el propio diseño.
//
// Devuelve claves, no textos: las traduce quien pinta (linda.err.*, linda.note.*).

import { matchSampleId } from './sampleMatch.js';
import { groupDesign } from './linda.js';
import { communityLevels, levelKeys } from './community.js';

const OTHER_RE = /^(others?|otros?|resto)$/i;
const REF_RE = /(^|[^\p{L}\p{N}])(control|ctrl|ctl|testigo|placebo|basal|baseline|inicial|initial|blank|untreated|t0)($|[^\p{L}\p{N}])/iu;

export const MIN_UNITS = 3;
export const MIN_TAXA = 50;       // por debajo, los autores desaconsejan LinDA (moda poco fiable)
export const DEPTH_RATIO = 1.35;

const naturally = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const cell = (row, col) => String(row[col] ?? '').trim();
// los metadatos de una hoja de cálculo en español traen «5,5»
const toNumber = (s) => Number(s.replace(/^(-?\d+),(\d+)$/, '$1.$2'));
const isNumber = (s) => s !== '' && Number.isFinite(toNumber(s));

/** Tablas taxón × muestra cargadas, las de conteos primero. */
export function countTables(state) {
  const out = [];
  const add = (o) => { o.isCounts = o.Y.length > 0 && o.Y.every((r) => r.every((v) => v >= 0 && Math.abs(v - Math.round(v)) < 1e-9)); out.push(o); };
  const num = (v) => { const s = String(v ?? '').trim(); return s !== '' ? Number(s) : NaN; };
  if (state.taxaCounts) {
    const { headers, rows, taxonKey = headers[0] } = state.taxaCounts;
    const samples = headers.filter((h) => h !== taxonKey);
    add({ id: 'counts', kind: 'counts', taxa: rows.map((r) => String(r[taxonKey]).trim()), samples, Y: rows.map((r) => samples.map((s) => num(r[s]))) });
  }
  const cl = communityLevels(state);
  if (cl) {
    levelKeys(cl).forEach((level) => {
      const { headers, rows } = cl.levels[level];
      const taxa = headers.filter((h, i) => i !== 0 && !OTHER_RE.test(String(h).trim()));
      add({ id: 'level:' + level, kind: 'level', level, taxa, samples: rows.map((r) => cell(r, headers[0])), Y: taxa.map((h) => rows.map((r) => num(r[h]))) });
    });
  }
  return out;
}

/**
 * Cómo se calculó una tabla de abundancia diferencial hecha en BioInCode, o
 * null si vino de un archivo. Puede llegar de una sesión importada: se leen
 * solo los campos esperados y con su tipo.
 */
export function lindaOrigin(table) {
  const o = table && table.origin;
  if (!o || typeof o !== 'object' || o.method !== 'linda') return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    level: String(o.level ?? ''), ref: String(o.ref ?? ''), groupCol: String(o.groupCol ?? ''), unitCol: String(o.unitCol || ''),
    adjust: (Array.isArray(o.adjust) ? o.adjust : []).map(String).join(', '),
    n: n(o.n), minPrev: n(o.minPrev), contrasts: n(o.contrasts), zeroMode: String(o.zeroMode ?? ''),
  };
}

/** El grupo cuyo nombre parece un control; si no hay, el primero. */
export function guessReference(levels) {
  return levels.find((l) => REF_RE.test(l)) ?? levels[0];
}

/** 'num' si todos los valores son números y hay más de dos distintos; si no, 'cat'. */
export function columnKind(meta, col) {
  const v = meta.rows.map((r) => cell(r, col)).filter(Boolean);
  return v.length && v.every(isNumber) && new Set(v).size > 2 ? 'num' : 'cat';
}

/** Valores de una columna presentes en las muestras de la tabla, en orden natural. */
export function groupLevels(table, meta, col) {
  const rowOf = metaRows(meta);
  return [...new Set(table.samples.map((s) => rowOf(s)).filter(Boolean).map((r) => cell(r, col)).filter(Boolean))].sort(naturally);
}

function metaRows(meta) {
  const byId = new Map(meta.rows.map((r) => [cell(r, meta.sampleIdKey), r]).filter(([id]) => id));
  const ids = [...byId.keys()];
  return (sid) => { const k = matchSampleId(ids, String(sid).trim()); return k == null ? null : byId.get(k); };
}

const dummies = (values) => [...new Set(values)].sort(naturally).slice(1).map((l) => values.map((v) => +(v === l)));

/** ¿Alguna columna de `cols` es combinación lineal de las de `base`? (Gram-Schmidt) */
function dependsOn(base, cols) {
  const Q = [];
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const independent = (col) => {
    let v = col.slice();
    for (let pass = 0; pass < 2; pass++) for (const q of Q) { const d = dot(v, q); v = v.map((x, i) => x - d * q[i]); }
    const norm = Math.sqrt(dot(v, v));
    if (norm < 1e-8 * Math.sqrt(dot(col, col) || 1)) return false;
    Q.push(v.map((x) => x / norm));
    return true;
  };
  base.forEach(independent);
  return cols.some((c) => !independent(c));
}

const fail = (error, params = {}) => ({ ok: false, error, params });

/**
 * @param {{ table:object, meta:object, groupCol:string, ref:string, covariates?:string[],
 *           blockCol?:string|null, unitCol?:string|null, minPrev?:number }} o
 */
export function buildLindaInput({ table, meta, groupCol, ref, covariates = [], blockCol = null, unitCol = null, minPrev = 0.1 }) {
  if (!table.isCounts) return fail('notCounts');
  const notes = [];

  // --- muestras con metadatos completos ---
  const rowOf = metaRows(meta);
  const needed = [groupCol, ...covariates, blockCol, unitCol].filter(Boolean);
  const kept = [], lost = [];
  table.samples.forEach((sid, j) => {
    const row = rowOf(sid);
    if (row && needed.every((c) => cell(row, c) !== '')) kept.push({ sid, j, row }); else lost.push(sid);
  });
  if (!kept.length) return fail('noOverlap');
  if (lost.length) notes.push({ key: 'dropped', params: { n: lost.length, list: lost.slice(0, 5).join(', ') + (lost.length > 5 ? '…' : '') } });

  // --- unidades: cada muestra, o la suma de sus réplicas técnicas ---
  const units = new Map();
  kept.forEach((k) => {
    const id = unitCol ? cell(k.row, unitCol) : k.sid;
    if (!units.has(id)) units.set(id, []);
    units.get(id).push(k);
  });
  const kinds = Object.fromEntries(covariates.map((c) => [c, columnKind(meta, c)]));
  const categorical = [groupCol, ...covariates.filter((c) => kinds[c] === 'cat'), blockCol].filter(Boolean);
  for (const [unit, list] of units) {
    const col = categorical.find((c) => new Set(list.map((k) => cell(k.row, c))).size > 1);
    if (col) return fail('unitMixed', { unit, col });
  }
  let names = [...units.keys()];
  const total = (row, u) => units.get(u).reduce((s, k) => s + row[k.j], 0);
  let Y = table.Y.map((row) => names.map((u) => total(row, u)));

  // --- unidades sin lecturas, taxones ausentes o raros ---
  const keepUnits = (mask) => { names = names.filter((_, j) => mask[j]); Y = Y.map((r) => r.filter((_, j) => mask[j])); };
  const emptied = [];
  const dropEmpty = () => {
    const mask = names.map((_, j) => Y.some((r) => r[j] > 0));
    names.forEach((u, j) => { if (!mask[j]) emptied.push(u); });
    if (mask.includes(false)) keepUnits(mask);
  };
  dropEmpty();
  const depth = Object.fromEntries(names.map((u, j) => [u, Y.reduce((s, r) => s + r[j], 0)]));
  const idx = Y.map((_, i) => i).filter((i) => { const hits = Y[i].filter((v) => v > 0).length; return hits > 0 && hits / names.length >= minPrev; });
  const taxa = idx.map((i) => table.taxa[i]);
  Y = idx.map((i) => Y[i]);
  dropEmpty();
  if (emptied.length) notes.push({ key: 'empty', params: { n: emptied.length, list: emptied.slice(0, 5).join(', ') + (emptied.length > 5 ? '…' : '') } });
  if (taxa.length < 2) return fail('noTaxa');

  // --- diseño ---
  const first = (u, col) => cell(units.get(u)[0].row, col);
  const groups = names.map((u) => first(u, groupCol));
  const present = [...new Set(groups)].sort(naturally);
  if (present.length < 2) return fail('twoGroups', { col: groupCol });
  if (!present.includes(ref)) return fail('noRef', { ref });
  const levels = [ref, ...present.filter((l) => l !== ref)];
  const terms = [];
  const covData = []; // valores sin transformar, para el script de R
  for (const col of covariates) {
    let cols;
    if (kinds[col] === 'num') {
      const v = names.map((u) => { const l = units.get(u); return l.reduce((s, k) => s + toNumber(cell(k.row, col)), 0) / l.length; });
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1));
      cols = sd > 0 ? [v.map((x) => (x - m) / sd)] : [];
      covData.push({ name: col, type: 'num', values: v });
    } else {
      const v = names.map((u) => first(u, col));
      cols = dummies(v);
      covData.push({ name: col, type: 'cat', values: v });
    }
    if (!cols.length) return fail('constant', { col });
    terms.push({ col, cols });
  }
  const blocks = blockCol ? names.map((u) => first(u, blockCol)) : null;
  if (blocks) {
    const cols = dummies(blocks);
    if (!cols.length) return fail('constant', { col: blockCol });
    terms.push({ col: blockCol, cols });
  }

  // términos que no se pueden separar entre sí: se dice cuáles
  const design = groupDesign(groups, levels, ref);
  const before = [{ col: groupCol, cols: design.groupCols.map((k) => design.X.map((r) => r[k])) }];
  const one = names.map(() => 1);
  for (const term of terms) {
    if (dependsOn([one, ...before.flatMap((b) => b.cols)], term.cols)) {
      const culprit = before.find((b) => dependsOn([one, ...b.cols], term.cols));
      return fail('confounded', { a: term.col, b: culprit ? culprit.col : before.map((b) => b.col).join(' + ') });
    }
    before.push(term);
  }
  const p = levels.length + terms.reduce((s, x) => s + x.cols.length, 0);
  if (names.length - p < 1) return fail('noReplicates', { n: names.length, p });

  // --- avisos ---
  const size = Object.fromEntries(levels.map((l) => [l, groups.filter((g) => g === l).length]));
  const small = levels.filter((l) => size[l] < MIN_UNITS);
  if (small.length) notes.push({ key: 'fewUnits', params: { list: small.map((l) => l + ' (' + size[l] + ')').join(', '), min: MIN_UNITS } });
  if (taxa.length < MIN_TAXA) notes.push({ key: 'fewTaxa', params: { n: taxa.length, min: MIN_TAXA } });
  const meanDepth = levels.map((l) => names.reduce((s, u, j) => s + (groups[j] === l ? depth[u] : 0), 0) / size[l]);
  const hi = meanDepth.indexOf(Math.max(...meanDepth)), lo = meanDepth.indexOf(Math.min(...meanDepth));
  const ratio = meanDepth[hi] / meanDepth[lo];
  if (ratio > DEPTH_RATIO) notes.push({ key: 'depth', params: { ratio, hi: levels[hi], lo: levels[lo] } });

  return {
    ok: true, Y, taxa, units: names, groups, levels, ref, blocks, sizes: size, notes,
    extra: terms.flatMap((x) => x.cols), extraNames: terms.map((x) => x.col), covData,
  };
}
