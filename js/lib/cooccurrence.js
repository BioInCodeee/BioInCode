// cooccurrence.js — cálculo de la red de co-ocurrencia: escala de los taxones y
// valores p corregidos. Sin DOM.
//
// Los porcentajes de una muestra suman 100: si un taxón domina, los demás bajan
// a la vez y parecen relacionados. La escala CLR compara cada taxón con la media
// de logaritmos de su muestra y quita ese efecto.
//
// Se usa la variante «modificada» (mclr; Yoon, Gaynanova y Müller 2019, Frontiers
// in Genetics 10:516): la media se hace solo con los taxones observados en esa
// muestra (lo mismo que vegan::decostand(method = "rclr")) y los ceros quedan
// empatados por debajo del valor más bajo. Con el CLR de pseudoconteo, un taxón
// ausente en casi todas las muestras vale «constante menos la media de la
// muestra», y todos los raros salen relacionados entre sí
// (tests/stats/cooccurrence.mjs lo mide).

import { benjaminiHochberg } from './stats.js';

/** Con menos muestras en común no se prueba la pareja. En simulaciones sin ninguna
 *  relación, con el p aproximado, 20 variables daban 16 aristas falsas con 4 muestras,
 *  3 con 5, 0,6 con 6 y 0,2 con 7. El p de Spearman ya es exacto con 9 o menos
 *  (stats.js), pero el de Pearson sigue suponiendo datos normales. */
export const MIN_PAIR_N = 7;

/** Por debajo de este número de taxones en la tabla, la media de cada muestra depende
 *  demasiado de uno solo y la escala CLR corrige peor. */
export const FEW_TAXA = 30;

/**
 * @param {Object.<string, Map<string, number>>} bySample  taxón → (muestra → abundancia ≥ 0; conteos o %)
 * @returns {Object.<string, Map<string, number>>}  misma forma, en escala CLR (log natural).
 *   Una muestra sin ningún taxón observado se queda fuera.
 */
export function modifiedClr(bySample) {
  const maps = Object.values(bySample);
  const sum = new Map(), count = new Map();
  maps.forEach((m) => m.forEach((v, sid) => {
    if (v > 0) { sum.set(sid, (sum.get(sid) || 0) + Math.log(v)); count.set(sid, (count.get(sid) || 0) + 1); }
  }));
  const center = new Map([...sum].map(([sid, s]) => [sid, s / count.get(sid)]));
  let lowest = Infinity;
  maps.forEach((m) => m.forEach((v, sid) => { if (v > 0) lowest = Math.min(lowest, Math.log(v) - center.get(sid)); }));
  const out = {};
  Object.entries(bySample).forEach(([taxon, m]) => {
    out[taxon] = new Map();
    m.forEach((v, sid) => {
      if (center.has(sid)) out[taxon].set(sid, v > 0 ? Math.log(v) - center.get(sid) : lowest - 1);
    });
  });
  return out;
}

/**
 * Pone `q` a cada pareja: p de Benjamini-Hochberg sobre todas las parejas con dato
 * suficiente. Las demás quedan con q = NaN y no pueden ser aristas.
 * @param {{p:number, n:number}[]} pairs
 * @returns {number} cuántas parejas entran en la corrección
 */
export function correctPairs(pairs) {
  const tested = pairs.filter((x) => isFinite(x.p) && x.n >= MIN_PAIR_N);
  const q = benjaminiHochberg(tested.map((x) => x.p));
  pairs.forEach((x) => { x.q = NaN; });
  tested.forEach((x, i) => { x.q = q[i]; });
  return tested.length;
}
