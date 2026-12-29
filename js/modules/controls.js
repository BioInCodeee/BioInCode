// «Controles y limpieza» (#/controles): señala taxones que parecen
// contaminantes con el método de decontam (js/lib/decontam.js), deja quitar
// cloroplastos, mitocondrias y sin asignar, y entrega la tabla limpia. No quita
// nada que el usuario no haya dejado marcado.

import { state, subscribe, setSlot, registerFile, removeFile } from '../state.js';
import { t, getLang } from '../lib/i18n.js';
import { escapeHtml, svgEl, delegateHover } from '../lib/dom.js';
import { showTooltip, hideTooltip } from '../lib/tooltip.js';
import { toDelimitedText } from '../lib/csv.js';
import { downloadText, rScriptControls, R_EMBED_MAX_ROWS } from '../lib/rScript.js';
import { matchSampleId } from '../lib/sampleMatch.js';
import { countTables } from '../lib/lindaData.js';
import { contaminants, shuffleBaseline, detectionLimit } from '../lib/decontam.js';
import { flagTaxa, FLAG_ORDER } from '../lib/taxonFlags.js';
import { decontamScript } from '../lib/decontamRScript.js';
import { controlsExample } from '../lib/controlsExample.js';
import { methodNotice } from '../lib/methodEquivalence.js';
import { glossaryLinkHtml } from '../lib/glossaryLink.js';
import { mountExampleButtons } from '../lib/exampleData.js';
import { attachChartEditor } from '../lib/chartEditor.js';

// Solo estas palabras (con cifras detrás): «control» a secas suele ser el tratamiento testigo.
export const BLANK_RE = /(^|[^\p{L}])(blank|blanco|ntc|neg|negative|negativo|no[\s_-]?template|extraction[\s_-]?control|pcr[\s_-]?control)(?=$|[^\p{L}])/iu;

const SHUFFLES = 200;
const SEED = 42;
const LIST_CAP = 300;
const ABUNDANT = 0.01;
const GROUPS_ON = { chloroplast: true, mitochondria: true, eukaryote: false, unassigned: false };

const cell = (row, col) => String(row[col] ?? '').trim();
const num = (s) => Number(String(s).trim().replace(/^(-?\d+),(\d+)$/, '$1.$2'));
const fmtP = (p) => (Number.isNaN(p) ? '–' : p < 0.001 ? p.toExponential(1) : p.toFixed(3));

// Una columna de ADN suele traer algún «NA» o «<0,1» en los blancos: basta con que la mitad sean números.
const NUMERIC_SHARE = 0.5;
const CONC_RE = /conc|adn|dna|qubit|nanodrop|picogreen|ng[\W_]*(per[\W_]*)?[uµμ]l/i;

/** Copia sobrescrita por «Usar la tabla limpia»: sobrevive a salir y volver al módulo. */
let stash = null; // { original, newId, current }

/** La tabla cargada por el usuario, también cuando la app está usando la limpia. */
const loadedCounts = () => (stash && state.taxaCounts === stash.current ? stash.original : state.taxaCounts);

/**
 * Opciones y taxones marcados. Viven fuera de render() para que lo elegido siga
 * en pantalla después de usar la tabla limpia o de volver al módulo; se
 * reinician cuando cambia alguno de los archivos de `src`.
 */
const opt = { src: [], ctlNames: new Set(), ctlValues: new Set(), sel: new Set(), msg: '' };

/** Qué tabla se analiza: la de conteos completa; si no, el nivel más fino con conteos. */
export function pickTable(st) {
  const source = stash && st.taxaCounts === stash.current ? { ...st, taxaCounts: stash.original } : st;
  const tables = countTables(source);
  const counts = tables.find((x) => x.kind === 'counts' && x.isCounts);
  if (counts) return { table: counts, fromState: true, counts: true };
  const levels = tables.filter((x) => x.kind === 'level' && x.isCounts);
  if (levels.length) return { table: levels[levels.length - 1], fromState: false, counts: true };
  return tables.length ? { table: tables[0], fromState: tables[0].kind === 'counts', counts: false } : null;
}

function metaLookup(meta, samples) {
  if (!meta) return () => null;
  const byId = new Map(meta.rows.map((r) => [cell(r, meta.sampleIdKey), r]).filter(([id]) => id));
  const ids = [...byId.keys()];
  return (sid) => { const k = matchSampleId(ids, String(sid).trim()); return k == null ? null : byId.get(k); };
}

// «negativo» en una columna que también dice «positivo» es un resultado clínico, no un blanco
const POSITIVE_RE = /^(pos|positive|positivo|\+)$/i;

/** Columna de metadatos con valores de blanco y esos valores; si no hay, los nombres de muestra. */
export function guessControls(meta, samples) {
  if (meta) {
    const rowOf = metaLookup(meta, samples);
    const cols = meta.headers.filter((h) => h !== meta.sampleIdKey);
    for (const col of cols) {
      const vals = [...new Set(samples.map((s) => { const r = rowOf(s); return r ? cell(r, col) : ''; }).filter(Boolean))];
      const hits = vals.filter((v) => BLANK_RE.test(v));
      if (hits.length && hits.length < vals.length && !vals.some((v) => POSITIVE_RE.test(v))) return { mode: 'column', col, values: new Set(hits), names: new Set() };
    }
  }
  const names = new Set(samples.filter((s) => BLANK_RE.test(s)));
  return { mode: names.size || !meta ? 'manual' : 'column', col: null, values: new Set(), names };
}

