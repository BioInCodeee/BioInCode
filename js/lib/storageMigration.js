// Migración única de localStorage de los nombres heredados al actual.
//
// El producto se llama BioInCode. Las claves de este navegador viven bajo el
// prefijo `bioincode.` (bioincode.theme, bioincode.lang, bioincode.profileName,
// bioincode.chartStyle.<figura>, bioincode.phylo…). Las versiones anteriores
// escribían `smart-175.` (nombre usado hasta dic 2026) y, antes, `qiimelab.`;
// los módulos solo las leían como respaldo, sin borrarlas nunca.
//
// Al arrancar (app.js importa este módulo el PRIMERO, antes que i18n/tema/
// perfil, que leen sus claves al evaluarse): cada clave `<prefijo antiguo><resto>`
// se copia a `bioincode.<resto>` si esa aún no existe (si ya existe, manda la
// nueva; entre dos antiguas, `smart-175.` gana a `qiimelab.` por ser más
// reciente) y la antigua se borra. Es genérica — cubre también claves que el
// código actual ya no conoce — e idempotente: sin claves antiguas no hace
// nada. Si escribir la nueva falla (cuota llena, modo privado), la antigua NO
// se borra: los respaldos de lectura que conservan los módulos la siguen
// encontrando.

// De más reciente a más antiguo: el orden decide cuál gana si hay dos copias.
export const LEGACY_PREFIXES = ['smart-175.', 'qiimelab.'];
export const LEGACY_PREFIX = LEGACY_PREFIXES[LEGACY_PREFIXES.length - 1]; // compat
export const CURRENT_PREFIX = 'bioincode.';

/**
 * @param {Storage} [storage]
 * @returns {{ moved: string[], kept: string[], failed: string[] }}
 *   moved: copiadas a la clave nueva y borradas; kept: la nueva ya existía
 *   (se borra solo la antigua); failed: no se pudo escribir la nueva.
 */
export function migrateLegacyStorage(storage = globalThis.localStorage) {
  const report = { moved: [], kept: [], failed: [] };
  let keys;
  try {
    keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      const pre = k && LEGACY_PREFIXES.find((p) => k.startsWith(p));
      if (pre) keys.push([k, pre]);
    }
  } catch (e) { return report; } // sin localStorage (modo privado estricto, Node sin mock)
  // las de prefijo más reciente primero, para que ganen a las más antiguas
  keys.sort((a, b) => LEGACY_PREFIXES.indexOf(a[1]) - LEGACY_PREFIXES.indexOf(b[1]));
  for (const [oldKey, pre] of keys) {
    const newKey = CURRENT_PREFIX + oldKey.slice(pre.length);
    try {
      if (storage.getItem(newKey) === null) {
        storage.setItem(newKey, storage.getItem(oldKey));
        report.moved.push(oldKey);
      } else {
        report.kept.push(oldKey);
      }
      storage.removeItem(oldKey);
    } catch (e) {
      report.failed.push(oldKey);
    }
  }
  return report;
}

migrateLegacyStorage();
