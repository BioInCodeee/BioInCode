// tests/hardcoded-text.mjs — ningún texto visible en español escrito en el
// código: van en js/i18n/*.js. i18n-parity compara claves entre idiomas, así
// que no ve un mensaje que nunca llegó a ser clave.
//
// Recorre los literales de js/ (cadenas y plantillas, sin comentarios) y marca
// los que llevan palabras o letras del español. Lo que está en español a
// propósito se declara en ALLOW con su motivo.
//
//   node tests/hardcoded-text.mjs

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// archivo → motivo (archivo entero), o archivo → { motivo, textos: [regex] }
const R_SCRIPT = 'script de R descargable: se escribe siempre en español (ver tIn en js/i18n/index.js)';
const DATA = 'contenido de los archivos de ejemplo, no interfaz';
const INTERNAL = 'error interno para quien programa, no llega a la interfaz';
const ALLOW = {
  'js/lib/rScript.js': R_SCRIPT,
  'js/lib/rScriptBuilders.js': R_SCRIPT,
  'js/modules/differentialAbundance.js': { motivo: R_SCRIPT, textos: [/^# Volcano plot/, /library\(ggplot2\)|check\.names|lfc_threshold|res\$|## 4\.|write\.csv|rownames\(res\)|_significativos\.csv/, /^ funcional \(KOs\)$/] },
  'js/lib/phenotypes.js': 'lo genera scripts/build-phenotypes-md2.mjs; la interfaz usa inference.trait_*',
  'js/lib/paletteCatalog.js': 'nombres propios de paletas, procedencia y licencia',
  'js/lib/statsValidation.js': 'casos de referencia de la validación',
  'js/lib/exampleData.js': { motivo: DATA, textos: [/^Tratamiento$/, /^Sitio $/] },
  'js/modules/upload.js': { motivo: DATA + ' y nombres de columna que se reconocen', textos: [/^(Tratamiento|Dilución|Factor de dilución|Réplica|Recuento|Aerobios|Coliformes|Punto|Grupo|Tiempo)$/] },
  'js/lib/ingest.js': { motivo: 'nombre de columna que se reconoce', textos: [/^métrica$/] },
  'js/lib/qpcrPlan.js': { motivo: 'thermalProgramText no se usa en la interfaz', textos: [/^Curva de fusión $/, / \(lectura\) \]$/, /pasos de $/] },
  'js/modules/qpcr.js': { motivo: DATA, textos: [/^[A-H]\d\d,DIANA,/] },
  'js/modules/plateMap.js': { motivo: 'nombre de gen de ejemplo', textos: [/^16S, DIANA$/] },
  'js/lib/fastq.js': { motivo: 'marca comercial', textos: [/^Nextera$/] },
  'js/modules/designPlanner.js': { motivo: 'nombre propio del matraz', textos: [/^Erlenmeyer $/] },
  'js/lib/aligner.js': { motivo: INTERNAL, textos: [/deben ser cadenas de texto$/, /^Error en Web Worker/] },
  'js/workers/alignWorker.js': { motivo: INTERNAL, textos: [/deben ser cadenas de texto$/] },
  'js/workers/statsWorker.js': { motivo: INTERNAL, textos: [/^tipo desconocido/] },
  'js/lib/chart/chartExport.js': { motivo: INTERNAL, textos: [/^Error decodificando/] },
  'js/lib/pairwiseStats.js': { motivo: INTERNAL, textos: [/^pAdjust: /] },
  'js/lib/pFormat.js': { motivo: INTERNAL, textos: [/^formatPStyled: /] },
  'js/lib/fileHash.js': { motivo: INTERNAL, textos: [/^Tipo de entrada no soportado/] },
  'js/lib/plateMap.js': { motivo: INTERNAL, textos: [/^Formato de placa no soportado/] },
};

/** Literales de un archivo JS: [{ line, text }]. Las plantillas se devuelven
 *  por trozos, sin lo que va dentro de ${…}, que se analiza como código. */
export function literals(src) {
  const out = [];
  let i = 0, line = 1, prev = '';
  const stack = []; // llaves abiertas dentro de ${…}
  const adv = () => { if (src[i] === '\n') line++; i++; };
  const template = () => {
    const l0 = line; let s = '';
    while (i < src.length) {
      if (src[i] === '\\') { s += src[i + 1] || ''; adv(); adv(); continue; }
      if (src[i] === '`') { adv(); out.push({ line: l0, text: s }); prev = '"'; return; }
      if (src[i] === '$' && src[i + 1] === '{') { out.push({ line: l0, text: s }); adv(); adv(); stack.push(0); prev = '{'; return; }
      s += src[i]; adv();
    }
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) adv(); adv(); adv(); continue; }
    if (c === '/' && (!prev || /[(,=:[!&|?{};+\-*%~^<>]/.test(prev) || /\b(return|typeof|case)$/.test(src.slice(Math.max(0, i - 12), i).trimEnd()))) {
      let cls = false; adv();
      while (i < src.length && src[i] !== '\n' && (cls || src[i] !== '/')) { if (src[i] === '\\') adv(); else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; adv(); }
      adv(); prev = '"'; continue;
    }
    if (c === "'" || c === '"') {
      const l0 = line; let s = ''; adv();
      while (i < src.length && src[i] !== c) { if (src[i] === '\\') { s += src[i + 1] === 'n' ? '\n' : src[i + 1]; adv(); adv(); } else { s += src[i]; adv(); } }
      adv(); out.push({ line: l0, text: s }); prev = '"'; continue;
    }
    if (c === '`') { adv(); template(); continue; }
    if (stack.length && c === '{') stack[stack.length - 1]++;
    if (stack.length && c === '}') { if (stack[stack.length - 1] === 0) { stack.pop(); adv(); template(); continue; } stack[stack.length - 1]--; }
    if (!/\s/.test(c)) prev = c;
    adv();
  }
  return out;
}

const dict = async (lang) => {
  const out = [];
  const walk = (o) => Object.values(o).forEach((v) => (typeof v === 'string' ? out.push(v) : walk(v)));
  walk((await import('../js/i18n/' + lang + '.js')).default);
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

const files = [];
const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = join(d, e.name);
  if (e.isDirectory()) { if (e.name !== 'i18n') walk(p); } else if (e.name.endsWith('.js')) files.push(p);
});
walk(join(ROOT, 'js'));