function emptyState(container) {
  const card = document.createElement('div');
  card.className = 'ql-card ql-panel';
  card.innerHTML =
    '<div class="ql-empty"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M8 15h8"/></svg>' +
    '<h3>' + t('controls.emptyTitle') + '</h3><p>' + t('controls.emptyDesc') + '</p>' +
    '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;"><a href="#/cargar" class="ql-btn">' + t('ui.goLoadData') + '</a></div></div>';
  mountExampleButtons(card.querySelector('.ql-empty'), { synthetic: loadControlsExample, syntheticLabel: t('controls.exSynthLabel'), primary: false });
  container.appendChild(card);
}

/** Ejemplo sintético: conteos, metadatos y taxonomía. */
export function loadControlsExample() {
  const ex = controlsExample();
  const fid = registerFile('ejemplo_controles_sintetico.tsv', 0, t('controls.exNote'));
  setSlot('metadata', { sourceFileId: fid, headers: ex.metaHeaders, rows: ex.metaRows, sampleIdKey: 'SampleID', synthetic: true });
  setSlot('taxonomy', { sourceFileId: fid, headers: ex.taxonomy.headers, rows: ex.taxonomy.rows });
  setSlot('taxaCounts', {
    sourceFileId: fid, headers: ['taxon', ...ex.samples],
    rows: ex.taxa.map((id, i) => Object.fromEntries([['taxon', id], ...ex.samples.map((s, j) => [s, String(ex.Y[i][j])])])), taxonKey: 'taxon',
  });
}

