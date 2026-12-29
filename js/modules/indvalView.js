// IndVal dentro de Biomarcadores (taxaBarplot.js): controles propios, cálculo y
// tabla. Las barras y el editor de la figura los pone quien llama.

import { state } from '../state.js';
import { t } from '../lib/i18n.js';
import { formatP } from '../lib/stats.js';
import { makeGroupResolver } from '../lib/sampleMatch.js';
import { blankMask, metaLookup } from '../lib/blanks.js';
import { repeatedUnitColumn } from '../lib/repeatedUnits.js';
import { relativeMatrix, indvalTest } from '../lib/indval.js';
import { setIndvalUsed } from '../lib/indvalUsed.js';
import { indvalScript } from '../lib/rScriptBuilders.js';
import { R_EMBED_MAX_ROWS } from '../lib/rScript.js';
import { noteMethods } from '../lib/reportLog.js';
import { shortTaxonName } from '../lib/taxonLabel.js';
import { groupColor } from '../lib/groupBoxplot.js';
import { escapeHtml } from '../lib/dom.js';

const OTHER_RE = /^(others?|otros?)$/i;
const EMPTY = new Set(['', 'na', 'nan', 'n/a']);
export const MIN_PREV = 0.1;

// memoria del último cálculo: mover el umbral de q no repite las permutaciones
let memo = null;

/**
 * @param {object} o
 * @param {{headers:string[], rows:Object[]}} o.table  nivel elegido, muestras en filas
 * @param {HTMLElement} o.controls
 * @param {HTMLElement} o.chartPanel
 * @param {HTMLElement} o.tableCard
 * @param {{block:string, permutations:number}} o.opt  se modifica al tocar los controles
 * @param {(rows:Object[], groups:string[], rScript:Object|null)=>void} o.drawBars
 */
