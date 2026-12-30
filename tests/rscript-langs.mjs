// tests/rscript-langs.mjs — los scripts de R salen en el idioma de la
// interfaz, y traducirlos no cambia lo que hacen. Se generan todas las
// variantes (tests, índices, RDA/CCA, enraizados…) en los cinco idiomas:
//   · quitando comentarios y contenido de las cadenas, el código es idéntico;
//   · en inglés no queda ningún comentario ni mensaje en español;
//   · los códigos de sprintf() van en el mismo orden que en español;
//   · con R: todos pasan por parse(), y una muestra se ejecuta en cada idioma.
//
//   node tests/rscript-langs.mjs

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasR, hasRPackage } from './lib/env.mjs';
import { looksSpanish } from './lib/spanish.mjs';
import { LANGS, setLang, t, tIn } from '../js/i18n/index.js';
import es from '../js/i18n/es.js';
import { alphaScript, permanovaScript, constrainedScript, correlogramScript, phyloScript } from '../js/lib/rScriptBuilders.js';
import { buildRScript } from '../js/modules/differentialAbundance.js';
import { lindaScript } from '../js/lib/lindaRScript.js';
import { lindaAnalysis } from '../js/lib/linda.js';
import { decontamScript } from '../js/lib/decontamRScript.js';
import { betaDistanceScript } from '../js/lib/betaRScript.js';
import { constraintTest } from '../js/lib/permanovaModel.js';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

/** Todas las variantes de los scripts, con datos que no contienen español. */
const constrainedF = {}; // nombre de la variante → F del modelo en la app