export function render(container) {
  let ctx = null; // { table, meta, rowOf, flags, run, shuffle, ... }
  const editors = [];
  let unsub = null;

  const destroyEditors = () => { while (editors.length) { try { editors.pop().destroy(); } catch (e) { /* ya destruido */ } } };

  function isControlArray(table) {
    if (opt.ctlMode === 'manual') return table.samples.map((s) => opt.ctlNames.has(s));
    const rowOf = ctx.rowOf;
    return table.samples.map((s) => { const r = rowOf(s); return !!r && opt.ctlCol != null && opt.ctlValues.has(cell(r, opt.ctlCol)); });
  }

  function numericCols(meta, table) {
    if (!meta) return [];
    const rowOf = ctx.rowOf;
    return meta.headers.filter((h) => h !== meta.sampleIdKey).filter((c) => {
      const v = table.samples.map((s) => { const r = rowOf(s); return r ? cell(r, c) : ''; }).filter(Boolean);
      const ok = v.filter((x) => Number.isFinite(num(x))).length;
      return ok >= 3 && ok >= v.length * NUMERIC_SHARE;
    });
  }

  /** Recalcula lo que depende de las opciones; la selección de taxones se reinicia si cambian. */
  function compute() {
    const { table } = ctx;
    ctx.isControl = isControlArray(table);
    ctx.conc = null;
    if (opt.method === 'frequency' && opt.concCol) {
      const rowOf = ctx.rowOf;
      ctx.conc = table.samples.map((s) => { const r = rowOf(s); return r ? num(cell(r, opt.concCol)) : NaN; });
    }
    const run = contaminants({ Y: table.Y, samples: table.samples, isControl: ctx.isControl, conc: ctx.conc, method: opt.method, threshold: opt.threshold });
    ctx.run = run;
    ctx.shuffle = run.ok && opt.method === 'prevalence' ? shuffleBaseline({ Y: table.Y, samples: table.samples, isControl: ctx.isControl, threshold: opt.threshold, B: SHUFFLES, seed: SEED }) : null;
    // lecturas: parte de cada taxón en las muestras que no son controles
    const smp = table.samples.map((_, j) => j).filter((j) => !ctx.isControl[j]);
    let tot = 0;
    const per = table.Y.map((r) => { let s = 0; smp.forEach((j) => { s += r[j]; }); tot += s; return s; });
    ctx.share = per.map((v) => (tot ? v / tot : 0));
    const key = [opt.threshold, opt.method, opt.concCol, ctx.isControl.map(Number).join('')].join('|');
    if (key !== opt.key) {
      opt.key = key;
      opt.sel = new Set();
      table.taxa.forEach((_, i) => { if ((run.ok && run.flagged[i]) || opt.groupSel[ctx.flags[i]]) opt.sel.add(i); });
    }
  }

  function cleaned() {
    const { table } = ctx;
    const cols = table.samples.map((_, j) => j).filter((j) => !(opt.removeControls && ctx.isControl[j]));
    const keepRows = [];
    table.Y.forEach((r, i) => { if (!opt.sel.has(i) && cols.some((j) => r[j] > 0)) keepRows.push(i); });
    const removedSel = opt.sel.size;
    const zeroed = table.Y.length - removedSel - keepRows.length;
    const before = table.samples.map((_, j) => table.Y.reduce((s, r) => s + r[j], 0));
    const after = table.samples.map((_, j) => (cols.includes(j) ? keepRows.reduce((s, i) => s + table.Y[i][j], 0) : null));
    return { cols, keepRows, removedSel, zeroed, before, after };
  }

  // ---- interfaz -------------------------------------------------------------

  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
  const opts = (list, cur) => list.map(([v, l]) => '<option value="' + escapeHtml(v) + '"' + (v === cur ? ' selected' : '') + '>' + escapeHtml(l) + '</option>').join('');

  function controlsPanel() {
    const { table, meta } = ctx;
    const box = document.createElement('aside');
    box.className = 'ql-card ql-panel';
    let h = '<h2>' + t('controls.panelTitle') + '</h2>';
    h += '<div class="ql-field"><p class="ql-checkgroup-h">' + t('controls.whichAreControls') + '</p>';
    if (meta) {
      h += '<label>' + t('controls.modeLabel') + '<select data-k="mode">' + opts([['column', t('controls.modeColumn')], ['manual', t('controls.modeManual')]], opt.ctlMode) + '</select></label>';
    }
    if (meta && opt.ctlMode === 'column') {
      const cols = meta.headers.filter((h2) => h2 !== meta.sampleIdKey);
      h += '<label>' + t('controls.column') + '<select data-k="col"><option value="">' + t('controls.chooseColumn') + '</option>' + opts(cols.map((c) => [c, c]), opt.ctlCol) + '</select></label>';
      if (opt.ctlCol != null) {
        const vals = [...new Set(table.samples.map((s) => { const r = ctx.rowOf(s); return r ? cell(r, opt.ctlCol) : ''; }).filter(Boolean))];
        h += '<div class="ql-checkgroup">' + vals.map((v) => '<label class="ql-checkrow"><input type="checkbox" data-k="val" value="' + escapeHtml(v) + '"' + (opt.ctlValues.has(v) ? ' checked' : '') + '> ' + escapeHtml(v) + '</label>').join('') + '</div>';
      }
    } else {
      h += '<div class="ql-checkgroup" style="max-height:180px;overflow:auto">' + table.samples.map((s) => '<label class="ql-checkrow"><input type="checkbox" data-k="name" value="' + escapeHtml(s) + '"' + (opt.ctlNames.has(s) ? ' checked' : '') + '> ' + escapeHtml(s) + '</label>').join('') + '</div>';
    }
    h += '<p class="ql-field-help" data-controls-count role="status">' + t('controls.chosen', { k: ctx.isControl.filter(Boolean).length, n: table.samples.length }) + '</p>';
    h += '<p class="ql-field-help">' + t('controls.wordControlHelp') + '</p></div>';

    const numeric = numericCols(meta, table);
    h += '<div class="ql-field"><label>' + t('controls.method') + '<select data-k="method"><option value="prevalence"' + (opt.method === 'prevalence' ? ' selected' : '') + '>' + t('controls.methodPrev') + '</option>' +
      '<option value="frequency"' + (opt.method === 'frequency' ? ' selected' : '') + (numeric.length ? '' : ' disabled') + '>' + t('controls.methodFreq') + '</option></select></label>' +
      '<p class="ql-field-help">' + t(opt.method === 'prevalence' ? 'controls.methodPrevHelp' : 'controls.methodFreqHelp') + '</p></div>';
    if (opt.method === 'frequency') {
      h += '<div class="ql-field"><label>' + t('controls.concColumn') + '<select data-k="conc"><option value="">' + t('controls.chooseColumn') + '</option>' + opts(numeric.map((c) => [c, c]), opt.concCol) + '</select></label><p class="ql-field-help">' + t('controls.concHelp') + '</p></div>';
    } else if (meta && !numeric.length) {
      h += '<p class="ql-field-help">' + t('controls.noNumeric') + '</p>';
    }
    h += '<div class="ql-field"><label>' + t('controls.threshold') + '<input type="number" data-k="th" min="0.01" max="0.5" step="0.01" value="' + opt.threshold + '"></label><p class="ql-field-help">' + t('controls.thresholdHelp') + '</p></div>';
    box.innerHTML = h;
    box.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      if (k === 'mode') opt.ctlMode = e.target.value;
      else if (k === 'col') { opt.ctlCol = e.target.value || null; opt.ctlValues = new Set(); }
      else if (k === 'val') { if (e.target.checked) opt.ctlValues.add(e.target.value); else opt.ctlValues.delete(e.target.value); }
      else if (k === 'name') { if (e.target.checked) opt.ctlNames.add(e.target.value); else opt.ctlNames.delete(e.target.value); }
      else if (k === 'method') { opt.method = e.target.value; if (opt.method === 'frequency' && !opt.concCol) opt.concCol = numeric.find((x) => CONC_RE.test(x)) || ''; }
      else if (k === 'conc') opt.concCol = e.target.value;
      else if (k === 'th') { const v = Number(e.target.value); opt.threshold = Number.isFinite(v) ? Math.min(0.5, Math.max(0.01, v)) : 0.1; }
      repaint(k);
    });
    return box;
  }

  /** Una cifra para texto: entera desde 10, con un decimal por debajo, con el separador del idioma. */
  const fmtMean = (v) => (v >= 10 ? String(Math.round(v)) : v.toLocaleString(getLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

  function notesHtml() {
    const { run, table, shuffle } = ctx;
    if (!run.ok) return '<div class="ql-alert-warning" role="note" data-controls-alert>' + t(run.err) + ' ' + t('controls.noRunNote') + '</div>';
    const warn = [];
    const A = (html) => warn.push('<div class="ql-alert-warning" role="note" data-controls-alert>' + html + '</div>');
    const info = [];
    if (!ctx.counts) A(t('controls.warnNotCounts'));
    if (opt.method === 'prevalence') {
      const x = detectionLimit(run.nControls, run.nSamples, opt.threshold);
      if (x < 0) A(t('controls.warnLimitNone', { k: run.nControls, n: run.nSamples }));
      else info.push(t('controls.warnLimit', { k: run.nControls, n: run.nSamples, x }));
      if (shuffle) info.push(t('controls.warnShuffle', { m: fmtMean(shuffle.mean), real: run.flagged.filter(Boolean).length, pct: shuffle.anyPct.toFixed(0), B: shuffle.B }));
      if (run.nControls < 5) A(t('controls.warnFewControls', { k: run.nControls }));
    } else {
      info.push(t('controls.warnFreqControls'));
      if (run.noConc.length) A(t('controls.warnNoConc', { n: run.noConc.length, list: escapeHtml(run.noConc.slice(0, 5).join(', ')) }));
    }
    info.push(t('controls.warnThreshold'));
    if (run.dropped.length) A(t('controls.warnDropped', { n: run.dropped.length, list: escapeHtml(run.dropped.slice(0, 8).join(', ')) }));
    // solo los marcados por la puntuación: cloroplastos y mitocondrias se quitan por otra razón
    const big = [...opt.sel].filter((i) => run.flagged[i] && ctx.share[i] >= ABUNDANT);
    if (big.length) A(t('controls.warnAbundant', { n: big.length, list: escapeHtml(big.slice(0, 5).map((i) => table.taxa[i]).join(', ')) }));
    return warn.join('') + '<div class="ql-panel-note" data-controls-note>' + info.map((x) => '<p>' + x + '</p>').join('') + '</div>';
  }

  function groupsHtml() {
    const { table, flags } = ctx;
    const totalSmp = ctx.share;
    return '<div class="ql-checkgroup" data-controls-groups>' + FLAG_ORDER.map((g) => {
      const idx = flags.map((f, i) => (f === g ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return '';
      const pct = 100 * idx.reduce((s, i) => s + totalSmp[i], 0);
      const all = idx.every((i) => opt.sel.has(i));
      return '<label class="ql-checkrow"><input type="checkbox" data-g="' + g + '"' + (all ? ' checked' : '') + '> ' +
        t('controls.group.' + g, { n: idx.length, pct: pct.toFixed(1) }) + '</label>';
    }).join('') + '</div>';
  }

  function listHtml() {
    const { table, run, flags } = ctx;
    const order = table.taxa.map((_, i) => i).sort((a, b) => {
      const sa = run.ok ? run.score[a] : NaN, sb = run.ok ? run.score[b] : NaN;
      if (Number.isNaN(sa) !== Number.isNaN(sb)) return Number.isNaN(sa) ? 1 : -1;
      return (sa - sb) || (ctx.share[b] - ctx.share[a]);
    });
    const shown = order.slice(0, LIST_CAP);
    const rows = shown.map((i) => {
      const reasons = [];
      if (run.ok && run.flagged[i]) reasons.push(t('controls.reasonScore'));
      if (flags[i]) reasons.push(t('controls.group1.' + flags[i]));
      return '<tr><td><input type="checkbox" data-i="' + i + '"' + (opt.sel.has(i) ? ' checked' : '') + ' aria-label="' + escapeHtml(table.taxa[i]) + '"></td>' +
        '<td>' + escapeHtml(table.taxa[i]) + '</td><td>' + (run.ok ? fmtP(run.score[i]) : '–') + '</td>' +
        '<td>' + (run.ok ? run.prevCtl[i] + '/' + run.nControls : '–') + '</td><td>' + (run.ok ? run.prevSmp[i] + '/' + run.nSamples : '–') + '</td>' +
        '<td>' + (run.ok ? run.meanCtl[i].toFixed(1) : '–') + '</td><td>' + (run.ok ? run.meanSmp[i].toFixed(1) : '–') + '</td>' +
        '<td>' + escapeHtml(reasons.join(', ')) + '</td></tr>';
    }).join('');
    return '<div class="scroll-x" style="max-height:420px;overflow:auto"><table class="ql-table" data-controls-list><thead><tr><th></th><th>' + t('controls.colTaxon') + '</th><th>' + t('controls.colScore') + '</th><th>' + t('controls.colPrevCtl') + '</th><th>' + t('controls.colPrevSmp') + '</th><th>' + t('controls.colMeanCtl') + '</th><th>' + t('controls.colMeanSmp') + '</th><th>' + t('controls.colReason') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      (order.length > LIST_CAP ? '<p class="ql-field-help">' + t('controls.listCap', { n: LIST_CAP, total: order.length }) + '</p>' : '');
  }

  function resultHtml() {
    const { table } = ctx;
    const c = cleaned();
    ctx.clean = c;
    const rows = table.samples.map((s, j) => {
      const gone = c.after[j] == null;
      const pct = !gone && c.before[j] ? (100 * (c.before[j] - c.after[j])) / c.before[j] : 0;
      const warn = !gone && pct > 50;
      return '<tr' + (warn ? ' data-over50="1" class="ql-row-warn"' : '') + '><td>' + escapeHtml(s) + '</td><td>' + c.before[j] + '</td><td>' + (gone ? t('controls.removedControl') : c.after[j]) + '</td><td>' + (gone ? '–' : pct.toFixed(1) + ' %') + '</td></tr>';
    }).join('');
    const over = table.samples.filter((_, j) => c.after[j] != null && c.before[j] && (c.before[j] - c.after[j]) / c.before[j] > 0.5);
    return '<p data-controls-summary>' + t('controls.summary', { t: c.removedSel, z: c.zeroed, left: c.keepRows.length, s: c.cols.length }) + '</p>' +
      (over.length ? '<div class="ql-alert-warning" role="note" data-controls-over50>' + t('controls.warnOver50', { n: over.length, list: escapeHtml(over.slice(0, 5).join(', ')) }) + '</div>' : '') +
      '<div class="scroll-x" style="max-height:300px;overflow:auto"><table class="ql-table"><thead><tr><th>' + t('controls.colSample') + '</th><th>' + t('controls.readsBefore') + '</th><th>' + t('controls.readsAfter') + '</th><th>' + t('controls.pctRemoved') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function qiimeCommand() {
    return 'qiime feature-table filter-features \\\n  --i-table table.qza \\\n  --m-metadata-file ' + 'taxones_a_quitar.tsv' + ' \\\n  --p-exclude-ids \\\n  --o-filtered-table table_sin_contaminantes.qza';
  }

  function tableToText(c) {
    const { table, srcKey } = ctx;
    const samples = c.cols.map((j) => table.samples[j]);
    const rows = c.keepRows.map((i) => Object.fromEntries([[srcKey, table.taxa[i]], ...c.cols.map((j) => [table.samples[j], String(table.Y[i][j])])]));
    return { headers: [srcKey, ...samples], rows };
  }

  function buildScript() {
    const { table } = ctx;
    return decontamScript({
      taxa: table.taxa, samples: table.samples, Y: table.Y, isControl: ctx.isControl, conc: opt.method === 'frequency' ? ctx.conc.map((v) => (Number.isFinite(v) && v > 0 ? v : NaN)) : null,
      method: opt.method, threshold: opt.threshold, remove: [...opt.sel].map((i) => table.taxa[i]), removeControls: opt.removeControls,
      controlCol: opt.ctlMode === 'manual' ? t('controls.modeManual') : (opt.ctlCol || ''), concCol: opt.concCol,
    });
  }

  function actionsEl() {
    const c = ctx.clean;
    const box = document.createElement('div');
    box.className = 'ql-actions';
    box.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center';
    const b = (key, label, cls = 'ql-btn') => { const x = document.createElement('button'); x.type = 'button'; x.className = cls; x.dataset.act = key; x.textContent = label; box.appendChild(x); return x; };
    b('tsv', t('controls.downloadClean'));
    const use = b('use', t('controls.useClean'), 'ql-btn ql-btn-primary');
    if (!ctx.fromState) { use.disabled = true; use.title = t('controls.useCleanOnlyCounts'); }
    if (stash && state.taxaCounts === stash.current) b('revert', t('controls.revert'));
    b('qiime', t('controls.downloadQiime'));
    const hasData = ctx.table.taxa.length > R_EMBED_MAX_ROWS;
    if (ctx.run.ok) box.appendChild(rScriptControls({ build: buildScript, hasDataFiles: hasData }));
    box.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'tsv') {
        const x = tableToText(c);
        downloadText('tabla_limpia.tsv', toDelimitedText(x.headers, x.rows, '\t'), 'text/tab-separated-values;charset=utf-8');
      } else if (act === 'qiime') {
        const kept = new Set(c.keepRows);
        const ids = [...opt.sel].map((i) => ctx.table.taxa[i]).concat(c.zeroed ? ctx.table.taxa.filter((_, i) => !opt.sel.has(i) && !kept.has(i)) : []);
        downloadText('taxones_a_quitar.tsv', toDelimitedText(['feature-id'], ids.map((id) => ({ 'feature-id': id })), '\t'), 'text/tab-separated-values;charset=utf-8');
      } else if (act === 'use') {
        const x = tableToText(c);
        // si después de limpiar se cargó otro archivo, la copia guardada ya no vale
        if (stash && state.taxaCounts !== stash.current) stash = null;
        const original = stash ? stash.original : state.taxaCounts;
        const fid = registerFile('tabla_limpia.tsv', 0, t('controls.cleanNote'));
        const next = { sourceFileId: fid, headers: x.headers, rows: x.rows, taxonKey: ctx.srcKey, origin: { method: 'limpieza', removed: c.removedSel + c.zeroed, controls: opt.removeControls, threshold: opt.threshold, filter: ctx.run.ok ? opt.method : '' } };
        if (stash) removeFile(stash.newId);
        stash = { original, newId: fid, current: next };
        opt.msg = t('controls.usedNote');
        setSlot('taxaCounts', next);
      } else if (act === 'revert') {
        const s = stash; stash = null;
        setSlot('taxaCounts', s.original);
        removeFile(s.newId);
        opt.msg = t('controls.revertedNote');
        repaint();
      }
    });
    return box;
  }

  // ---- figuras --------------------------------------------------------------

  const FLAG_COLOR = 'var(--enriched)', PLAIN_COLOR = 'var(--neutral)';

  /** Hasta ~6 marcas enteras entre 0 y max. */
  function ticksTo(max) {
    const step = Math.max(1, Math.ceil(max / 5));
    const out = [];
    for (let v = 0; v <= max; v += step) out.push(v);
    if (out[out.length - 1] !== max && max - out[out.length - 1] >= step / 2) out.push(max);
    return out;
  }

  function legend(svg, x0, y0, nFlag, nPlain) {
    const g = svgEl('g', { 'data-ce': 'legend' });
    [[FLAG_COLOR, t('controls.legendFlagged', { n: nFlag })], [PLAIN_COLOR, t('controls.legendPlain', { n: nPlain })]].forEach(([col, label], k) => {
      g.appendChild(svgEl('rect', { x: x0 + k * 150, y: y0 - 9, width: 11, height: 11, fill: col, stroke: 'currentColor', 'stroke-width': 0.5 }));
      const tx = svgEl('text', { x: x0 + k * 150 + 16, y: y0, 'font-size': 12, fill: 'currentColor' });
      tx.textContent = label;
      g.appendChild(tx);
    });
    svg.appendChild(g);
  }

  function histogram(host) {
    const { run } = ctx;
    const bins = new Array(20).fill(0), marked = new Array(20).fill(0);
    let na = 0;
    run.score.forEach((s, i) => {
      if (Number.isNaN(s)) { na++; return; }
      const k = Math.min(19, Math.floor(s * 20));
      bins[k]++;
      if (run.flagged[i]) marked[k]++;
    });
    const W = 900, H = 340, m = { l: 56, r: 16, t: 34, b: 74 };
    const max = Math.max(1, ...bins);
    const svg = svgEl('svg', { class: 'ql-svg', viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': t('controls.histTitle') });
    const x = (v) => m.l + v * (W - m.l - m.r);
    const y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    const lab = (txt, ax, ay, extra = {}) => { const tl = svgEl('text', { x: ax, y: ay, 'font-size': 12, fill: 'currentColor', ...extra }); tl.textContent = txt; svg.appendChild(tl); };
    svg.appendChild(svgEl('line', { x1: m.l, y1: H - m.b, x2: W - m.r, y2: H - m.b, stroke: 'currentColor' }));
    svg.appendChild(svgEl('line', { x1: m.l, y1: m.t, x2: m.l, y2: H - m.b, stroke: 'currentColor' }));
    const nFlag = marked.reduce((s, v) => s + v, 0);
    // si el umbral cae dentro de una barra, los marcados van abajo y el resto encima
    const bar = (k, from, to, fill, id) => { if (to > from) svg.appendChild(svgEl('rect', { x: x(k / 20) + 1, y: y(to), width: (W - m.l - m.r) / 20 - 2, height: y(from) - y(to), fill, 'data-ce': id })); };
    bins.forEach((c, k) => {
      bar(k, 0, marked[k], FLAG_COLOR, 'barFlag' + k);
      bar(k, marked[k], c, PLAIN_COLOR, 'bar' + k);
    });
    const tx = x(run.threshold);
    svg.appendChild(svgEl('line', { x1: tx, y1: m.t - 6, x2: tx, y2: H - m.b, stroke: 'currentColor', 'stroke-dasharray': '4 3', 'data-ce': 'thresholdLine' }));
    for (let v = 0; v <= 1.0001; v += 0.1) { lab(String(Math.round(v * 10) / 10), x(v), H - m.b + 16, { 'text-anchor': 'middle', 'font-size': 11 }); svg.appendChild(svgEl('line', { x1: x(v), y1: H - m.b, x2: x(v), y2: H - m.b + 4, stroke: 'currentColor' })); }
    ticksTo(max).forEach((v) => { lab(String(v), m.l - 8, y(v) + 4, { 'text-anchor': 'end', 'font-size': 11 }); svg.appendChild(svgEl('line', { x1: m.l - 4, y1: y(v), x2: m.l, y2: y(v), stroke: 'currentColor' })); });
    lab(t('controls.histX'), (W + m.l) / 2, H - 30, { 'text-anchor': 'middle' });
    lab(t('controls.histY'), 14, (H - m.b + m.t) / 2, { 'text-anchor': 'middle', transform: `rotate(-90 14 ${(H - m.b + m.t) / 2})` });
    legend(svg, m.l, H - 8, nFlag, run.score.length - na - nFlag);
    host.appendChild(svg);
    if (na) host.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + t('controls.histNA', { n: na }) + '</p>');
    return svg;
  }

  function scatter(host) {
    const { run, table } = ctx;
    const W = 900, H = 400, m = { l: 56, r: 24, t: 34, b: 80 }, PAD = 22;
    const groups = new Map();
    table.taxa.forEach((id, i) => {
      if (Number.isNaN(run.score[i]) && run.prevCtl[i] === 0 && run.prevSmp[i] === 0) return;
      const k = run.prevSmp[i] + '|' + run.prevCtl[i] + '|' + (run.flagged[i] ? 1 : 0);
      if (!groups.has(k)) groups.set(k, { c: run.prevSmp[i], a: run.prevCtl[i], f: run.flagged[i], idx: [] });
      groups.get(k).idx.push(i);
    });
    const list = [...groups.values()];
    const svg = svgEl('svg', { class: 'ql-svg', viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': t('controls.scatterTitle') });
    const x = (v) => m.l + PAD + (v / Math.max(1, run.nSamples)) * (W - m.l - m.r - 2 * PAD);
    const y = (v) => H - m.b - PAD - (v / Math.max(1, run.nControls)) * (H - m.t - m.b - 2 * PAD);
    const lab = (txt, ax, ay, extra = {}) => { const tl = svgEl('text', { x: ax, y: ay, 'font-size': 12, fill: 'currentColor', ...extra }); tl.textContent = txt; svg.appendChild(tl); };
    svg.appendChild(svgEl('line', { x1: m.l, y1: H - m.b, x2: W - m.r, y2: H - m.b, stroke: 'currentColor' }));
    svg.appendChild(svgEl('line', { x1: m.l, y1: m.t, x2: m.l, y2: H - m.b, stroke: 'currentColor' }));
    ticksTo(run.nSamples).forEach((v) => { lab(String(v), x(v), H - m.b + 16, { 'text-anchor': 'middle', 'font-size': 11 }); svg.appendChild(svgEl('line', { x1: x(v), y1: H - m.b, x2: x(v), y2: H - m.b + 4, stroke: 'currentColor' })); });
    ticksTo(run.nControls).forEach((v) => { lab(String(v), m.l - 8, y(v) + 4, { 'text-anchor': 'end', 'font-size': 11 }); svg.appendChild(svgEl('line', { x1: m.l - 4, y1: y(v), x2: m.l, y2: y(v), stroke: 'currentColor' })); });
    const maxN = Math.max(1, ...list.map((g) => g.idx.length));
    list.slice().sort((p, q) => q.idx.length - p.idx.length).forEach((g) => {
      svg.appendChild(svgEl('circle', { cx: x(g.c), cy: y(g.a), r: 4 + 11 * Math.sqrt(g.idx.length / maxN), fill: g.f ? FLAG_COLOR : PLAIN_COLOR, 'fill-opacity': 0.8, stroke: 'currentColor', 'stroke-width': 0.6, 'data-pt': list.indexOf(g), class: 'ctl-pt' }));
    });
    lab(t('controls.scatterX', { n: run.nSamples }), (W + m.l) / 2, H - 34, { 'text-anchor': 'middle' });
    lab(t('controls.scatterY', { k: run.nControls }), 14, (H - m.b + m.t) / 2, { 'text-anchor': 'middle', transform: `rotate(-90 14 ${(H - m.b + m.t) / 2})` });
    const nFlag = list.filter((g) => g.f).reduce((s, g) => s + g.idx.length, 0);
    legend(svg, m.l, H - 8, nFlag, list.reduce((s, g) => s + g.idx.length, 0) - nFlag);
    host.appendChild(svg);
    host.style.position = 'relative';
    delegateHover(svg, '.ctl-pt', {
      onEnter: (node) => {
        const g = list[Number(node.dataset.pt)];
        const names = g.idx.slice(0, 6).map((i) => [table.taxa[i], t('controls.tipReads', { c: run.meanCtl[i].toFixed(1), s: run.meanSmp[i].toFixed(1) })]);
        if (g.idx.length > 6) names.push([t('controls.tipMore', { n: g.idx.length - 6 }), '']);
        showTooltip(host, Number(node.getAttribute('cx')), Number(node.getAttribute('cy')), t('controls.tipTitle', { n: g.idx.length, a: g.a, c: g.c }), names, { svg, W, H });
      },
      onLeave: () => hideTooltip(host),
    });
    return svg;
  }

  function figureCard(title, note, draw, key) {
    const card = document.createElement('section');
    card.className = 'ql-card ql-panel';
    card.innerHTML = '<h2>' + title + '</h2><p class="ql-panel-note">' + note + '</p>';
    const wrap = document.createElement('div');
    wrap.className = 'ql-chartwrap';
    card.appendChild(wrap);
    const svg = draw(wrap);
    try {
      const vb = svg.viewBox.baseVal;
      editors.push(attachChartEditor({
        key, svg, mount: card, filename: key, lang: getLang(),
        elements: [{ id: 'title', create: { text: title, x: vb.x + vb.width / 2, y: vb.y + 16, anchor: 'middle', cls: 'ce-title' } }],
        paletteSeries: [], paletteType: 'categorical', onReset: () => repaint(),
      }));
    } catch (e) { /* sin editor, la figura queda igual */ }
    return card;
  }

  // ---- pintado --------------------------------------------------------------

  let root = null;
  function repaint(focusKey) {
    destroyEditors();
    container.innerHTML = '';
    const header = document.createElement('header');
    header.className = 'ql-page-header';
    header.innerHTML = '<p class="ql-eyebrow">' + t('controls.eyebrow') + '</p><h1 class="ql-page-title">' + t('controls.title') + '</h1><p class="ql-page-sub">' + t('controls.subtitle') + '</p>';
    container.appendChild(header);
    const pick = pickTable(state);
    if (!pick) { emptyState(container); return; }
    const meta = state.metadata;
    const table = pick.table;
    const loaded = loadedCounts();
    ctx = { table, meta, counts: pick.counts, fromState: pick.fromState, srcKey: loaded?.taxonKey || 'taxon', rowOf: metaLookup(meta, table.samples) };
    ctx.flags = flagTaxa(table.taxa, state.taxonomy);
    const src = [loaded, meta, state.taxonomy, state.taxaBarplot];
    if (src.some((x, k) => x !== opt.src[k]) || !opt.src.length) {
      opt.src = src;
      opt.threshold = 0.1; opt.removeControls = true;
      const g = guessControls(meta, table.samples);
      opt.ctlMode = meta ? g.mode : 'manual'; opt.ctlCol = g.col; opt.ctlValues = g.values; opt.ctlNames = g.names;
      opt.method = 'prevalence'; opt.concCol = ''; opt.key = ''; opt.groupSel = { ...GROUPS_ON };
    }
    compute();

    const mn = methodNotice('decontam', { withA: true });
    if (mn) container.appendChild(mn);
    container.insertAdjacentHTML('beforeend', glossaryLinkHtml('decontam'));
    if (stash && state.taxaCounts === stash.current) container.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="status" data-controls-using>' + t('controls.usingClean') + '</div>');
    if (opt.msg) { container.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="status" data-controls-msg>' + opt.msg + '</div>'); opt.msg = ''; }

    const main = document.createElement('div');
    main.style.cssText = 'display:flex;flex-direction:column;gap:20px;margin-top:16px';
    main.appendChild(controlsPanel());
    container.appendChild(main);

    const notes = document.createElement('div');
    notes.innerHTML = notesHtml();
    main.appendChild(notes);
    if (ctx.run.ok) {
      main.appendChild(figureCard(t('controls.histTitle'), t('controls.histNote'), histogram, 'controls-hist'));
      if (opt.method === 'prevalence') main.appendChild(figureCard(t('controls.scatterTitle'), t('controls.scatterNote'), scatter, 'controls-scatter'));
    }
    // sin blancos no hay puntuación, pero sí se pueden quitar cloroplastos y mitocondrias
    {
      const listCard = document.createElement('section');
      listCard.className = 'ql-card ql-panel';
      listCard.innerHTML = '<h2>' + t('controls.listTitle') + '</h2><p class="ql-panel-note">' + t('controls.listNote') + '</p>' + groupsHtml() + '<div data-controls-listhost>' + listHtml() + '</div>';
      main.appendChild(listCard);
      const resCard = document.createElement('section');
      resCard.className = 'ql-card ql-panel';
      resCard.innerHTML = '<h2>' + t('controls.resultTitle') + '</h2>' +
        '<label class="ql-checkrow"><input type="checkbox" data-rc ' + (opt.removeControls ? 'checked' : '') + '> ' + t('controls.removeControls') + '</label>';
      const resBody = document.createElement('div');
      resBody.innerHTML = resultHtml();
      resCard.appendChild(resBody);
      resCard.appendChild(actionsEl());
      resCard.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + t('controls.qiimeNote') + '</p><pre class="ql-code" data-controls-qiime>' + escapeHtml(qiimeCommand()) + '</pre><p class="ql-field-help">' + t('controls.notChanged') + '</p>');
      main.appendChild(resCard);

      const refresh = () => {
        resBody.innerHTML = resultHtml();
        const old = resCard.querySelector('.ql-actions'); old.replaceWith(actionsEl());
        listCard.querySelector('[data-controls-groups]').outerHTML = groupsHtml();
        notes.innerHTML = notesHtml();
      };
      listCard.addEventListener('change', (e) => {
        const g = e.target.dataset.g;
        if (g) {
          opt.groupSel[g] = e.target.checked;
          ctx.flags.forEach((f, i) => { if (f === g) { if (e.target.checked) opt.sel.add(i); else opt.sel.delete(i); } });
          listCard.querySelector('[data-controls-listhost]').innerHTML = listHtml();
        } else if (e.target.dataset.i != null) {
          const i = Number(e.target.dataset.i);
          if (e.target.checked) opt.sel.add(i); else opt.sel.delete(i);
        } else return;
        refresh();
      });
      resCard.querySelector('[data-rc]').addEventListener('change', (e) => { opt.removeControls = e.target.checked; refresh(); });
    }
    if (focusKey) container.querySelector('[data-k="' + focusKey + '"]')?.focus();
  }

  const mount = () => { try { repaint(); } catch (e) { container.innerHTML = '<p class="ql-field-help">' + escapeHtml(String(e && e.message || e)) + '</p>'; } };
  let first = true;
  unsub = subscribe(() => { if (!first) mount(); });
  first = false;
  mount();
  return () => { if (unsub) unsub(); destroyEditors(); hideTooltip(container); };
}
