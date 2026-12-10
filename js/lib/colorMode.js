// Modo de color apto para daltónicos. Pone `data-cvd="on"` en <html> y css/bioincode.css
// sustituye las variables --cat-* y el par enriquecido/reducido por una paleta
// validada bajo protanopía, deuteranopía y tritanopía. Se guarda en este navegador
// (localStorage), igual que el tema y la densidad.

const KEY = 'bioincode.cvd';
const listeners = new Set();

/** @returns {boolean} */
export function getCvd() {
  try { return localStorage.getItem(KEY) === 'on'; } catch (e) { return false; }
}

export function applyCvd(on) {
  if (on) document.documentElement.setAttribute('data-cvd', 'on');
  else document.documentElement.removeAttribute('data-cvd');
}

/** Se llama una vez al arrancar la app. */
export function initCvd() { applyCvd(getCvd()); }

export function setCvd(on) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch (e) { /* modo privado */ }
  applyCvd(on);
  listeners.forEach((fn) => { try { fn(!!on); } catch (e) { /* noop */ } });
  return !!on;
}

export function onCvdChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