function variants() {
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const ids = (n) => Array.from({ length: n }, (_, i) => 'S-' + (i + 1));
  const out = {};
  const TESTS = { 2: ['student', 'welch', 'mannwhitney'], 3: ['anova-tukey', 'welch-anova-gh', 'kruskal-dunn'] };
  for (const k of [2, 3]) for (const testChoice of TESTS[k]) for (const overridden of [false, true]) {
    const groupOrder = ['Ctrl', 'T "A"', 'TB'].slice(0, k);
    const rows = ids(24).map((sampleId, i) => ({ sampleId, group: groupOrder[i % k], value: 2 + (i % k) + rnd() }));
    out[`alpha-${testChoice}${overridden ? '-manual' : ''}`] = alphaScript({ metricName: 'faith_pd', kind: null, computed: false, groupCol: 'batch x', groupOrder, rows, counts: null, testChoice, overridden, adjust: 'BH', threshold: 0.05 });
  }
  for (const kind of ['shannon', 'simpson', 'observed', 'pielou', 'chao1']) for (const nTaxa of kind === 'chao1' ? [12, 520] : [12]) {
    const sampleIds = ids(24), taxa = Array.from({ length: nTaxa }, (_, i) => 'g__T' + i), vectors = {};
    sampleIds.forEach((id, i) => { vectors[id] = taxa.map(() => Math.floor(rnd() * (5 + 9 * (i % 3)))); });
    out[`alpha-${kind}-${nTaxa}`] = alphaScript({ metricName: kind, kind, computed: true, groupCol: 'batch', groupOrder: ['a', 'b', 'c'], rows: sampleIds.map((sampleId, i) => ({ sampleId, group: 'abc'[i % 3], value: 1 })), counts: { taxa, sampleIds, vectors }, testChoice: 'kruskal-dunn', overridden: false, adjust: 'BH', threshold: 0.05 });
  }
  for (const nDropped of [0, 3]) {
    const sampleIds = ids(18), P = sampleIds.map((_, i) => [rnd() + (i % 3) * 0.3, rnd()]);
    out['permanova-' + nDropped] = permanovaScript({ metricName: 'bray_curtis', groupCol: 'batch', sampleIds, groups: sampleIds.map((_, i) => 'abc'[i % 3]), matrix: P.map((a) => P.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))), permutations: 99, seed: 1, nDropped });
  }
  for (const [method, hellinger] of [['rda', true], ['rda', false], ['cca', false]]) for (const nDropped of [0, 2]) {
    const sampleIds = ids(20), taxa = ['A a', 'B', 'C', 'D', 'E', 'F'];
    out[`${method}${hellinger ? '-hellinger' : ''}-${nDropped}`] = constrainedScript({ method, hellinger, topN: 6, taxa, sampleIds, Y: sampleIds.map(() => taxa.map(() => 1 + 10 * rnd())), vars: [{ name: 'pH', type: 'num', values: sampleIds.map(() => 6 + rnd()) }, { name: 'stage 1', type: 'cat', values: sampleIds.map((_, i) => 'xyz'[i % 3]), levels: ['x', 'y', 'z'] }], varNames: ['pH', 'stage 1=y', 'stage 1=z'], nAxes: 2, nDropped });
  }
  // test de permutaciones: libre, dentro de bloques, bloques enteros (iguales y desiguales) y mezcla
  for (const method of ['rda', 'dbrda']) for (const kind of ['free', 'within', 'between', 'unequal', 'mixed']) {
    const sampleIds = ids(20), taxa = ['A', 'B', 'C', 'D'];
    const block = kind === 'free' ? null : sampleIds.map((_, i) => (kind === 'unequal' ? (i < 6 ? 'b0' : 'b' + (1 + (i % 4))) : 'b' + Math.floor(i / 4)));
    const perBlock = (i) => block.indexOf(block[i]);
    const x = sampleIds.map(() => 6 + rnd());
    const values = sampleIds.map((_, i) => (kind === 'between' || kind === 'unequal' ? x[perBlock(i)] : x[i]));
    const vars = [{ name: 'pH', type: 'num', values }];
    if (kind === 'mixed') vars.push({ name: 'T', type: 'num', values: sampleIds.map((_, i) => x[perBlock(i)] * 2 + Math.floor(i / 4)) });
    const Y = sampleIds.map((_, i) => taxa.map((__, j) => 1 + 10 * rnd() + (j ? 0 : values[i])));
    const D = Y.map((a) => Y.map((b) => Math.hypot(...a.map((v, k) => v - b[k]))));
    const scheme = constraintTest(D, { vars, block }, { permutations: 0 }).scheme;
    const name = `${method}-test-${kind}`;
    constrainedF[name] = constraintTest(D, { vars, block }, { permutations: 0 }).model.F;
    out[name] = constrainedScript({ method, hellinger: false, topN: 4, taxa: method === 'rda' ? taxa : [], sampleIds, Y: method === 'rda' ? Y : [], D, metricName: 'bray_curtis', vars, varNames: vars.map((v) => v.name), nAxes: vars.length, nDropped: 0, test: { block, scheme, permutations: 99, seed: 1 } });
  }
  for (const [methods, network] of [[['pearson'], null], [['spearman'], { rMin: 0.6, minN: 7, clrTaxa: 40 }], [['pearson', 'spearman'], null]]) {
    const sampleIds = ids(15);
    out['corr-' + methods.join('+')] = correlogramScript({ methods, sampleIds, vars: ['pH', 'T (°C)', 'N'].map((label) => ({ label, values: sampleIds.map(() => rnd()) })), threshold: 0.05, network });
  }
  for (const correction of ['p', 'jc']) for (const rooting of ['none', 'midpoint', 'reference']) for (const nni of [false, true]) {
    out[`tree-${correction}-${rooting}${nni ? '-nni' : ''}`] = phyloScript({ names: ['a', 'b', 'c', 'd'], aligned: ['ACGTACGTAC', 'ACGTACGTAA', 'ACGAACTTAA', 'TCGAACTTGA'], correction, nni, rooting, referenceLeaf: 'd', newickNJ: '(a:0.05,b:0.05,(c:0.1,d:0.2):0.1);' });
  }
  for (const k of [2, 3]) for (const full of [false, true]) for (const zeros of [false, true]) {
    const units = ids(18), groups = units.map((_, i) => ['Ctrl', 'T "A"', 'TB'][i % k]), levels = ['Ctrl', 'T "A"', 'TB'].slice(0, k);
    const Y = Array.from({ length: 12 }, () => units.map((_, i) => Math.floor(rnd() * 90) * (zeros && i % k ? 6 : 1) + (zeros ? 0 : 1)));
    const input = { Y, taxa: Y.map((_, i) => 'g__T' + i), units, groups, levels, ref: 'Ctrl', extra: [], blocks: full ? units.map((_, i) => 'b' + (i % 4)) : null, covData: full ? [{ name: 'pH', type: 'num', values: units.map(() => 6 + rnd()) }, { name: 'stage 1', type: 'cat', values: units.map((_, i) => 'xy'[Math.floor(i / 9)]) }] : [] };
    out[`linda-${k}${full ? '-full' : ''}${zeros ? '-zeros' : ''}`] = lindaScript({ input, fit: lindaAnalysis(input), groupCol: 'batch x', blockCol: full ? 'plot' : '', unitCol: full ? 'tube' : '', minPrev: 10 });
  }
  for (const method of ['prevalence', 'frequency']) for (const removeControls of [false, true]) {
    const samples = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6', 'B "1"', 'B-2'];
    const Y = Array.from({ length: 10 }, () => samples.map((_, j) => (j > 5 ? Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 90))));
    out[`decontam-${method}${removeControls ? '-ctl' : ''}`] = decontamScript({ taxa: Y.map((_, i) => 'T' + i), samples, Y, isControl: samples.map((_, j) => j > 5), conc: samples.map((_, j) => 2 + j), method, threshold: 0.1, remove: ['T1', 'T3'], removeControls, controlCol: 'type x', concCol: 'ng ul' });
  }
  for (const [metric, norm] of [['Bray-Curtis', 'rarefy'], ['Bray-Curtis', 'prop'], ['Jaccard', 'rarefy'], ['Jaccard', 'prop'], ['Aitchison', '']]) {
    const Y = Array.from({ length: 12 }, () => ids(6).map(() => Math.floor(rnd() * 90)));
    out[`beta-${metric}-${norm}`] = betaDistanceScript({ taxa: Y.map((_, i) => 'T' + i), samples: ids(6), Y, metric, norm, depth: 100, seed: 42, minPrev: 0.1, pseudo: 0.5 });
  }
  for (const isKO of [false, true]) for (const file of ['my table.csv', '']) {
    out[`volcano${isKO ? '-ko' : ''}${file ? '' : '-nofile'}`] = { text: buildRScript('Taxon id', 'lfc', 'q value', '1.00', 0.05, file, isKO), dataFiles: [] };
  }
  return out;
}

