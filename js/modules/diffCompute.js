// «Calcular desde conteos» — pestaña de #/diferencial (differentialAbundance.js).
// Elige tabla, grupo, referencia, covariables y bloque; ajusta LinDA
// (js/lib/linda.js) en un worker y enseña, al lado del resultado, cuántos
// taxones saldrían con las etiquetas barajadas. Cada contraste se puede mandar
// al volcano (hueco `differentialAbundance`) o a «Comparar varias».

import { state, registerFile, removeFile, setSlot, addDiffComparison } from '../state.js';
import { t } from '../lib/i18n.js';
import { escapeHtml } from '../lib/dom.js';
import { toDelimitedText } from '../lib/csv.js';
import { downloadText, rScriptControls, R_EMBED_MAX_ROWS } from '../lib/rScript.js';
import { lindaScript } from '../lib/lindaRScript.js';
import { methodNotice } from '../lib/methodEquivalence.js';
import { glossaryLinkHtml } from '../lib/glossaryLink.js';
import { loadRealCounts, mountExampleButtons } from '../lib/exampleData.js';
import { countTables, buildLindaInput, groupLevels, guessReference, columnKind } from '../lib/lindaData.js';
import { runLinda } from '../lib/lindaClient.js';
import { repeatedUnitColumn } from '../lib/repeatedUnits.js';

export const LINDA_HEADERS = ['taxon', 'log2FoldChange', 'lfcSE', 'stat', 'pvalue', 'padj'];
const SHUFFLES = 200;
const SEED = 42;
const CAUTION = 0.1; // si el azar da más del 10 % de lo que sale, se avisa
const GROUP_NAME = /grupo|group|gruppo|gruppe|trat|treat|condi|分组/i;

/** Contraste → filas de una tabla tipo DESeq2. */
export function contrastRows(taxa, c) {
  return taxa.map((taxon, i) => ({ taxon, log2FoldChange: c.lfc[i], lfcSE: c.se[i], stat: c.stat[i], pvalue: c.p[i], padj: c.q[i] }));
}

/**
 * @param {{ repaint: () => void, showVolcano: () => void }} host
 * @returns {{ render: (el:HTMLElement) => void, destroy: () => void }}
 */
