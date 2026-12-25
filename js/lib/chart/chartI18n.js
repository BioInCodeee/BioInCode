// chartI18n.js: textos del editor de figuras. Viven en js/i18n/*.js, sección
// `figure` (y `chartEditor` para los nombres de los elementos); aquí solo se
// arma el objeto T del idioma que llega por cfg.lang, con las frases que llevan
// datos convertidas en funciones.

import es from '../../i18n/es.js';
import { tIn } from '../i18n.js';

// clave → nombres de sus parámetros, en el orden en que los pasa el editor
const PARAMS = {
  handle: ['name'], paletteWarnClash: ['name'], paletteWarnSafeN: ['n', 'max'], paletteSafeN: ['max'],
  paletteGradientStop: ['n'], statsTestAutoApplied: ['name'], statsAutoWouldBe: ['name'],
};

export function tr(lang) {
  const T = {};
  Object.keys(es.figure).forEach((k) => {
    const names = PARAMS[k];
    T[k] = names
      ? (...args) => tIn(lang, 'figure.' + k, Object.fromEntries(names.map((n, i) => [n, args[i]])))
      : tIn(lang, 'figure.' + k);
  });
  T.exportFormats = { svg: T.fmtSvg, png: T.fmtPng, tiff: T.fmtTiff, pdf: T.fmtPdf };
  T.marginSide = (side) => T['margin' + side[0].toUpperCase() + side.slice(1)] || side;
  return T;
}