/** Separa un script de R en código (con las cadenas vacías), cadenas y comentarios. */
function splitR(text) {
  const strings = [], comments = [];
  const code = text.replace(/"(?:\\[\s\S]|[^"\\])*"|`[^`]*`|#[^\n]*/g, (m) => {
    if (m[0] === '#') { comments.push(m.replace(/^#+\s*/, '')); return ''; }
    if (m[0] === '`') return m;
    strings.push(m.slice(1, -1)); return '""';
  });
  return { code: code.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n'), strings, comments };
}

const byLang = {};
for (const { code } of LANGS) { setLang(code); byLang[code] = variants(); }
setLang('es');
const names = Object.keys(byLang.es);
const others = LANGS.map((l) => l.code).filter((c) => c !== 'es');

console.log('\n--- ' + names.length + ' scripts en ' + LANGS.length + ' idiomas ---');
for (const lang of others) {
  const diff = names.filter((n) => splitR(byLang[lang][n].text).code !== splitR(byLang.es[n].text).code
    || JSON.stringify(byLang[lang][n].dataFiles) !== JSON.stringify(byLang.es[n].dataFiles));
  check(lang + ': mismo código y mismos archivos de datos que en español', !diff.length, diff.join(', '));
  const same = names.filter((n) => byLang[lang][n].text === byLang.es[n].text);
  check(lang + ': el texto sí cambia', !same.length, same.join(', '));
}

const spanish = new Set();
names.forEach((n) => {
  const { strings, comments } = splitR(byLang.en[n].text);
  // las llamadas citadas en un comentario (write.tree(arbol…)) y los nombres de archivo son código
  // y las fórmulas de R («~ grupo + cov1») también
  strings.filter((x) => !x.startsWith('~ ')).concat(comments).map((c) => c.replace(/\b[\w.]+\([^)]*\)|\w+\.(tsv|csv)\b/g, '')).filter(looksSpanish).forEach((x) => spanish.add(x));
});
check('en inglés no queda nada en español', !spanish.size, [...spanish].slice(0, 8).join(' | '));

