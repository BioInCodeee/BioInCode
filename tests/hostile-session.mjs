// tests/hostile-session.mjs — una sesión .json (o un archivo de datos) puede
// venir de otra persona: ningún texto que contenga debe acabar convertido en
// HTML. Se exporta la sesión de ejemplo, se añade un elemento marcador a TODOS
// los textos (nombres de muestras, taxones, columnas, archivos), se importa y
// se recorre la app entera buscando marcadores que hayan pasado a ser nodos.
//
//   node tests/hostile-session.mjs

import { findChrome } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
if (!findChrome()) { console.log('(sin Chrome: se omite)'); process.exit(0); }

const { ensureServer } = await import('./lib/server.mjs');
const { connect } = await import('./lib/cdp.mjs');
const { sleep, LOAD_ALL, ROUTES, waitQC, walkRoute } = await import('./lib/app.mjs');
const EXTRA = ['#/controles', '#/arbolcalor', '#/temporal', '#/inferencia', '#/calculadora', '#/diseno', '#/mapa-placa', '#/antagonismo', '#/qpcr'];

const server = await ensureServer();
const c = await connect({ url: server.url + '/index.html', label: 'hostile-session' });

// Vigila el documento: cada marcador que llega a ser un nodo queda anotado.
const OBSERVE = `(() => {
  window.__xss = {};
  if (window.__obs) return;
  const scan = () => document.querySelectorAll('[data-xss]').forEach((n) => {
    const p = n.parentElement;
    const where = location.hash + '  ' + (p ? p.outerHTML.slice(0, 220) : '(suelto)');
    window.__xss[where] = (window.__xss[where] || 0) + 1; n.remove();
  });
  window.__obs = new MutationObserver(scan);
  window.__obs.observe(document.documentElement, { childList: true, subtree: true });
})()`;

// Los módulos autónomos no entran en la sesión: guardan lo suyo en localStorage.
const STORES = `(() => {
  const P = '"\\'><i data-xss="1"></i>';
  const q = (s) => '"' + s.replace(/"/g, '""') + '"';
  const set = (k, v) => localStorage.setItem('bioincode.' + k, JSON.stringify(v));
  const seq = 'AGAGTTTGATCCTGGCTCAGATTGAACGCTGGCGGCAGGCCTAACACATGCAAGTCGAACGGTAACAGGAAGCAGCTTGCTGCTTCGCTGACGAGTGGCGGACGGGTGAGTAATGTCTGGGAAACTGCC';
  const fasta = [0, 1, 2, 3, 4].map((i) => '>s' + i + P + '\\n' + seq.slice(0, 40 + i) + 'ACGT'[i % 4] + seq.slice(41 + i)).join('\\n');
  set('ufcCalc', { volume: 0.1, dilMode: 'exp', rows: [3, 4, 5].map((d) => ({ label: 'm' + P, colonies: '120', dil: String(d) })) });
  set('diseno', { factors: [{ name: 'F' + P, levels: 'a' + P + ', b' + P }], layers: [{ medium: 'LB' + P, volume: 50 }], unitType: 'matraz' + P, labels: ['x' + P, 'y' + P] });
  set('mapaPlaca', { format: 96, map: { A1: { etiqueta: 'e' + P, contenido: 'c' + P, grupo: 'g' + P, color: '' } }, series: { prefix: 'M' + P, start: 1, direction: 'row' } });
  set('antagonismo', { plates: [{ name: 'p' + P, roi: { cx: 100, cy: 100, radius: 80 }, center: { x: 100, y: 100 }, antagonists: [{ x: 1, y: 1, label: 'a' + P }], isControl: false }] });
  const cq = (well, target, sample, v) => [well, q(target + P), 'Unkn', q(sample + P), v].join(',');
  set('qpcr', { raw: ['Well,Target,Content,Sample,Cq', cq('A01', '16S', 'T0', 11.5), cq('A02', '16S', 'T0', 11.6), cq('A03', 'D', 'T0', 30.8), cq('A04', 'D', 'T0', 31),
    cq('B01', '16S', 'M4', 12), cq('B02', '16S', 'M4', 12.1), cq('B03', 'D', 'M4', 27), cq('B04', 'D', 'M4', 27.1)].join('\\n'), cfg: { target: 'D' + P, reference: '16S' + P, calibrator: 'T0' + P } });
  set('phylo', { fastaText: fasta, text: fasta, colorCol: 'c' + P, referenceLeaf: 's0' + P, rooting: 'reference' });
  set('primers', { tab: 'primers', primers: [{ id: 'a', name: 'F' + P, raw: seq.slice(0, 20) }, { id: 'b', name: 'R' + P, raw: 'GGCAGTTTCCCAGACATTAC' }], templateText: fasta, templateA: 'a', templateB: 'b',
    covRefText: fasta, covTaxText: 's0' + P + '\\tk__B' + P, covA: 'a', covB: 'b', batchPairs: [{ id: 'z', label: 'par' + P, a: 'a', b: 'b' }], designText: fasta });
  return Object.keys(localStorage).length;
})()`;
const HOVER = `(() => { [...document.querySelectorAll('#app-view svg [data-tt], #app-view svg rect, #app-view svg circle, #app-view svg path')].slice(0, 60).forEach((n) => { for (const t of ['pointerover','mouseover','mouseenter','mousemove']) n.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: 200, clientY: 200 })); }); })()`;
// En los módulos autónomos hay que pulsar para que calculen (sin abrir NCBI ni descargar).
const SHOWN = `(document.querySelector('#app-view')?.innerHTML || '').includes('data-xss') || [...document.querySelectorAll('#app-view input, #app-view textarea')].some((n) => n.value.includes('data-xss'))`;
const PRESS = `(() => { [...document.querySelectorAll('#app-view .ql-btn-primary, #app-view [role=tab], #app-view .ql-tab')].filter((b) => !/BLAST|NCBI|Descarg|Export|ejemplo/i.test(b.textContent)).forEach((b) => { try { b.click(); } catch (e) { /* sigue */ } }); })()`;

