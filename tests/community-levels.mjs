// js/lib/community.js: niveles taxonómicos derivados de la tabla de conteos y la taxonomía.
//
//   node tests/community-levels.mjs
//
// QIIME2 no está instalado aquí: no se pudo comparar con `qiime taxa collapse`. El GOLDEN está escrito a mano
// siguiendo su criterio (rangos sin espacios, relleno con «__», suma de los ASV con la misma cadena) y se
// contrasta con una reimplementación en R base (strsplit, trimws, rowsum) cuando hay R.

import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collapseLevels, communityLevels, levelKeys } from '../js/lib/community.js';
import { state } from '../js/state.js';
import { hasR, rRun } from './lib/env.mjs';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  ' + extra : '')); if (!ok) failed = true; };
const J = JSON.stringify;

// ---- entrada sintética: 3 muestras con id numérico, 9 ASV ----
const samples = ['1', '2', '3'];
const asv = {
  a1: [1, 2, 3], a2: [10, 20, 30], a3: [100, 200, 300], a4: [1000, 0, 5], a5: [7, 0, 0],
  a6: [0, 4, 0], a7: [2, 2, 2], a8: [3, 0, 1], a9: [5, 5, 5],
};
const tax = {
  a1: 'd__B;p__F;c__C;o__O;f__Fa;g__G1;s__S1',
  a2: 'd__B;p__F;c__C;o__O;f__Fa;g__G1;s__S2',
  a3: 'd__B;p__F;c__C;o__O;f__Fa;g__G2;s__',            // especie vacía
  a4: 'd__B; p__F; c__C ;o__O;f__Fa; g__',                // espacios y género vacío, sin especie
  a5: 'd__B;p__F;c__C;o__O',                              // linaje corto
  a6: 'd__A;p__X',
  a7: 'Unassigned',
  // a8 no está en la taxonomía
  a9: ' d__B; p__F; c__C ; o__O ;f__Fa;g__G1;s__S1 ',     // igual que a1 salvo los espacios
};
const counts = {
  headers: ['#OTU ID', ...samples], taxonKey: '#OTU ID', sourceFileId: 'f1',
  rows: Object.entries(asv).map(([k, v]) => ({ '#OTU ID': k, ...Object.fromEntries(samples.map((s, i) => [s, String(v[i])])) })),
};
const taxonomy = {
  headers: ['Feature ID', 'Taxon', 'Confidence'],
  rows: Object.entries(tax).map(([k, v]) => ({ 'Feature ID': k, Taxon: v, Confidence: '0.9' })),
};

// ---- GOLDEN a mano: columna -> [S1, S2, S3] ----
const B = 'd__B;p__F;c__C;o__O';
const GOLDEN = {
  1: { 'd__B': [1123, 227, 343], 'd__A': [0, 4, 0], 'Unassigned': [5, 2, 3] },
  3: { 'd__B;p__F;c__C': [1123, 227, 343], 'd__A;p__X;__': [0, 4, 0], 'Unassigned;__;__': [5, 2, 3] },
  5: { [B + ';f__Fa']: [1116, 227, 343], [B + ';__']: [7, 0, 0], 'd__A;p__X;__;__;__': [0, 4, 0], 'Unassigned;__;__;__;__': [5, 2, 3] },
  6: {
    [B + ';f__Fa;g__G1']: [16, 27, 38], [B + ';f__Fa;g__G2']: [100, 200, 300], [B + ';f__Fa;g__']: [1000, 0, 5],
    [B + ';__;__']: [7, 0, 0], 'd__A;p__X;__;__;__;__': [0, 4, 0], 'Unassigned;__;__;__;__;__': [5, 2, 3],
  },
  7: {
    [B + ';f__Fa;g__G1;s__S1']: [6, 7, 8], [B + ';f__Fa;g__G1;s__S2']: [10, 20, 30], [B + ';f__Fa;g__G2;s__']: [100, 200, 300],
    [B + ';f__Fa;g__;__']: [1000, 0, 5], [B + ';__;__;__']: [7, 0, 0], 'd__A;p__X;__;__;__;__;__': [0, 4, 0],
    'Unassigned;__;__;__;__;__;__': [5, 2, 3],
  },
};
const totals = [1128, 233, 346];

const asMap = (tbl) => {
  const m = {};
  tbl.headers.slice(1).forEach((h) => { m[h] = tbl.rows.map((r) => r[h]); });
  return m;
};