const specs = (s) => (s.match(/%(?:\.\d+)?[a-z%]/g) || []).join(' ');
const badSpecs = [], multiline = [];
for (const key of Object.keys(es.rs)) for (const lang of others) {
  if (key.startsWith('out') && specs(tIn(lang, 'rs.' + key)) !== specs(es.rs[key])) badSpecs.push(lang + ' ' + key);
  if (/[\r\n]/.test(tIn(lang, 'rs.' + key))) multiline.push(lang + ' ' + key);
}
check('sprintf(): mismos códigos y en el mismo orden', !badSpecs.length, badSpecs.join(', '));
check('ninguna traducción lleva saltos de línea', !multiline.length, multiline.join(', '));

if (hasR()) {
  console.log('\n--- en R ---');
  const dir = mkdtempSync(join(tmpdir(), 'bioincode-rlangs-'));
  LANGS.forEach(({ code }) => names.forEach((n) => writeFileSync(join(dir, n + '.' + code + '.R'), byLang[code][n].text)));
  const r = (script) => {
    const file = join(dir, 'probe.r');
    writeFileSync(file, script);
    try { return execFileSync('Rscript', [file], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
    catch (e) { return 'R: ' + String(e.stderr).slice(-300); }
  };
  const loop = (pattern, expr) => `for (f in list.files(pattern = ${JSON.stringify(pattern)})) tryCatch(${expr}, error = function(e) cat(f, conditionMessage(e), "\\n"))`;
  const bad = r(loop('[.]R$', 'invisible(parse(f, encoding = "UTF-8"))'));
  check('parse() acepta los ' + names.length * LANGS.length + ' scripts', bad === '', bad.slice(0, 400));
  if (hasRPackage('vegan') && hasRPackage('ape')) {
    const run = ['alpha-welch', 'alpha-anova-tukey', 'alpha-welch-anova-gh', 'alpha-chao1-12', 'permanova-0', 'rda-hellinger-0', 'cca-0', 'corr-spearman', 'tree-jc-midpoint'];
    const out = r('pdf(NULL)\n' + loop('^(' + run.join('|') + ')[.](' + others.join('|') + ')[.]R$',
      'invisible(capture.output(suppressWarnings(source(f, local = new.env(), encoding = "UTF-8"))))'));
    check('se ejecutan sin error ' + run.length + ' scripts en ' + others.join(', '), out === '', out.slice(0, 400));
  }
  if (hasRPackage('vegan')) {
    const run = Object.keys(constrainedF).filter((n) => !/unequal|mixed/.test(n));
    const all = run.concat('rda-test-unequal', 'dbrda-test-mixed');
    const out = r('pdf(NULL)\nfor (n in c(' + all.map((n) => JSON.stringify(n)).join(', ') + ')) { e <- new.env(); invisible(capture.output(suppressWarnings(source(paste0(n, ".es.R"), local = e, encoding = "UTF-8")))); cat(n, if (is.null(e$prueba_modelo)) "sin" else format(e$prueba_modelo$F[1], digits = 15), "\\n") }');
    const got = Object.fromEntries(out.split('\n').map((l) => l.trim().split(' ')));
    const off = run.filter((n) => !(Math.abs(Number(got[n]) - constrainedF[n]) < 1e-6 * Math.abs(constrainedF[n])));
    check('el F del modelo en R es el de la app (' + run.length + ' scripts de RDA y dbRDA)', !off.length, off.length ? off.join(', ') + ' | ' + out.slice(0, 500) : '');
    check('sin test cuando vegan no puede repartir los bloques o hay mezcla', got['rda-test-unequal'] === 'sin' && got['dbrda-test-mixed'] === 'sin', out.slice(-200));
  }
} else console.log('  (sin R: no se comprueba parse())');

check('t() sigue en español al terminar', t('rs.secData') === es.rs.secData);
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