// Envenena según `mode`:
//  'text'  → todos los textos y nombres de columna, de forma consistente
//  'types' → además, textos donde la app espera números (tamaños, contadores)
const POISON = (mode) => `(async () => {
  const S = await import('/js/lib/session.js');
  const sess = JSON.parse(JSON.stringify(window.__clean || (window.__clean = S.exportSession())));
  const P = '"\\'><i data-xss="1"></i>';
  const KEEP = new Set(['id', 'sourceFileId', 'entityType', 'type', 'kind', 'format', 'encoding']);
  const isNum = (v) => v !== '' && isFinite(Number(v));
  const STRUCT = new Set(['headers','rows','levels','metrics','values','sampleIds','matrix','mapping','report','name','size','note','label','coords','proportionExplained','eigvals','metricName','sampleIdKey','taxonKey','koKey','groupCols','valueCol','dilutionCol','alreadyLog','taxon','lfc','padj','module','ko','file']);
  const walk = (v, key, path) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key, path));
    if (v && typeof v === 'object') {
      const o = {};
      for (const k in v) o[(STRUCT.has(k) || path.includes('report') || isNum(k)) ? k : k + P] = walk(v[k], k, path + '/' + k);
      return o;
    }
    if (typeof v === 'string') return (KEEP.has(key) || isNum(v)) ? v : v + P;
    if (${JSON.stringify(mode)} === 'types' && typeof v === 'number' && (path.includes('report') || key === 'size')) return v + P;
    return v;
  };
  for (const k in sess.state) sess.state[k] = walk(sess.state[k], k, '/' + k);
  sess.profileName = 'x' + P;
  const r = S.importSession(sess);
  ${OBSERVE};
  return r;
})()`;

async function report() {
  const hits = await c.ev('window.__xss');
  check('ningún texto se interpreta como HTML', Object.keys(hits).length === 0,
    Object.entries(hits).map(([k, n]) => '\n      ' + n + '×  ' + k).join(''));
}

try {
  await c.goto(); await sleep(1500);
  await c.ev(LOAD_ALL); await sleep(1500); await waitQC(c);
  for (const mode of ['text', 'types']) {
    console.log('\n--- modo ' + mode + ' ---');
    await c.ev(`location.hash = '#/'`); await sleep(400);
    const r = await c.ev(POISON(mode));
    check('la sesión hostil se importa sin tirar la app', !!r && r.ok, JSON.stringify(r));
    for (const route of [...ROUTES, ...EXTRA]) {
      await walkRoute(c, route);
      // tooltips: pasar por encima de las marcas
      await c.ev(HOVER);
      await sleep(150);
    }
    await report();
  }
  console.log('\n--- módulos autónomos ---');
  await c.ev(STORES); await c.goto(); await sleep(1200); await c.ev(OBSERVE);
  for (const route of ['#/recuentos?tab=calc', '#/diseno', '#/mapa-placa', '#/antagonismo', '#/qpcr', '#/arbol', '#/primers']) {
    // sin walkRoute: esa rellena la calculadora y el árbol con sus propios ejemplos
    await c.ev(`location.hash = ${JSON.stringify(route)}`); await sleep(1500);
    let shown = await c.ev(SHOWN);
    await c.ev(HOVER);
    if (route.indexOf('tab=') < 0) await c.ev(PRESS);
    await sleep(2000); await c.ev(HOVER); await sleep(150);
    shown = shown || await c.ev(SHOWN);
    check(route + ' ha mostrado los nombres hostiles', shown);
  }
  await report();
} finally {
  c.close && await c.close(); server.stop && await server.stop();
}
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