let bad = 0;
for (const f of files.sort()) {
  const rel = relative(ROOT, f);
  const allow = ALLOW[rel];
  if (typeof allow === 'string') continue;
  literals(readFileSync(f, 'utf8')).filter((l) => looksSpanish(l.text)).forEach((l) => {
    if (allow && allow.textos.some((re) => re.test(l.text))) return;
    bad++;
    console.log('  ✗ ' + rel + ':' + l.line + '  ' + JSON.stringify(l.text.length > 170 ? l.text.slice(0, 170) + '…' : l.text));
  });
}

// Y al revés: toda clave escrita en el código existe en es.js (si no, saldría
// la clave en pantalla) y quien llama a t() lo importa o lo recibe.
const es = (await import('../js/i18n/es.js')).default;
const has = (key) => typeof key.split('.').reduce((o, k) => o && o[k], es) === 'string';
for (const f of files) {
  const rel = relative(ROOT, f);
  const src = readFileSync(f, 'utf8');
  const fail = (at, msg) => { bad++; console.log('  ✗ ' + rel + ':' + src.slice(0, at).split('\n').length + '  ' + msg); };
  for (const m of src.matchAll(/(?<![\w$.])(t|tIn)\((?:[\w.']+, ?)?'(\w+(?:\.\w+)+)'\s*[,)]/g)) {
    if (/^\s*(\/\/|\*)/.test(src.slice(src.lastIndexOf('\n', m.index) + 1, m.index))) continue; // comentario
    if (!has(m[2])) fail(m.index, 'clave inexistente: ' + m[2]);
    if (!new RegExp('import \\{[^}]*\\b' + m[1] + '\\b[^}]*\\}|function \\w+\\([^)]*\\b' + m[1] + '\\b').test(src)) fail(m.index, m[1] + '() sin importar');
  }
  for (const m of src.matchAll(/'(libErr\.\w+)'/g)) if (!has(m[1])) fail(m.index, 'clave inexistente: ' + m[1]);
}
console.log('\nRESULTADO: ' + (bad ? 'FAIL (' + bad + ' problemas)' : 'PASS'));
process.exit(bad ? 1 : 0);