export function renderIndval(o) {
  const { table, controls, chartPanel, tableCard, level, groupCol, qThresh, opt, paint } = o;
  const meta = state.metadata;
  setIndvalUsed(null);
  const say = (html) => chartPanel.insertAdjacentHTML('beforeend', '<p class="ql-field-help" data-indval-msg>' + html + '</p>');

  const blockCols = meta.headers.filter((h) => h !== meta.sampleIdKey && h !== groupCol);
  if (!blockCols.includes(opt.block)) opt.block = '';
  const field = (label, help, options, value, attr) => {
    const f = document.createElement('div');
    f.className = 'ql-field';
    f.innerHTML = '<label>' + label + '</label>';
    const sel = document.createElement('select');
    sel.setAttribute(attr, '');
    options.forEach(([v, text]) => {
      const op = document.createElement('option');
      op.value = v; op.textContent = text; op.selected = String(v) === String(value);
      sel.appendChild(op);
    });
    f.appendChild(sel);
    if (help) f.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + help + '</p>');
    controls.appendChild(f);
    return sel;
  };
  field(t('indval.block'), t('indval.blockHelp'), [['', t('indval.blockNone')], ...blockCols.map((c) => [c, c])], opt.block, 'data-indval-block')
    .addEventListener('change', (e) => { opt.block = e.target.value; paint(); });
  field(t('indval.perms'), '', [[999, '999'], [9999, '9999']], opt.permutations, 'data-indval-perms')
    .addEventListener('change', (e) => { opt.permutations = Number(e.target.value); paint(); });
  controls.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + t('indval.meaning') + '</p>');

  // muestras: con grupo, sin blancos y, si hay bloque, con valor en él
  const ids = table.rows.map((r) => String(r[table.headers[0]]).trim());
  const blanks = blankMask(meta, ids);
  const blankSet = new Set(ids.filter((_, i) => blanks[i]));
  const groupOf = makeGroupResolver(meta, groupCol);
  const rowOf = metaLookup(meta, ids);
  const blockOf = (id) => {
    const r = rowOf(id);
    const v = r ? String(r[opt.block] ?? '').trim() : '';
    return EMPTY.has(v.toLowerCase()) ? '' : v;
  };
  let noBlock = 0;
  const m = relativeMatrix(table, {
    skip: (h) => OTHER_RE.test(String(h).trim()),
    keep: (id) => {
      if (blankSet.has(id) || !groupOf(id)) return false;
      if (opt.block && !blockOf(id)) { noBlock++; return false; }
      return true;
    },
  });
  const groups = m.samples.map((s) => String(groupOf(s)));
  const block = opt.block ? m.samples.map(blockOf) : null;
  if (blankSet.size) say(t('indval.blanks', { n: blankSet.size }));
  if (noBlock) say(t('indval.noBlockValue', { n: noBlock, col: escapeHtml(opt.block) }));

  const key = JSON.stringify([level, groupCol, opt.block, opt.permutations]);
  if (!memo || memo.table !== table || memo.meta !== meta || memo.key !== key) {
    memo = { table, meta, key, res: indvalTest({ rel: m.rel, groups, block, permutations: opt.permutations, minPrev: MIN_PREV }) };
  }
  const res = memo.res;
  if (res.error) { say(t(res.error)); return; }

  if (!opt.block) {
    const unit = repeatedUnitColumn(meta, groupCol, m.samples);
    if (unit) chartPanel.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="note" data-repeated-units>' + t('indval.unitHint', { col: escapeHtml(unit) }) + '</div>');
  }
  const scheme = { free: 'indval.schemeFree', within: 'indval.schemeWithin', between: 'indval.schemeBetween' }[res.scheme];
  say('<span data-indval-arr>' + t(scheme, { col: escapeHtml(opt.block) }) + ' ' + t('indval.arrangements', {
    n: isFinite(res.arrangements) ? res.arrangements.toLocaleString('en-US').replace(/,/g, ' ') : '> 10^15',
    p: formatP(res.pMin),
  }) + '</span>');

  const rows = res.rows.map((r) => ({
    ...r, label: shortTaxonName(m.taxa[r.taxon]), enrichedGroup: r.group, enrichedIdx: res.groups.indexOf(r.group),
  }));
  const sig = rows.filter((r) => r.q < qThresh).sort((a, b) => b.stat - a.stat);
  say(t('indval.count', { n: sig.length, total: rows.length, taxa: res.nTaxa, prev: MIN_PREV * 100, q: qThresh }));

  setIndvalUsed({ level, groupCol, blockCol: opt.block, scheme: res.scheme, permutations: res.permutations });
  noteMethods('barplots', ['indval', 'bh']);

  o.drawBars(sig, res.groups, {
    build: () => indvalScript({
      level, groupCol, blockCol: opt.block, scheme: res.scheme, permutations: res.permutations, minPrev: MIN_PREV,
      threshold: qThresh, sampleIds: m.samples, groups, blocks: block, groupOrder: res.groups,
      taxa: m.taxa, rel: m.rel,
    }),
    hasDataFiles: m.taxa.length > R_EMBED_MAX_ROWS || m.samples.length > R_EMBED_MAX_ROWS,
  });

  const scroll = document.createElement('div');
  scroll.className = 'ql-table-scroll';
  const num = (v) => '<td class="ql-num tabular">' + v + '</td>';
  scroll.innerHTML = '<table class="ql-table" data-indval-table><thead><tr>' +
    ['barplots.bmColTaxon', 'indval.colGroup', 'indval.colA', 'indval.colB', 'indval.colStat', 'indval.colP', 'barplots.bmColQ']
      .map((k) => '<th>' + t(k) + '</th>').join('') + '</tr></thead><tbody>' +
    (sig.length ? sig.map((r) => '<tr><td>' + escapeHtml(r.label) + '</td><td><span class="ql-bm-swatch" style="background:' + groupColor(r.enrichedIdx) + '"></span>' +
      escapeHtml(r.group) + '</td>' + num(r.A.toFixed(3)) + num(r.B.toFixed(3)) + num(r.stat.toFixed(3)) + num(formatP(r.p)) + num(formatP(r.q)) + '</tr>').join('')
      : '<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);padding:20px;">' + t('barplots.bmNone') + '</td></tr>') +
    '</tbody></table>';
  tableCard.appendChild(scroll);
}
