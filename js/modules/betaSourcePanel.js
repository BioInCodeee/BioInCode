// Panel «Distancias» de Diversidad beta: de dónde salen (matrices subidas o
// tabla de conteos), con qué opciones se calculan y qué muestras quedan fuera.
// El cálculo está en js/lib/betaDistances.js y las opciones en js/lib/betaSource.js.

import { state } from '../state.js';
import { t } from '../lib/i18n.js';
import { escapeHtml } from '../lib/dom.js';
import { toDelimitedText } from '../lib/csv.js';
import { downloadText, rScriptControls, R_EMBED_MAX_ROWS } from '../lib/rScript.js';
import { betaDistanceScript } from '../lib/betaRScript.js';
import { betaOpt } from '../lib/betaSource.js';
import { BETA_METRICS, BETA_SEED, PSEUDO, MIN_PREV } from '../lib/betaDistances.js';

const LIST = 8;
const names = (list) => escapeHtml(list.slice(0, LIST).join(', ') + (list.length > LIST ? '…' : ''));

/**
 * @param {{ counts:boolean, inp:object|null, res:object|null, pending:boolean }} cur
 * @param {() => void} onChange  repinta la página con las opciones nuevas
 */
export function betaSourcePanel(cur, onChange) {
  const box = document.createElement('section');
  box.className = 'ql-card ql-panel';
  box.style.marginTop = '18px';
  box.setAttribute('data-beta-source', '');
  box.innerHTML = '<h2>' + t('beta.srcTitle') + '</h2>';
  const row = document.createElement('div');
  row.className = 'ql-inputrow';
  row.style.cssText = 'flex-wrap:wrap;gap:14px;margin-bottom:10px;align-items:flex-start;';
  box.appendChild(row);

  const field = (key, label, control, help) => {
    const f = document.createElement('div');
    f.className = 'ql-field';
    f.style.cssText = 'flex:1 1 170px;margin:0;';
    const l = document.createElement('label');
    l.textContent = label;
    control.dataset.beta = key;
    l.appendChild(control);
    f.appendChild(l);
    if (help) f.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + help + '</p>');
    row.appendChild(f);
  };
  const select = (list, value, set) => {
    const s = document.createElement('select');
    list.forEach(([v, text]) => { const o = document.createElement('option'); o.value = v; o.textContent = text; o.selected = v === value; s.appendChild(o); });
    s.addEventListener('change', () => { set(s.value); onChange(); });
    return s;
  };

  if (state.betaDiversity || state.ordination) {
    field('source', t('beta.srcLabel'), select([['uploaded', t('beta.srcUploaded')], ['counts', t('beta.srcCounts')]], cur.counts ? 'counts' : 'uploaded', (v) => { betaOpt.source = v; }));
  }
  if (!cur.counts) return box;

  const { inp, res } = cur;
  const ait = betaOpt.metric === 'Aitchison';
  const rare = !ait && betaOpt.norm === 'rarefy';
  field('metric', t('beta.metricLabel'), select(BETA_METRICS.map((m) => [m, m]), betaOpt.metric, (v) => { betaOpt.metric = v; }));
  if (!ait) field('norm', t('beta.normLabel'), select([['rarefy', t('beta.normRarefy')], ['prop', t('beta.normProp')]], betaOpt.norm, (v) => { betaOpt.norm = v; }));
  if (rare) {
    const i = document.createElement('input');
    Object.assign(i, { type: 'number', min: 1, step: 1, value: inp.depth, max: Math.max(...inp.totals) });
    i.addEventListener('change', () => { const v = Math.floor(Number(i.value)); betaOpt.depth = v >= 1 && v !== inp.defaultDepth ? v : null; onChange(); });
    field('depth', t('beta.depthLabel'), i, t('beta.depthHelp', { n: inp.defaultDepth }));
  }
  if (inp.hasGenus) field('rank', t('beta.rankLabel'), select([['counts', t('beta.rankTable')], ['6', t('beta.rankGenus')]], betaOpt.rank, (v) => { betaOpt.rank = v; }));
  if (inp.blankNames.length) {
    const l = document.createElement('label');
    l.className = 'ql-checkrow';
    const c = document.createElement('input');
    c.type = 'checkbox'; c.checked = betaOpt.blanks; c.dataset.beta = 'blanks';
    c.addEventListener('change', () => { betaOpt.blanks = c.checked; onChange(); });
    l.append(c, ' ' + t('beta.includeBlanks', { n: inp.blankNames.length }));
    box.appendChild(l);
  }

  const warn = (html) => box.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="note" data-beta-alert>' + html + '</div>');
  const note = (text) => { const p = document.createElement('p'); p.className = 'ql-panel-note'; p.dataset.betaNote = ''; p.textContent = text; box.appendChild(p); };
  if (cur.pending) { box.insertAdjacentHTML('beforeend', '<p class="ql-panel-note" role="status">' + t('beta.srcCalculating') + '</p>'); return box; }
  const d = res.dist;
  const total = inp.table.samples.filter((_, j) => !inp.excluded[j]).length;
  if (inp.blankNames.length && !betaOpt.blanks) note(t('beta.noteBlanksOut', { list: inp.blankNames.slice(0, LIST).join(', ') + (inp.blankNames.length > LIST ? '…' : '') }));
  if (d.ok && ait) note(t('beta.noteAitchison', { ps: String(PSEUDO), n: d.taxaIn, prev: 100 * MIN_PREV }));
  if (rare) {
    const used = inp.totals.reduce((s, x, j) => s + (!inp.excluded[j] ? x : 0), 0);
    const kept = inp.totals.filter((x, j) => !inp.excluded[j] && x >= inp.depth).length;
    const pct = used ? (100 * inp.depth * kept) / used : 0;
    if (d.ok) note(t('beta.noteRarefy', { depth: inp.depth, seed: BETA_SEED, k: d.sampleIds.length, n: total, pct: pct < 10 ? pct.toFixed(1) : pct.toFixed(0) }));
    if (d.ok && d.lowDepth.length) warn(t('beta.warnLowDepth', { depth: inp.depth, list: names(d.lowDepth) }));
    if (pct < 10) warn(t('beta.warnReadsLost'));
    if (inp.options.length > 1) {
      const rows = inp.options.map((o) => '<tr><td class="ql-num tabular">' + o.depth + '</td><td class="ql-num tabular">' + o.kept + ' / ' + o.n + '</td><td class="ql-num tabular">' + o.usedPct.toFixed(0) + ' %</td></tr>').join('');
      box.insertAdjacentHTML('beforeend', '<details data-beta-depths' + (pct < 10 || !d.ok ? ' open' : '') + '><summary>' + t('beta.depthTable') + '</summary><div class="ql-table-scroll scroll-x"><table class="ql-table"><thead><tr><th>' +
        t('beta.depthLabel') + '</th><th>' + t('beta.depthKept') + '</th><th>' + t('beta.depthUsed') + '</th></tr></thead><tbody>' + rows + '</tbody></table></div></details>');
    }
  } else if (d.ok && !ait) {
    if (betaOpt.metric === 'Jaccard') warn(t('beta.warnJaccardProp')); else note(t('beta.noteProp'));
  }
  if (!d.ok) { warn(t(d.err)); return box; }
  if (d.empty.length) warn(t('beta.warnEmpty', { list: names(d.empty) }));

  const actions = document.createElement('div');
  actions.className = 'ql-actions';
  actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center';
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'ql-btn'; b.dataset.beta = 'download';
  b.textContent = t('beta.downloadMatrix');
  b.addEventListener('click', () => downloadText('distancias_' + d.metric.toLowerCase().replace(/[^a-z]/g, '_') + '.tsv',
    toDelimitedText(['sample-id', ...d.sampleIds], d.sampleIds.map((s, i) => Object.fromEntries([['sample-id', s], ...d.sampleIds.map((x, j) => [x, String(d.matrix[i][j])])])), '\t'), 'text/tab-separated-values;charset=utf-8'));
  actions.appendChild(b);
  const { table } = inp;
  const at = d.sampleIds.map((s) => table.samples.indexOf(s));
  actions.appendChild(rScriptControls({
    build: () => {
      const rows = table.Y.map((_, i) => i).filter((i) => at.some((j) => table.Y[i][j] > 0));
      return betaDistanceScript({
        taxa: rows.map((i) => table.taxa[i]), samples: d.sampleIds, Y: rows.map((i) => at.map((j) => table.Y[i][j])),
        metric: d.metric, norm: betaOpt.norm, depth: d.depth, seed: BETA_SEED, minPrev: MIN_PREV, pseudo: PSEUDO,
      });
    },
    hasDataFiles: table.taxa.length > R_EMBED_MAX_ROWS,
  }));
  box.appendChild(actions);
  return box;
}