console.log('--- 1. Colapso contra el GOLDEN escrito a mano ---');
const C = collapseLevels(counts, taxonomy);
check('niveles 1 a 7', J(Object.keys(C.levels)) === '["1","2","3","4","5","6","7"]', J(Object.keys(C.levels)));
check('total 9 ASV, 1 sin taxonomía', C.total === 9 && C.unmatched === 1, `total=${C.total} unmatched=${C.unmatched}`);
for (const lv of Object.keys(GOLDEN)) {
  const got = asMap(C.levels[lv]);
  check(`nivel ${lv}: mismas columnas y valores`, J(Object.keys(got).sort()) === J(Object.keys(GOLDEN[lv]).sort()) && Object.keys(got).every((k) => J(got[k]) === J(GOLDEN[lv][k])), J(Object.keys(got).length) + ' columnas');
}
check('forma: primera columna «index» con el id de muestra como texto', C.levels[6].headers[0] === 'index' && J(C.levels[6].rows.map((r) => r.index)) === '["1","2","3"]');
for (let n = 1; n <= 7; n++) {
  const sums = C.levels[n].rows.map((r) => C.levels[n].headers.slice(1).reduce((a, h) => a + r[h], 0));
  check(`nivel ${n}: total por muestra conservado`, J(sums) === J(totals), J(sums));
}
check('conteos, no porcentajes', C.levels[1].rows[0]['d__B'] === 1123);
check('«g__» vacío no se junta con el relleno «__» (como qiime)', 'd__B;p__F;c__C;o__O;f__Fa;g__' in asMap(C.levels[6]) && 'd__B;p__F;c__C;o__O;__;__' in asMap(C.levels[6]));

console.log('--- 2. Casos límite ---');
{
  const lin = { headers: ['id', 'S1', 'S2'], taxonKey: 'id', rows: [{ id: 'k__A;p__X', S1: '1', S2: '2' }, { id: 'k__A;p__X ; c__Y', S1: '3', S2: '4' }, { id: 'k__B', S1: '5', S2: '6' }] };
  const L = collapseLevels(lin, null);
  check('nombres que ya son linajes: no hace falta taxonomía', L && L.unmatched === 0 && J(asMap(L.levels[2])) === J({ 'k__A;p__X': [4, 6], 'k__B;__': [5, 6] }), L && J(asMap(L.levels[2])));
  check('sin taxonomía ni linajes: null', collapseLevels(counts, null) === null && collapseLevels(counts, { headers: ['a', 'b'], rows: [] }) === null);
  check('sin conteos: null', collapseLevels(null, taxonomy) === null);
  const bad = { ...counts, rows: [{ '#OTU ID': 'a1', '1': 'x', '2': '', '3': '4' }] };
  check('celdas no numéricas valen 0', J(asMap(collapseLevels(bad, taxonomy).levels[1]).d__B) === '[0,0,4]');
  const none = collapseLevels({ ...counts, rows: [{ '#OTU ID': 'zzz', '1': '2', '2': '3', '3': '4' }] }, taxonomy);
  check('ningún ASV en la taxonomía: todo «Unassigned» y unmatched = total', none.unmatched === 1 && J(Object.keys(none.levels)) === '["1"]' && none.levels[1].headers[1] === 'Unassigned');
}

console.log('--- 3. communityLevels(): lo subido manda, memoria por identidad ---');
{
  state.taxaBarplot = null; state.taxaCounts = null; state.taxonomy = null;
  check('sin nada: null', communityLevels() === null);
  state.taxaCounts = counts;
  check('solo conteos sin linajes: null', communityLevels() === null);
  state.taxonomy = taxonomy;
  const a = communityLevels();
  check('derivado, con marca y sourceFileId', a && a.derived === true && a.sourceFileId === 'f1' && a.total === 9 && a.unmatched === 1 && levelKeys(a).length === 7);
  check('misma identidad de entrada: mismo objeto (memoria)', communityLevels() === a);
  state.taxonomy = { ...taxonomy };
  const b = communityLevels();
  check('cambia la taxonomía: se recalcula', b !== a && b.derived);
  state.taxaCounts = { ...counts };
  check('cambian los conteos: se recalcula', communityLevels() !== b);
  const up = { sourceFileId: 'up', levels: { 6: { headers: ['index', 'x'], rows: [{ index: 'S1', x: '1' }] } } };
  state.taxaBarplot = up;
  check('si hay barplot subido, ese mismo objeto', communityLevels() === up && !communityLevels().derived);
  state.taxaBarplot = null;
  check('al quitarlo vuelve lo calculado', communityLevels() && communityLevels().derived === true);
  check('no escribe en state', state.taxaBarplot === null);
  state.taxaCounts = null; state.taxonomy = null;
}

