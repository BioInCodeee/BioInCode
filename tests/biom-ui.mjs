// tests/biom-ui.mjs — lo que tests/biom.mjs no puede ver sin navegador: que
// jsfive no se descarga hasta que llega un BIOM, que la CSP deja trabajar al
// worker, que una lectura que no termina se corta sin bloquear la página, y que
// el archivo entra por el selector de #/cargar.
//
//   node tests/biom-ui.mjs

import { readFileSync } from 'node:fs';
import { APP_ROOT, findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : ''));
  if (!ok) failed = true;
};

if (!findChrome()) { console.log('SKIP: no hay Chrome local'); process.exit(2); }

const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep } = await import('./lib/app.mjs');
const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'biom-ui' });
await c.rpc('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ← ' + e.blockedURI));`,
}, c.sessionId);
const ref = JSON.parse(readFileSync(APP_ROOT + '/tests/fixtures/biom/ref.json', 'utf8'));
const pedidos = (re) => c.ev(`performance.getEntriesByType('resource').map((r) => r.name).filter((n) => ${re}.test(n)).length`);

try {
  await c.goto(); await sleep(1500);
  await c.ev(`location.hash = '#/cargar'`); await sleep(1200);
  check('al arrancar y en #/cargar no se ha pedido ni jsfive ni el worker', await pedidos('/jsfive|biomWorker/') === 0);

  const mime = await c.ev(`fetch('/js/vendor/jsfive/index.js').then((r) => r.headers.get('content-type'))`);
  check('la biblioteca se sirve como JavaScript', /javascript/.test(mime), mime);

  // por el selector de archivos, como una persona
  const subir = (name) => c.ev(`(async () => {
    const { state } = await import('/js/state.js');
    const blob = await (await fetch('/tests/fixtures/biom/${name}')).blob();
    const dt = new DataTransfer(); dt.items.add(new File([blob], '${name}'));
    const input = document.querySelector('#app-view input[type=file]');
    if (!input.accept.split(',').includes('.biom')) return { accept: input.accept };
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 100 && !(state.files.at(-1)?.name === '${name}' && !/^procesando/.test(state.files.at(-1).note)); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    const tc = state.taxaCounts;
    return { nota: state.files.at(-1)?.note, headers: tc?.headers, rows: tc?.rows, tax: state.taxonomy?.rows.length, texto: document.querySelector('#app-view').textContent,
      inyectado: document.querySelectorAll('#app-view [data-inyectado]').length };
  })()`);
  const r = ref['conteos.biom'];
  const ok = await subir('conteos.biom');
  check('un .biom entra por el selector: conteos y taxonomía en el estado', JSON.stringify(ok.headers?.slice(1)) === JSON.stringify(r.muestras) && ok.tax === 6, ok.nota || JSON.stringify(ok));
  check('con los mismos valores que leyó Python', !!ok.rows && ok.rows.every((row, i) => r.muestras.every((s, j) => row[s] === r.valores[i][j])));

  const mal = await subir('mal-negativo.biom');
  check('un .biom estropeado deja el aviso en pantalla', /«b» tiene en la muestra «S1» un valor negativo/.test(mal.texto));

  // nombres con HTML dentro del archivo
  const xss = await c.ev(`(async () => {
    const html = '<img src=x data-inyectado onerror=alert(1)>';
    const j = { matrix_type: 'sparse', shape: [1, 1], rows: [{ id: html }], columns: [{ id: html }], data: [[0, 0, -1]] };
    const dt = new DataTransfer(); dt.items.add(new File([JSON.stringify(j)], 'hostil.biom'));
    const input = document.querySelector('#app-view input[type=file]');
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 1500));
    return { dentro: document.querySelectorAll('[data-inyectado]').length, texto: document.querySelector('#app-view').textContent.includes(html) };
  })()`);
  check('un nombre con HTML sale como texto en el aviso', xss.dentro === 0 && xss.texto, JSON.stringify(xss));

  // 4 bytes cambiados (el tamaño de trozo de observation/matrix/data) bastan
  // para que jsfive dé 2.000 millones de vueltas
  const lento = await c.ev(`(async () => {
    const b = new Uint8Array(await (await fetch('/tests/fixtures/biom/conteos.biom')).arrayBuffer());
    const at = b.findIndex((_, i) => [13, 0, 0, 0, 8, 0, 0, 0].every((v, j) => b[i + j] === v));
    b.set([255, 255, 255, 127], at);
    const { readBiom } = await import('/js/lib/biom.js');
    let latidos = 0; const reloj = setInterval(() => { latidos++; }, 50);
    const t0 = performance.now();
    const res = await readBiom(b.buffer, 1500);
    clearInterval(reloj);
    return { at, res, ms: performance.now() - t0, latidos };
  })()`);
  check('un archivo que no termina de leerse se corta a tiempo', lento.at > 0 && lento.res.error === 'ingest.biomTooSlow' && lento.ms < 3000, Math.round(lento.ms) + ' ms');
  check('y la página sigue respondiendo mientras tanto', lento.latidos > 10, lento.latidos + ' latidos');

  // sin red y con el lector sin descargar: el aviso no debe culpar al archivo
  await c.rpc('Network.enable', {}, c.sessionId);
  await c.rpc('Network.setBlockedURLs', { urls: ['*jsfive*'] }, c.sessionId);
  const sinLector = await c.ev(`(async () => {
    const { readBiom, parseBiom } = await import('/js/lib/biom.js');
    const leer = async (f) => (await f(await (await fetch('/tests/fixtures/biom/conteos.biom')).arrayBuffer())).error;
    const Real = window.Worker;
    window.Worker = class extends Real { constructor(url, opts) { super('/js/workers/no-existe.js', opts); } };
    const worker = await leer(readBiom);
    window.Worker = Real;
    return { worker, jsfive: await leer(parseBiom) };
  })()`);
  check('si no se puede descargar el worker o jsfive, el aviso lo dice', sinLector.worker === 'ingest.biomNoReader' && sinLector.jsfive === 'ingest.biomNoReader', JSON.stringify(sinLector));

  const csp = await c.ev('window.__csp');
  check('sin violaciones de la CSP', csp.length === 0, csp.join(' · '));
  check('sin errores en consola', c.problems.length === 0, c.problems.slice(0, 3).join(' | '));
} finally {
  c.kill();
  server.stop();
}

if (failed) { console.error('\n❌ biom-ui falló.'); process.exit(1); }
console.log('\n✅ biom-ui OK.');
process.exit(0);
