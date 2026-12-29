// De dónde salen las distancias que enseña Diversidad beta: de las matrices que
// se subieron o de la tabla de conteos. Lo subido manda; el usuario puede pasar
// a lo calculado (p. ej. después de limpiar la tabla). Nada de esto se guarda en
// `state` ni en la sesión: se vuelve a calcular.
//
// Biblioteca sin DOM.

import { state } from '../state.js';
import { countTables } from './lindaData.js';
import { blankMask } from './blanks.js';
import { sampleTotals, defaultDepth, depthOptions, BETA_METRICS } from './betaDistances.js';

/** Opciones elegidas en la página; `depth: null` = la de por defecto. */
export const betaOpt = { source: 'auto', metric: BETA_METRICS[0], norm: 'rarefy', depth: null, rank: 'counts', blanks: false };

const isCounts = new WeakMap(); // tabla → ¿son todos enteros?
let memo = null; // { src: [taxaCounts, taxonomy, taxaBarplot, metadata], tables, blank }

/** Tablas de conteos utilizables: la cargada y, si se puede sumar, el género. */
function usable() {
  const src = [state.taxaCounts, state.taxonomy, state.taxaBarplot, state.metadata];
  if (memo && memo.src.every((x, i) => x === src[i])) return memo;
  let tables = [];
  if (state.taxaCounts) {
    // sin el barplot subido: el género tiene que salir de los mismos conteos
    tables = countTables({ taxaCounts: state.taxaCounts, taxonomy: state.taxonomy, taxaBarplot: null })
      .filter((x) => x.isCounts && x.samples.length >= 3 && (x.kind === 'counts' || x.level === '6'));
    if (!tables.some((x) => x.kind === 'counts')) tables = [];
  }
  const blank = tables.length ? blankMask(state.metadata, tables[0].samples) : [];
  if (memo && memo.src[0] !== src[0]) betaOpt.depth = null; // otra tabla: la profundidad elegida ya no vale
  memo = { src, tables, blank };
  return memo;
}

/** ¿Se puede calcular la beta desde los conteos? Barato: no suma niveles. */
export function hasBetaCounts(src = state) {
  const tc = src.taxaCounts;
  if (!tc || !tc.rows.length || tc.headers.length < 4) return false;
  if (!isCounts.has(tc)) {
    const key = tc.taxonKey || tc.headers[0];
    const cols = tc.headers.filter((h) => h !== key);
    isCounts.set(tc, tc.rows.every((r) => cols.every((c) => { const s = String(r[c] ?? '').trim(); const v = Number(s); return s !== '' && v >= 0 && Number.isInteger(v); })));
  }
  return isCounts.get(tc);
}

/** true si la página debe enseñar lo calculado desde los conteos */
export function usingCounts() {
  if (!usable().tables.length) return false;
  return betaOpt.source === 'counts' || !(state.betaDiversity || state.ordination);
}

/** Tabla, muestras excluidas y profundidades para las opciones actuales. */
export function betaInput() {
  const { tables, blank } = usable();
  if (!tables.length) return null;
  const table = tables.find((x) => (betaOpt.rank === '6' ? x.level === '6' : x.kind === 'counts')) || tables[0];
  const excluded = betaOpt.blanks ? table.samples.map(() => false) : blank;
  const totals = sampleTotals(table.Y, table.samples.length);
  const min = defaultDepth(totals, excluded);
  const maxDepth = Math.max(1, ...totals.filter((_, j) => !excluded[j])); // un blanco con más lecturas no cuenta
  const depth = Math.max(1, Math.min(betaOpt.depth || min, maxDepth));
  return {
    table, excluded, totals, depth, maxDepth, defaultDepth: min, options: depthOptions(totals, excluded),
    blankNames: table.samples.filter((_, j) => blank[j]), hasGenus: tables.some((x) => x.level === '6'),
    key: [betaOpt.metric, betaOpt.metric === 'Aitchison' ? '' : betaOpt.norm, betaOpt.metric !== 'Aitchison' && betaOpt.norm === 'rarefy' ? depth : '', table.id, excluded.map(Number).join('')].join('|'),
  };
}

// Último resultado: { src, key, res }. Sirve para volver a la página sin recalcular
// y para que «Métodos» cuente lo que se calculó de verdad.
let last = null;
const same = (src) => src[0] === state.taxaCounts && src[1] === state.taxonomy;
export const cachedBeta = (key) => (last && last.key === key && same(last.src) ? last.res : null);
export function rememberBeta(key, res, info) { last = { src: [state.taxaCounts, state.taxonomy], key, res, info }; }

/** Lo que se calculó por última vez, para «Métodos»; nada si los datos, los blancos o las opciones ya son otros. */
export function betaUsed() {
  return last && last.res.dist.ok && same(last.src) && usingCounts() && last.key === betaInput().key ? last.info : null;
}
