// Reconoce texto en español dentro del código o de lo que la app genera.

const dict = async (lang) => {
  const out = [];
  const walk = (o) => Object.values(o).forEach((v) => (typeof v === 'string' ? out.push(v) : walk(v)));
  walk((await import('../../js/i18n/' + lang + '.js')).default);
  return new Set(out.join(' ').toLowerCase().match(/\p{L}{4,}/gu));
};
// Vocabulario: lo que sale en es.js y no en en.js. Así reconoce «Cerrar» o
// «Descargando», que no llevan tilde, y crece solo con el diccionario.
const EN = await dict('en');
const VOCAB = new Set([...await dict('es')].filter((w) => !EN.has(w)));
const SHORT = /(^|[^\p{L}_\-./#])(para|desde|hasta|con|sin|una|los|las|del|que|por|hay|más|como|entre|cada|solo)(?![\p{L}_\-/=])/iu;

export function looksSpanish(text) {
  if (!/\p{L}{2}/u.test(text) || /^\s*[a-z-]+:[^;]+;|\{\s*[a-z-]+:[^}]+\}/.test(text)) return false; // CSS
  // fuera etiquetas y atributos
  const s = text.replace(/<[^>]*>/g, ' ').replace(/[\w-]+="[^"]*"?/g, ' ');
  if (/[áéíóúñ¿¡]/i.test(s)) return true;
  // una sola palabra en minúsculas o con guiones es un identificador
  if (/^[\w\-./#:?=[\]"{}]+$/.test(s.trim()) && !/^[A-Z][a-z]+$/.test(s.trim())) return false;
  if (/\s/.test(s.trim()) && SHORT.test(s)) return true;
  return (s.toLowerCase().match(/(?<![\p{N}_\-.#/])\p{L}{4,}(?![\p{N}_-])/gu) || []).some((w) => VOCAB.has(w));
}
