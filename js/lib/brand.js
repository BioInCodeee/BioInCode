// Identidad de marca: el wordmark «BioInCode» y el encabezado de la portada.
// Un solo sitio para el nombre y su tratamiento tipográfico (Fira Sans 700 en
// el color de marca, clase .ql-wordmark en css/components.css): lo usan la
// portada (grande, con el motivo detrás), la barra lateral, la barra superior
// del cajón móvil (navDrawer.js) y el pie — así la cabecera de identidad es la
// misma en toda la app, no solo en la portada.
//
// Dic 2026: el encabezado ya no lleva motivo decorativo (dendrograma + nube de
// puntos) ni la barra de acento del rótulo: el contenido es la figura, la
// interfaz es el fondo. js/lib/motif.js se retiró con él.

export const BRAND_NAME = 'BioInCode';

// Logo (dic 2026): doble hélice de ADN en blanco sobre un cuadrado redondeado
// con degradado teal→índigo. El id del degradado es único por instancia
// (varios logos en la misma página compartirían el id y se pisarían).
let logoSeq = 0;
export function logoSvg(cls = 'ql-brand-mark') {
  const id = 'bcLogoGrad' + (++logoSeq);
  return '<svg class="' + cls + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14b8a6"/><stop offset="1" stop-color="#4f46e5"/></linearGradient></defs>' +
    '<rect width="32" height="32" rx="9" fill="url(#' + id + ')"/>' +
    '<g fill="none" stroke="#fff" stroke-linecap="round">' +
    '<path stroke-width="2.4" d="M11 5C11 11 21 11 21 16C21 21 11 21 11 27"/>' +
    '<path stroke-width="2.4" d="M21 5C21 11 11 11 11 16C11 21 21 21 21 27" opacity=".72"/>' +
    '<path stroke-width="1.6" d="M12.6 8.2h6.8M12.6 23.8h6.8" opacity=".9"/></g></svg>';
}

/** HTML del wordmark. `cls` añade clases (p. ej. el tamaño de la portada). */
export function wordmarkHtml(cls = '') {
  return '<span class="ql-wordmark' + (cls ? ' ' + cls : '') + '">' + BRAND_NAME + '</span>';
}

/**
 * Encabezado de identidad de la portada: rótulo, wordmark grande como <h1> y
 * subtítulo, con el motivo de dominio detrás. Contraste: en escritorio el
 * motivo va a la derecha del texto y se desvanece antes de tocarlo; en
 * pantallas estrechas pasa por detrás, con opacidad acotada para que todo el
 * texto siga ≥ 4,5:1 (tests/design-v2.mjs lo mide).
 * @param {{ eyebrowHtml: string, subHtml: string }} opt  HTML ya escapado
 * @returns {HTMLElement}
 */
export function brandHero({ eyebrowHtml, subHtml }) {
  return heroEl(eyebrowHtml, wordmarkHtml('ql-wordmark-hero'), subHtml);
}

/**
 * El mismo encabezado (maquetación + motivo) para las páginas de consulta que
 * lo llevaban (glosario, recursos, validación), con su propio título en vez
 * del wordmark. Mismas garantías de contraste que brandHero().
 * @param {{ eyebrowHtml: string, titleHtml: string, subHtml: string }} opt  HTML ya escapado
 * @returns {HTMLElement}
 */
export function pageHero({ eyebrowHtml, titleHtml, subHtml }) {
  return heroEl(eyebrowHtml, titleHtml, subHtml);
}

function heroEl(eyebrowHtml, titleHtml, subHtml) {
  const header = document.createElement('header');
  header.className = 'ql-hero ql-hero-brand';
  header.innerHTML =
    '<div class="ql-hero-body">' +
    '<p class="ql-eyebrow">' + eyebrowHtml + '</p>' +
    '<h1 class="ql-hero-title">' + titleHtml + '</h1>' +
    '<p class="ql-hero-sub">' + subHtml + '</p>' +
    '</div>';
  return header;
}