console.log('--- 4. Contra una reimplementación en R base ---');
if (!hasR()) {
  console.log('  R no disponible: se omite (queda el GOLDEN a mano)');
} else {
  const dir = mkdtempSync(join(tmpdir(), 'qlcomm-'));
  const cf = join(dir, 'counts.tsv'), tf = join(dir, 'tax.tsv');
  writeFileSync(cf, ['id\t' + samples.join('\t'), ...Object.entries(asv).map(([k, v]) => k + '\t' + v.join('\t'))].join('\n') + '\n');
  writeFileSync(tf, ['id\ttaxon', ...Object.entries(tax).map(([k, v]) => k + '\t' + v)].join('\n') + '\n');
  const script = `
    cnt <- read.delim(${J(cf)}, check.names=FALSE, colClasses=c("character", rep("numeric", ${samples.length})))
    tx <- read.delim(${J(tf)}, stringsAsFactors=FALSE, quote="")
    lin <- tx$taxon[match(cnt$id, tx$id)]; lin[is.na(lin)] <- "Unassigned"
    parts <- lapply(strsplit(lin, ";", fixed=TRUE), trimws)
    maxl <- max(vapply(parts[lin != "Unassigned"], length, 1L))
    out <- list()
    for (L in 1:maxl) {
      key <- vapply(parts, function(p) { p <- p[seq_len(min(length(p), L))]; paste(c(p, rep("__", L - length(p))), collapse=";") }, "")
      m <- rowsum(as.matrix(cnt[, -1]), key, reorder=TRUE)
      out[[L]] <- paste0(L, "|", rownames(m), "|", apply(m, 1, paste, collapse=","))
    }
    cat(unlist(out), sep="\\n")`;
  try {
    const rLines = new Set(rRun(script).trim().split('\n'));
    const jsLines = new Set();
    for (const lv of Object.keys(C.levels)) {
      const m = asMap(C.levels[lv]);
      for (const k of Object.keys(m)) jsLines.add(lv + '|' + k + '|' + m[k].join(','));
    }
    const onlyR = [...rLines].filter((l) => !jsLines.has(l)), onlyJs = [...jsLines].filter((l) => !rLines.has(l));
    check(`R base y JS dan las mismas ${jsLines.size} filas nivel|linaje|conteos`, !onlyR.length && !onlyJs.length && rLines.size === jsLines.size, J({ soloR: onlyR, soloJS: onlyJs }));
  } catch (e) {
    check('R base se ejecutó', false, String(e.message || e).split('\n')[0]);
  }
}

console.log('--- 5. Rendimiento: 10.000 ASV × 60 muestras × 7 niveles ---');
{
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const S = Array.from({ length: 60 }, (_, i) => 'M' + (i + 1));
  const pick = (p, n) => p + Math.floor(rnd() * n);
  const rows = []; const trows = [];
  for (let i = 0; i < 10000; i++) {
    const r = { id: 'asv' + i };
    S.forEach((s) => { r[s] = rnd() < 0.8 ? '0' : String(Math.floor(rnd() * 500)); });
    rows.push(r);
    const depth = 3 + Math.floor(rnd() * 5);
    const ranks = ['d__' + pick('D', 2), 'p__' + pick('P', 10), 'c__' + pick('C', 20), 'o__' + pick('O', 40), 'f__' + pick('F', 80), 'g__' + pick('G', 150), 's__' + pick('S', 300)];
    trows.push({ 'Feature ID': 'asv' + i, Taxon: ranks.slice(0, depth).join(';') });
  }
  const big = { headers: ['id', ...S], taxonKey: 'id', rows };
  const t0 = performance.now();
  const BIG = collapseLevels(big, { headers: ['Feature ID', 'Taxon'], rows: trows });
  const tCall = performance.now() - t0;
  for (let n = 1; n <= 7; n++) { const t = BIG.levels[n]; if (!t.rows.length) throw new Error('nivel vacío'); }
  const tAll = performance.now() - t0;
  console.log(`  collapseLevels: ${tCall.toFixed(0)} ms; con los 7 niveles pedidos: ${tAll.toFixed(0)} ms`);
  // ~350 ms en local; el límite solo busca que nadie lo haga cuadrático (el runner de GitHub es lento)
  check('los 7 niveles en menos de 3 s', tAll < 3000, tAll.toFixed(0) + ' ms');
  const tot = (n) => BIG.levels[n].rows.map((r) => BIG.levels[n].headers.slice(1).reduce((a, h) => a + r[h], 0));
  check('totales por muestra iguales en el nivel 1 y el 7', J(tot(1)) === J(tot(7)));
}

// Nombre corto: los rangos vacíos no dejan «__» en la leyenda
{
  const { shortTaxonName } = await import('../js/lib/taxonLabel.js');
  for (const [full, want] of [
    ['d__Bacteria;p__Firmicutes;g__Bacillus', 'Bacillus'], ['Bacillus', 'Bacillus'], ['g__Bacillus', 'Bacillus'],
    ['d__Bacteria;f__Rhizobiaceae;__', 'Rhizobiaceae (sin clasificar)'], ['d__Bacteria;f__Rhizobiaceae;g__', 'Rhizobiaceae (sin clasificar)'],
    ['d__Bacteria;f__Rhizobiaceae;g__uncultured', 'Rhizobiaceae (uncultured)'], ['D_0__Bacteria;D_1__Firmicutes', 'Firmicutes'],
    ['Unassigned;__;__', 'Unassigned'], ['d__Bacteria;__;__', 'Bacteria (sin clasificar)'], ['', 'Sin clasificar'], ['__', 'Sin clasificar'], ['g__uncultured', 'uncultured'],
  ]) check(`etiqueta de «${full}»`, shortTaxonName(full) === want, shortTaxonName(full));
}

console.log(failed ? '\nFAIL' : '\nPASS');
process.exit(failed ? 1 : 0);
