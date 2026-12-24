// tests/untrusted-export.mjs — lo que la app DESCARGA a partir de nombres que
// vienen del archivo del usuario no debe ejecutar nada al abrirlo:
//   · scripts de R: un nombre de columna no puede salirse de su cadena o comentario
//   · CSV: una celda no puede llegar a Excel como fórmula
//   · sesión .json: un archivo dañado no borra la sesión abierta
//
//   node tests/untrusted-export.mjs

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { hasR } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };

const { alphaScript, permanovaScript } = await import('../js/lib/rScriptBuilders.js');
const { buildRScript } = await import('../js/modules/differentialAbundance.js');
const { toDelimitedText, neutralizeFormula } = await import('../js/lib/csv.js');

console.log('\n--- scripts de R con nombres hostiles ---');
// Cada variante intenta cerrar la cadena o el comentario y ejecutar PWN.
const PWN = 'stop_pwned(1)';
const EVIL = [
  'a\n' + PWN + '\n#',
  'a\r' + PWN + '\r#',
  'a"); ' + PWN + '; ("',
  'a\\"); ' + PWN + '; ("',
  "a'); " + PWN + "; ('",
  'a`; ' + PWN + '; `',
];
const ids = Array.from({ length: 12 }, (_, i) => 's' + i);
const build = {
  volcano: (x) => buildRScript(x, x, x, '1.00', 0.05, x, false),
  alfa: (x) => alphaScript({
    metricName: x, kind: 'shannon', computed: false, groupCol: x, groupOrder: [x, 'b'],
    testChoice: 'kruskal-dunn', overridden: false, adjust: 'BH', threshold: 0.05,
    rows: ids.map((s, i) => ({ sampleId: s + x, group: i % 2 ? x : 'b', value: i + 1 })),
  }).text,
  permanova: (x) => permanovaScript({
    metricName: x, groupCol: x, sampleIds: ids.map((s) => s + x), groups: ids.map((_, i) => (i % 2 ? x : 'b')),
    permutations: 9, seed: 1, nDropped: 0, matrix: ids.map((_, i) => ids.map((__, j) => Math.abs(i - j))),
  }).text,
};
// Se comprueba con el analizador del propio R: el código inyectado no aparece
// como llamada. Sin R, al menos ninguna línea empieza por él.
const dir = mkdtempSync(join(tmpdir(), 'bioincode-untrusted-'));
const PROBE = 'e <- parse(commandArgs(TRUE)[1], encoding = "UTF-8"); cat("stop_pwned" %in% all.names(e))';
for (const [name, fn] of Object.entries(build)) {
  EVIL.forEach((x, i) => {
    const text = fn(x);
    const file = join(dir, name + i + '.R');
    writeFileSync(file, text);
    let ok = !text.split(/[\r\n]/).some((l) => l.trimStart().startsWith('stop_pwned'));
    let extra = '';
    if (ok && hasR()) {
      try {
        ok = execFileSync('Rscript', ['-e', PROBE, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() === 'FALSE';
      } catch (e) { ok = false; extra = String(e.stderr).slice(0, 200); }
    }
    check(name + ' · ' + JSON.stringify(x), ok, extra);
  });
}
check('el volcano admite columnas con espacios',
  buildRScript('Mi taxón', 'log2 FC', 'p adj', '1.00', 0.05, 'mi tabla.csv', false).includes('res[["log2 FC"]]'));

console.log('\n--- CSV: fórmulas ---');
['=1+1', '@SUM(A1)', "+cmd|' /C calc'!A0", '-2+3+cmd|x', '=HYPERLINK("http://x")', '  =1+1']
  .forEach((s) => check('se neutraliza ' + JSON.stringify(s), neutralizeFormula(s) === "'" + s));
['-80C', '+control', '-', '-1.5', '+', 'g__Bacillus', '', '-1e-5']
  .forEach((s) => check('se deja igual ' + JSON.stringify(s), neutralizeFormula(s) === s));
check('toDelimitedText lo aplica en cabecera y celdas, y no toca números',
  toDelimitedText(['=a', 'n'], [{ '=a': '=b', n: -3 }], ',').trim().split(/\r?\n/).join('|') === "'=a,n|'=b,-3");

console.log('\n--- informe HTML descargado ---');
check('lleva una CSP que no deja ejecutar scripts ni salir a la red',
  /http-equiv="Content-Security-Policy" content="default-src \\'none\\';/.test(readFileSync(new URL('../js/modules/informe.js', import.meta.url), 'utf8')));

console.log('\n--- sesión dañada ---');
const { state } = await import('../js/state.js');
const { importSession } = await import('../js/lib/session.js');
const good = { schemaVersion: 1, state: { files: [{ id: 'z', name: 'a.tsv', size: 3 }], metadata: { sourceFileId: 'z', headers: ['id'], rows: [{ id: 's1' }] } } };
check('una sesión correcta entra y se reasignan los ids',
  importSession(good).ok && state.metadata.rows.length === 1 && state.metadata.sourceFileId === 'f1');

const root = {};
let node = root;
for (let i = 0; i < 200000; i++) { node.y = {}; node = node.y; }
const r = importSession({ state: { metadata: root } });
check('una sesión imposible de recorrer se rechaza sin borrar la actual',
  !r.ok && !!state.metadata && state.metadata.rows.length === 1, r.warnings.join(' '));

const bad = importSession({ state: { metadata: { headers: 'x', rows: 'y' }, taxonomy: 7, files: [{ name: { a: 1 }, size: '<b>' }] } });
check('los huecos con forma incorrecta se descartan y se avisa',
  bad.ok && state.metadata === null && state.taxonomy === null && bad.warnings.filter((w) => w.includes('descartado')).length === 2);
check('nombre y tamaño de archivo salen siempre con su tipo', typeof state.files[0].name === 'string' && state.files[0].size === 0);
importSession({ state: { files: [{ name: 'a', sha256: '<b>' }, { name: 'b', sha256: 'a'.repeat(64) }] } });
check('una huella que no es SHA-256 se descarta', state.files[0].sha256 === undefined && state.files[1].sha256 === 'a'.repeat(64));
importSession(JSON.parse('{"state":{"metadata":{"headers":["id"],"rows":[{"id":"s","__proto__":{"pwn":1}}]}}}'));
check('__proto__ en el JSON no altera los objetos', state.metadata.rows[0].pwn === undefined && ({}).pwn === undefined);

console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
