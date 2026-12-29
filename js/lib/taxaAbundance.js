// Abundancia relativa por muestra a partir de lo que ya haya cargado el
// usuario (barplot, niveles derivados de la tabla de conteos, o taxaCounts) — extraído de correlogram.js para que
// otros módulos (differentialAbundance.js) puedan cruzar un taxón contra su
// abundancia real sin duplicar esta lógica.

import { state } from '../state.js';
import { communityLevels, levelKeys } from './community.js';

const OTHER_RE = /^(others?|otros?|resto)$/i;

/**
 * @returns {{ bySample: Object.<string, Map<string, number>>, ranked: string[] } | null}
 *   `bySample[taxonName]` es un Map muestra→abundancia relativa (%). `ranked`
 *   son los nombres de taxón ordenados de mayor a menor abundancia media.
 *   `null` si no hay ni taxaBarplot ni taxaCounts cargados.
 */
export function taxaRelativeAbundance() {
  // preferimos taxaBarplot (ya es por muestra); si no, taxaCounts (taxón × muestra)
  return fromBarplot() || fromCounts();
}

/**
 * La tabla más completa que haya para la red: si los conteos traen los mismos
 * taxones que el barplot y alguno más (el barplot suele venir recortado a los más
 * abundantes), se usan los conteos. Con nombres distintos (otro nivel, ASV) se
 * queda el barplot. Mismo formato que taxaRelativeAbundance().
 */
export function fullestAbundance() {
  const bar = fromBarplot(), counts = fromCounts();
  if (!bar || !counts) return bar || counts;
  // niveles derivados de los propios conteos: ya traen todos los taxones del nivel
  const cl = communityLevels();
  if (cl && cl.derived) return bar;
  const same = bar.ranked.every((taxon) => counts.bySample[taxon]);
  return same && counts.ranked.length > bar.ranked.length ? counts : bar;
}

function fromBarplot() {
  const cl = communityLevels();
  if (cl) {
    const levels = levelKeys(cl);
    if (!levels.length) return null;
    // subido: el nivel más profundo. Derivado: el género (6) si existe, porque la
    // especie suele estar vacía y partiría cada género en trozos sin nombre.
    const table = cl.levels[cl.derived && levels.includes('6') ? '6' : levels[levels.length - 1]];
    const sampleKey = table.headers[0];
    const taxonCols = table.headers.filter((h, i) => i !== 0 && !OTHER_RE.test(String(h).trim()));
    const otherCols = table.headers.filter((h, i) => i !== 0 && OTHER_RE.test(String(h).trim()));
    const bySample = {};
    taxonCols.forEach((tx) => { bySample[tx] = new Map(); });
    const meanAcc = {};
    taxonCols.forEach((tx) => { meanAcc[tx] = 0; });
    table.rows.forEach((r) => {
      const sid = String(r[sampleKey]).trim();
      const rowSum = taxonCols.concat(otherCols).reduce((a, h) => a + (parseFloat(r[h]) || 0), 0);
      if (rowSum <= 0) return;
      taxonCols.forEach((tx) => {
        const rel = (parseFloat(r[tx]) || 0) / rowSum * 100;
        bySample[tx].set(sid, rel);
        meanAcc[tx] += rel / table.rows.length;
      });
    });
    return { bySample, ranked: taxonCols.slice().sort((a, b) => meanAcc[b] - meanAcc[a]) };
  }
  return null;
}

function fromCounts() {
  if (state.taxaCounts) {
    const tc = state.taxaCounts;
    const taxonKey = tc.taxonKey || tc.headers[0];
    const sampleCols = tc.headers.filter((h) => h !== taxonKey);
    const totals = {};
    sampleCols.forEach((s) => { totals[s] = tc.rows.reduce((a, r) => a + (parseFloat(r[s]) || 0), 0); });
    const bySample = {}; const meanAcc = {};
    tc.rows.forEach((r) => {
      const taxon = String(r[taxonKey]).trim();
      bySample[taxon] = new Map(); meanAcc[taxon] = 0;
      sampleCols.forEach((s) => {
        if (!(totals[s] > 0)) return;
        const rel = (parseFloat(r[s]) || 0) / totals[s] * 100;
        bySample[taxon].set(s, rel);
        meanAcc[taxon] += rel / sampleCols.length;
      });
    });
    return { bySample, ranked: Object.keys(meanAcc).sort((a, b) => meanAcc[b] - meanAcc[a]) };
  }

  return null;
}