export function createDiffCompute(host) {
  const opt = { tableId: null, groupCol: null, ref: null, covariates: new Set(), blockCol: '', unitCol: '', minPrev: 10, alpha: 0.05 };
  let run = null; // { input, fit, shuffle, progress, error, files }
  let cancel = null;
  let dataKey = '';

  const reset = () => { if (cancel) cancel(); cancel = null; run = null; };

  /** Repinta sin que quien usa el teclado pierda el sitio. */
  function repaint() {
    const key = document.activeElement?.dataset?.lindaKey;
    host.repaint();
    if (key) [...document.querySelectorAll('[data-linda-key]')].find((x) => x.dataset.lindaKey === key)?.focus();
  }

  /** Ajusta las opciones a lo que hay cargado ahora. */
  function sync(tables, meta) {
    const key = [state.taxaCounts?.sourceFileId, state.taxaBarplot?.sourceFileId, state.taxonomy?.sourceFileId, meta.sourceFileId, meta.sampleIdKey].join('|');
    if (key !== dataKey) { dataKey = key; reset(); }
    if (!tables.some((x) => x.id === opt.tableId)) opt.tableId = (tables.find((x) => x.isCounts) || tables[0]).id;
    const table = tables.find((x) => x.id === opt.tableId);
    const cols = meta.headers.filter((h) => h !== meta.sampleIdKey);
    const levelsOf = (c) => groupLevels(table, meta, c);
    // una columna sirve de grupo si reparte las muestras y no las identifica
    const groupCols = cols.filter((c) => { const k = levelsOf(c).length; return k >= 2 && k < table.samples.length; });
    if (!groupCols.includes(opt.groupCol)) opt.groupCol = groupCols.find((c) => GROUP_NAME.test(c)) || groupCols[0] || null;
    const levels = opt.groupCol ? levelsOf(opt.groupCol) : [];
    if (!levels.includes(opt.ref)) opt.ref = guessReference(levels);
    const others = cols.filter((c) => c !== opt.groupCol && levelsOf(c).length > 1);
    if (!others.includes(opt.blockCol)) opt.blockCol = '';
    if (!others.includes(opt.unitCol)) opt.unitCol = '';
    opt.covariates.forEach((c) => { if (!others.includes(c) || c === opt.blockCol || c === opt.unitCol) opt.covariates.delete(c); });
    return { table, groupCols, levels, others };
  }

  function start(table, meta) {
    reset();
    const input = buildLindaInput({
      table, meta, groupCol: opt.groupCol, ref: opt.ref, covariates: [...opt.covariates],
      blockCol: opt.blockCol || null, unitCol: opt.unitCol || null, minPrev: opt.minPrev / 100,
    });
    const mine = { input, fit: null, shuffle: undefined, progress: 0, error: null, files: {}, options: { ...opt, covariates: [...opt.covariates] } };
    run = mine;
    if (input.ok) {
      cancel = runLinda(input, { B: SHUFFLES, seed: SEED, alpha: opt.alpha }, {
        fit: (v) => { mine.fit = v; repaint(); },
        progress: (v) => { mine.progress = v; const el = document.querySelector('[data-linda-progress]'); if (el) el.textContent = t('linda.shuffleRunning', { i: Math.round(v * SHUFFLES), n: SHUFFLES }); },
        shuffle: (v) => { mine.shuffle = v; repaint(); },
        error: (key) => { mine.error = key; repaint(); },
      });
    }
    repaint();
  }

  const nameOf = (level) => t('linda.vs', { a: level, b: run.input.ref });

  /** Registra el contraste como archivo de la sesión (una vez) y devuelve su hueco. */
  function asTable(c) {
    let id = run.files[c.level];
    if (!state.files.some((f) => f.id === id)) {
      const rows = contrastRows(run.input.taxa, c);
      const text = toDelimitedText(LINDA_HEADERS, rows, ',');
      id = registerFile('LinDA_' + c.level + '_vs_' + run.input.ref + '.csv', text.length, t('linda.fileNote'));
      run.files[c.level] = id;
    }
    return {
      sourceFileId: id, headers: LINDA_HEADERS, rows: contrastRows(run.input.taxa, c),
      mapping: { taxon: 0, lfc: 1, padj: 5 }, entityType: 'taxon',
      origin: {
        method: 'linda', level: c.level, ref: run.input.ref, groupCol: run.options.groupCol, adjust: run.input.extraNames,
        unitCol: run.options.unitCol, minPrev: run.options.minPrev, n: run.fit.n, zeroMode: run.fit.zeroMode, contrasts: run.fit.contrasts.length,
      },
    };
  }

  function toVolcano(c) {
    const next = asTable(c);
    const old = state.differentialAbundance;
    setSlot('differentialAbundance', next);
    // el contraste calculado que estaba puesto deja de hacer falta en la lista
    if (old && old.origin && old.sourceFileId !== next.sourceFileId && !state.diffComparisons.some((x) => x.sourceFileId === old.sourceFileId)) removeFile(old.sourceFileId);
    host.showVolcano();
  }

  // --- interfaz ---------------------------------------------------------------

  function field(label, control, help) {
    const f = document.createElement('div');
    f.className = 'ql-field';
    const l = document.createElement('label');
    l.textContent = label;
    l.appendChild(control);
    f.appendChild(l);
    if (help) f.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + help + '</p>');
    return f;
  }

  function select(key, options, value, onChange) {
    const s = document.createElement('select');
    s.dataset.lindaKey = key;
    options.forEach(([v, text]) => { const o = document.createElement('option'); o.value = v; o.textContent = text; o.selected = v === value; s.appendChild(o); });
    s.addEventListener('change', () => { onChange(s.value); reset(); repaint(); });
    return s;
  }

  function number(key, value, { min, max, step }, onChange) {
    const i = document.createElement('input');
    i.dataset.lindaKey = key;
    Object.assign(i, { type: 'number', min, max, step, value });
    i.addEventListener('change', () => { const v = Number(i.value); onChange(i.value !== '' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value); reset(); repaint(); });
    return i;
  }

  function controls(tables, meta, { table, groupCols, levels, others }) {
    const box = document.createElement('aside');
    box.className = 'ql-card ql-panel';
    box.innerHTML = '<h2>' + t('ui.controls') + '</h2>';
    const none = [['', t('linda.none')]];
    const same = (list) => list.map((v) => [v, v]);
    if (tables.length > 1) {
      box.appendChild(field(t('linda.table'), select('table', tables.map((x) => [x.id, x.kind === 'counts' ? t('slots.taxaCounts') : t('barplots.level', { n: x.level })]), opt.tableId, (v) => { opt.tableId = v; })));
    }
    box.appendChild(field(t('linda.group'), select('group', same(groupCols), opt.groupCol, (v) => { opt.groupCol = v; opt.ref = null; })));
    box.appendChild(field(t('linda.ref'), select('ref', same(levels), opt.ref, (v) => { opt.ref = v; }), t('linda.refHelp')));
    if (others.length) {
      box.appendChild(field(t('linda.block'), select('block', none.concat(same(others)), opt.blockCol, (v) => { opt.blockCol = v; }), t('linda.blockHelp')));
      box.appendChild(field(t('linda.unit'), select('unit', none.concat(same(others)), opt.unitCol, (v) => { opt.unitCol = v; }), t('linda.unitHelp')));
      const unitHint = opt.unitCol || !opt.groupCol ? null : repeatedUnitColumn(meta, opt.groupCol, table.samples);
      if (unitHint) box.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="note" data-repeated-units>' + t('linda.unitHint', { col: escapeHtml(unitHint) }) + '</div>');
      const cov = document.createElement('div');
      cov.className = 'ql-field';
      cov.innerHTML = '<p class="ql-checkgroup-h">' + t('linda.covariates') + '</p>';
      others.filter((c) => c !== opt.blockCol && c !== opt.unitCol).forEach((c) => {
        const row = document.createElement('label');
        row.className = 'ql-checkrow';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.dataset.lindaKey = 'cov:' + c; cb.checked = opt.covariates.has(c);
        cb.addEventListener('change', () => { if (cb.checked) opt.covariates.add(c); else opt.covariates.delete(c); reset(); repaint(); });
        row.append(cb, ' ' + c + ' (' + t(columnKind(meta, c) === 'num' ? 'linda.kindNum' : 'linda.kindCat') + ')');
        cov.appendChild(row);
      });
      cov.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + t('linda.covariatesHelp') + '</p>');
      box.appendChild(cov);
    }
    box.appendChild(field(t('linda.minPrev'), number('prev', opt.minPrev, { min: 0, max: 100, step: 5 }, (v) => { opt.minPrev = v; }), t('linda.minPrevHelp')));
    box.appendChild(field(t('linda.alpha'), number('alpha', opt.alpha, { min: 0.001, max: 0.5, step: 0.01 }, (v) => { opt.alpha = v; })));
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'ql-btn ql-btn-primary';
    go.style.width = '100%';
    go.textContent = t('linda.run');
    go.dataset.lindaKey = 'run';
    go.disabled = !opt.groupCol || !!(run && run.input.ok && !run.fit && !run.error);
    go.addEventListener('click', () => start(table, meta));
    box.appendChild(go);
    return box;
  }

  const alertBox = (html) => '<div class="ql-alert-warning" role="note" data-linda-alert>' + html + '</div>';
  const safe = (params) => Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : escapeHtml(v)]));

  function shuffleHtml(real) {
    if (run.shuffle === undefined) return '<p class="ql-panel-note" data-linda-progress role="status">' + t('linda.shuffleRunning', { i: Math.round(run.progress * SHUFFLES), n: SHUFFLES }) + '</p>';
    const s = run.shuffle;
    if (!s) return '<p class="ql-panel-note">' + t('linda.shuffleNone') + '</p>';
    let html = '<div class="ql-stats">' +
      '<div class="ql-stat"><div class="ql-stat-label">' + t('linda.shuffleReal') + '</div><div class="ql-stat-value" data-linda-real>' + real + '</div></div>' +
      '<div class="ql-stat"><div class="ql-stat-label">' + t('linda.shuffleMean') + '</div><div class="ql-stat-value" data-linda-mean>' + s.mean.toFixed(1) + '</div></div></div>' +
      '<p class="ql-panel-note">' + t('linda.shuffleText', { n: s.B, pct: s.anyPct.toFixed(0) }) + '</p>';
    if (s.mean > CAUTION * real && s.mean > 0) html += alertBox(t('linda.shuffleCaution'));
    if (s.distinct < SHUFFLES) html += '<p class="ql-field-help">' + t('linda.shuffleFew', { n: s.distinct }) + '</p>';
    return html;
  }

  function results(panel) {
    if (!run) {
      panel.insertAdjacentHTML('beforeend', '<h2>' + t('linda.title') + '</h2><p>' + t('linda.intro') + '</p><p class="ql-field-help">' + t('linda.ready') + '</p>');
      return;
    }
    const { input, fit } = run;
    panel.insertAdjacentHTML('beforeend', '<h2>' + t('linda.resultTitle') + '</h2>');
    if (!input.ok || run.error) {
      panel.insertAdjacentHTML('beforeend', alertBox(input.ok ? escapeHtml(t(run.error)) : t('linda.err.' + input.error, safe(input.params))));
      return;
    }
    input.notes.forEach((n) => panel.insertAdjacentHTML('beforeend', alertBox(t('linda.note.' + n.key, safe(n.params)))));
    if (!fit) { panel.insertAdjacentHTML('beforeend', '<p class="ql-panel-note" role="status">' + t('linda.running') + '</p>'); return; }

    const a = run.options.alpha;
    const adjust = input.extraNames.length ? t('linda.adjusted', { list: escapeHtml(input.extraNames.join(', ')) }) : '';
    panel.insertAdjacentHTML('beforeend', '<p class="ql-panel-note">' + t('linda.summary', { taxa: input.taxa.length, n: fit.n, group: escapeHtml(run.options.groupCol), q: a }) + ' ' + adjust + '</p>');

    const scroll = document.createElement('div');
    scroll.className = 'ql-table-scroll ql-linda-table';
    const tbl = document.createElement('table');
    tbl.className = 'ql-table';
    tbl.innerHTML = '<thead><tr><th>' + t('linda.colContrast') + '</th><th>' + t('linda.colUp') + '</th><th>' + t('linda.colDown') + '</th><th>' + t('linda.colActions') + '</th></tr></thead>';
    const body = document.createElement('tbody');
    fit.contrasts.forEach((c) => {
      const up = c.q.filter((q, i) => q < a && c.lfc[i] > 0).length, down = c.q.filter((q, i) => q < a && c.lfc[i] < 0).length;
      const tr = document.createElement('tr');
      tr.innerHTML = '<td>' + escapeHtml(nameOf(c.level)) + '</td><td class="ql-num tabular">' + up + '</td><td class="ql-num tabular">' + down + '</td><td></td>';
      const btn = (key, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ql-btn'; b.dataset.lindaKey = key + ':' + c.level; b.textContent = label; b.setAttribute('aria-label', label + ': ' + nameOf(c.level)); b.addEventListener('click', fn); return b; };
      const added = state.diffComparisons.some((x) => x.sourceFileId === run.files[c.level]);
      const add = btn('add', t(added ? 'linda.added' : 'linda.toCompare'), () => addDiffComparison({ label: nameOf(c.level), ...asTable(c) }));
      add.disabled = added;
      const cell = document.createElement('div');
      cell.className = 'ql-linda-actions';
      tr.lastElementChild.appendChild(cell);
      cell.append(btn('volcano', t('linda.toVolcano'), () => toVolcano(c)), add);
      body.appendChild(tr);
    });
    tbl.appendChild(body);
    scroll.appendChild(tbl);
    panel.appendChild(scroll);
    if (fit.global) panel.insertAdjacentHTML('beforeend', '<p class="ql-panel-note" data-linda-global>' + t('linda.global', { n: fit.global.q.filter((q) => q < a).length, total: input.taxa.length }) + '</p>');
    panel.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + (fit.zeroMode === 'none' ? '' : t(fit.zeroMode === 'impute' ? 'linda.zeroImpute' : 'linda.zeroPseudo') + ' ') + t('linda.volcanoNote') + '</p>');

    const real = input.taxa.filter((_, i) => fit.contrasts.some((c) => c.q[i] < a)).length;
    panel.insertAdjacentHTML('beforeend', '<h3>' + t('linda.shuffleTitle') + '</h3>' + shuffleHtml(real));

    const bar = document.createElement('div');
    bar.className = 'ql-session-bar';
    const csv = document.createElement('button');
    csv.type = 'button';
    csv.className = 'ql-btn';
    csv.textContent = t('linda.csv');
    csv.addEventListener('click', () => {
      const rows = fit.contrasts.flatMap((c) => contrastRows(input.taxa, c).map((r) => ({ contrast: nameOf(c.level), ...r })));
      downloadText('linda.csv', toDelimitedText(['contrast', ...LINDA_HEADERS], rows, ','), 'text/csv;charset=utf-8');
    });
    bar.append(csv, rScriptControls({
      build: () => lindaScript({ input, fit, groupCol: run.options.groupCol, blockCol: run.options.blockCol, unitCol: run.options.unitCol, minPrev: run.options.minPrev }),
      hasDataFiles: input.taxa.length > R_EMBED_MAX_ROWS,
    }));
    panel.appendChild(bar);
  }

  function render(el) {
    const tables = countTables(state);
    if (!tables.length || !state.metadata) {
      reset();
      const card = document.createElement('div');
      card.className = 'ql-card ql-panel';
      card.innerHTML = '<div class="ql-empty"><h3>' + t('linda.needTitle') + '</h3><p>' + t('linda.needDesc') + '</p><a href="#/cargar" class="ql-btn">' + t('ui.goLoadData') + '</a></div>';
      el.appendChild(card);
      mountExampleButtons(card.querySelector('.ql-empty'), { real: () => loadRealCounts(), realLabel: t('linda.example'), download: ['counts', 'metadata'] });
      return;
    }
    const ctx = sync(tables, state.metadata);
    el.appendChild(methodNotice('linda'));
    el.insertAdjacentHTML('beforeend', glossaryLinkHtml('linda'));
    const grid = document.createElement('div');
    grid.className = 'ql-grid-2';
    const panel = document.createElement('section');
    panel.className = 'ql-card ql-panel';
    panel.dataset.linda = !run ? 'idle' : !run.input.ok || run.error ? 'error' : run.shuffle !== undefined ? 'done' : 'busy';
    results(panel);
    grid.append(panel, controls(tables, state.metadata, ctx));
    el.appendChild(grid);
  }

  return { render, destroy: reset };
}
