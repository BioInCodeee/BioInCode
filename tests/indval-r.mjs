// tests/indval-r.mjs — GOLDEN de IndVal.g contra indicspecies::multipatt (con
// las mismas permutaciones) y del núcleo contra microbiome::core_members.
//
//   R_LIBS=$HOME/.local/share/bioincode-dev/rlib node tests/indval-r.mjs

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasR, hasRPackage, skip } from './lib/env.mjs';
const { indvalTest } = await import('../js/lib/indval.js');
const { indvalScript } = await import('../js/lib/rScriptBuilders.js');
const { coreAnalysis } = await import('../js/lib/core.js');
const { mulberry32 } = await import('../js/lib/groupBoxplot.js');

if (!hasR()) skip('no hay Rscript');
if (!['indicspecies', 'jsonlite'].every(hasRPackage)) skip('faltan indicspecies/jsonlite');

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

const dir = mkdtempSync(join(tmpdir(), 'bioincode-indval-'));
const R = (code, input) => {
  writeFileSync(join(dir, 'in.json'), JSON.stringify(input));
  writeFileSync(join(dir, 's.R'), 'd <- jsonlite::fromJSON("in.json")\n' + code + '\nwriteLines(as.character(jsonlite::toJSON(out, digits = NA)), "out.json")');
  execFileSync('Rscript', ['s.R'], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
  return JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
};

const rnd = mulberry32(2025);
const n = 36, T = 30;
const groups = Array.from({ length: n }, (_, i) => ['a', 'b', 'c'][(i >> 2) % 3]);
const block = groups.map((_, i) => 'P' + (i >> 2));
const rel = Array.from({ length: n }, (_, i) => {
  const v = Array.from({ length: T }, (_, j) => (rnd() < 0.3 + (j % 5) * 0.12 ? 0 : Math.floor(rnd() * 100 * (j < 6 && groups[i] === ['a', 'b', 'c'][j % 3] ? 5 : 1))));
  const s = v.reduce((a, b) => a + b, 0);
  return v.map((x) => x / s);
});

for (const [name, spec] of [['sin bloque', { g: groups, b: null }], ['pilas enteras', { g: groups, b: block }], ['dentro de la pila', { g: groups.map((_, i) => ['a', 'b'][i % 2]), b: block }]]) {
  const r = indvalTest({ rel, groups: spec.g, block: spec.b, permutations: 999, seed: 7, keepOrders: true });
  const out = R('suppressMessages(library(indicspecies))\nx <- d$x\nm <- multipatt(x, d$g, duleg = TRUE, control = NULL, permutations = d$orders + 1L)\n' +
    // p con el estadístico de multipatt reparto a reparto y empates con tolerancia:
    // su «>=» exacto pierde los repartos que solo cambian los nombres de grupo
    'veces <- rep(1, ncol(x))\n' +
    'for (i in seq_len(nrow(d$orders))) veces <- veces + (multipatt(x, d$g[d$orders[i, ] + 1L], duleg = TRUE, control = how(nperm = 1))$sign$stat >= m$sign$stat - 1e-10)\n' +
    'p <- veces / (1 + nrow(d$orders))\n' +
    'out <- list(A = unname(m$A), B = unname(m$B), stat = m$sign$stat, group = m$sign$index, p = p, q = p.adjust(p, "BH"), propio = m$sign$p.value)',
  { x: rel.map((row) => r.rows.map((t) => row[t.taxon])), g: spec.g, orders: r.orders });
  const gi = (g) => r.groups.indexOf(g);
  const d = Math.max(...r.rows.map((t, j) => Math.max(Math.abs(t.stat - out.stat[j]), Math.abs(t.A - out.A[j][gi(t.group)]), Math.abs(t.B - out.B[j][gi(t.group)]))));
  check(`${name} (${r.rows.length} taxones): mismos A, B y √IndVal (máx. dif. ${d.toExponential(1)})`, d < 1e-10);
  check(`${name}: mismo grupo`, r.rows.every((t, j) => gi(t.group) === out.group[j] - 1));
  const dp = Math.max(...r.rows.map((t, j) => Math.abs(t.p - out.p[j]))), dq = Math.max(...r.rows.map((t, j) => Math.abs(t.q - out.q[j])));
  check(`${name}: mismos p y q con las mismas permutaciones (máx. dif. ${dp.toExponential(1)})`, dp < 1e-12 && dq < 1e-12);
  check(`${name}: el p que imprime multipatt nunca es mayor`, r.rows.every((t, j) => out.propio[j] <= t.p + 1e-12));
}

// el script descargable corre tal cual y da los mismos A, B y √IndVal; el p, con otra
// secuencia de azar, se parece
for (const [scheme, g, b] of [['free', groups, null], ['between', groups, block], ['within', groups.map((_, i) => ['a', 'b'][i % 2]), block]]) {
  const r = indvalTest({ rel, groups: g, block: b, permutations: 999, seed: 7 });
  const taxa = Array.from({ length: T }, (_, j) => 'g__T "' + j + '" ñ');
  const s = indvalScript({ level: '6', groupCol: 'lote', blockCol: b ? 'pila' : '', scheme, permutations: 999, minPrev: 0.1, threshold: 0.05,
    sampleIds: rel.map((_, i) => 'S-' + i), groups: g, blocks: b, groupOrder: r.groups, taxa, rel });
  writeFileSync(join(dir, 'script.R'), s.text);
  s.dataFiles.forEach((f) => writeFileSync(join(dir, f.filename), f.text));
  writeFileSync(join(dir, 'probe.R'), 'invisible(capture.output(source("script.R")))\nwriteLines(as.character(jsonlite::toJSON(resultado, digits = NA)), "out.json")');
  execFileSync('Rscript', ['probe.R'], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] });
  const out = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
  const same = out.length === r.rows.length && out.every((o, j) => o.taxon === taxa[r.rows[j].taxon] && o.grupo === r.rows[j].group && Math.abs(o.estadistico - r.rows[j].stat) < 1e-10);
  const dp = Math.max(...out.map((o, j) => Math.abs(o.p - r.rows[j].p)));
  check(`script descargable (${scheme}): mismos taxones, grupo y √IndVal`, same, String(out.length));
  check(`script descargable (${scheme}): p a menos de 0,06 del de la app`, dp < 0.06, dp.toFixed(3));
}

if (hasRPackage('microbiome')) {
  for (const [det, prev] of [[0.001, 0.8], [0.02, 0.5], [0, 0.9]]) {
    const r = coreAnalysis({ rel, detection: det, prevalence: prev });
    const out = R('suppressMessages(library(microbiome))\nx <- t(d$x); rownames(x) <- seq_len(nrow(x))\n' +
      'out <- list(core = as.integer(core_members(x, detection = d$det, prevalence = d$prev, include.lowest = d$det > 0)))', { x: rel, det, prev });
    const want = out.core.map((i) => i - 1).sort((a, b) => a - b);
    check(`núcleo (detección ${det}, prevalencia ${prev}): ${r.core.length} taxones, los mismos que core_members`, JSON.stringify(r.core) === JSON.stringify(want), JSON.stringify([r.core, want]));
  }
} else console.log('(sin microbiome: no se compara el núcleo)');

console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
