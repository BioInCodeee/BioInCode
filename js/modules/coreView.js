// Modo «núcleo» de la página de compartidos (venn.js): taxones con abundancia
// relativa por encima de la detección en al menos X % de las muestras o de las
// unidades. Descriptivo: no calcula ningún p.

import { state } from '../state.js';
import { t, getLang } from '../lib/i18n.js';
import { communityLevels, levelKeys } from '../lib/community.js';
import { makeGroupResolver } from '../lib/sampleMatch.js';
import { blankMask, metaLookup } from '../lib/blanks.js';
import { repeatedUnitColumn } from '../lib/repeatedUnits.js';
import { relativeMatrix } from '../lib/indval.js';
import { coreAnalysis, coreGrid } from '../lib/core.js';
import { drawVenn, drawUpset } from '../lib/setDiagram.js';
import { attachChartEditor } from '../lib/chartEditor.js';
import { shortTaxonName } from '../lib/taxonLabel.js';
import { escapeHtml, svgEl } from '../lib/dom.js';

const OTHER_RE = /^(others?|otros?)$/i;
const EMPTY = new Set(['', 'na', 'nan', 'n/a']);
const DETECTIONS = [0, 0.01, 0.1, 0.5, 1, 2, 5, 10];   // %
const PREVALENCES = [100, 90, 80, 70, 60, 50];          // %

/** Opciones que se conservan entre repintados. `unit`: null = automática. */
export const coreDefaults = () => ({ level: null, group: null, unit: null, detection: 0.1, prevalence: 80 });

const pct = (v) => (100 * v).toLocaleString(getLang(), { maximumFractionDigits: 1 });
const card = (html) => {
  const c = document.createElement('section');
  c.className = 'ql-card ql-panel';
  c.style.marginBottom = '20px';
  c.innerHTML = html;
  return c;
};

/** @returns {Array} editores de figura creados, para destruirlos al repintar */
export function renderCore(container, o, paint) {
  const editors = [];
  const levels = communityLevels();
  const meta = state.metadata;
  const keys = levelKeys(levels);
  if (!keys.includes(o.level)) o.level = keys.includes('6') ? '6' : keys[keys.length - 1];
  const table = levels.levels[o.level];
  const columns = meta ? meta.headers.filter((h) => h !== meta.sampleIdKey) : [];
  // como grupo, solo columnas con pocos valores: el diagrama usa una máscara de bits
  const distinct = (h) => new Set(meta.rows.map((r) => String(r[h] ?? '').trim()).filter(Boolean)).size;
  const groupable = columns.filter((h) => distinct(h) >= 2 && distinct(h) <= 12);
  if (o.group !== '' && !groupable.includes(o.group)) o.group = groupable.find((h) => distinct(h) <= 6) ?? '';

  const ids = table.rows.map((r) => String(r[table.headers[0]]).trim());
  const blanks = blankMask(meta, ids);
  const blankSet = new Set(ids.filter((_, i) => blanks[i]));
  const rowOf = metaLookup(meta, ids);
  const cell = (id, col) => {
    const r = rowOf(id);
    const v = r ? String(r[col] ?? '').trim() : '';
    return EMPTY.has(v.toLowerCase()) ? '' : v;
  };

  const detected = o.group ? repeatedUnitColumn(meta, o.group, ids.filter((id) => !blankSet.has(id))) : null;
  if (o.unit !== null && o.unit !== '' && (!columns.includes(o.unit) || o.unit === o.group)) o.unit = null;
  const unitCol = o.unit === null ? (detected || '') : o.unit;

  let noUnit = 0;
  const m = relativeMatrix(table, {
    skip: (h) => OTHER_RE.test(String(h).trim()),
    keep: (id) => {
      if (blankSet.has(id)) return false;
      if (unitCol && !cell(id, unitCol)) { noUnit++; return false; }
      return true;
    },
  });

  // ---- controles ----
  const controls = card('<h2>' + t('ui.controls') + '</h2>');
  const grid = document.createElement('div');
  grid.className = 'ql-mapping-grid';
  controls.appendChild(grid);
  const field = (label, help, input) => {
    const f = document.createElement('div');
    f.className = 'ql-field';
    f.innerHTML = '<label>' + label + '</label>';
    f.appendChild(input);
    if (help) f.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + help + '</p>');
    grid.appendChild(f);
  };
  const select = (attr, options, value, set) => {
    const s = document.createElement('select');
    s.setAttribute(attr, '');
    options.forEach(([v, text]) => {
      const op = document.createElement('option');
      op.value = v; op.textContent = text; op.selected = v === value;
      s.appendChild(op);
    });
    s.addEventListener('change', () => { set(s.value); paint(); });
    return s;
  };
  const number = (attr, value, set) => {
    const i = document.createElement('input');
    i.type = 'number'; i.min = '0'; i.max = '100'; i.step = 'any'; i.value = value;
    i.setAttribute(attr, '');
    i.addEventListener('change', () => { const v = Number(i.value); if (i.value !== '' && v >= 0 && v <= 100) { set(v); paint(); } });
    return i;
  };
  field(t('barplots.levelLabel'), '', select('data-core-level', keys.map((k) => [k, t('barplots.level', { n: k })]), o.level, (v) => { o.level = v; }));
  if (meta) {
    field(t('core.groupLabel'), '', select('data-core-group', [['', t('core.none')], ...groupable.map((c) => [c, c])], o.group, (v) => { o.group = v; }));
    field(t('core.unitLabel'), t('core.unitHelp'), select('data-core-unit', [['', t('core.perSample')], ...columns.filter((c) => c !== o.group).map((c) => [c, c])], unitCol, (v) => { o.unit = v; }));
  }
  field(t('core.detectionLabel'), t('core.detectionHelp'), number('data-core-detection', o.detection, (v) => { o.detection = v; }));
  field(t('core.prevalenceLabel'), '', number('data-core-prevalence', o.prevalence, (v) => { o.prevalence = v; }));
  container.appendChild(controls);

  const note = (text, warn) => controls.insertAdjacentHTML('beforeend', warn
    ? '<div class="ql-alert-warning" role="note" data-core-warn>' + text + '</div>'
    : '<p class="ql-field-help">' + text + '</p>');
  if (blankSet.size) note(t('indval.blanks', { n: blankSet.size }));
  if (noUnit) note(t('indval.noBlockValue', { n: noUnit, col: escapeHtml(unitCol) }));
  if (!m.samples.length) { note(t('core.noSamples'), true); return editors; }
  const minReads = Math.min(...m.totals);
  if (m.isCounts && o.detection / 100 < 1 / minReads) note(t('core.depthWarn', { n: minReads }), true);

  const groupOf = o.group ? makeGroupResolver(meta, o.group) : null;
  const groups = groupOf ? m.samples.map((s) => (groupOf(s) ? String(groupOf(s)) : null)) : null;
  const units = unitCol ? m.samples.map((s) => cell(s, unitCol)) : null;
  if (units && groups && new Set(units).size < new Set(units.map((u, i) => JSON.stringify([u, groups[i]]))).size) {
    note(t('core.unitShared', { col: escapeHtml(unitCol) }), true);
  }
  const res = coreAnalysis({
    rel: m.rel, detection: o.detection / 100, prevalence: o.prevalence / 100,
    units, groups,
  });

  const mean = m.taxa.map((_, j) => res.matrix.reduce((a, row) => a + row[j], 0) / res.n);
  const stat = (label, value) => '<div class="ql-stat"><div class="ql-stat-label">' + label + '</div><div class="ql-stat-value" style="font-size:20px;">' + value + '</div></div>';
  controls.insertAdjacentHTML('beforeend', '<div class="ql-stats" style="margin-top:16px;">' +
    stat(t(unitCol ? 'alpha.statUnits' : 'alpha.statSamples'), '<span data-core-n>' + res.n + '</span>') +
    stat(t('core.statCore'), '<span data-core-size>' + res.core.length + '</span>') + '</div>' +
    '<p class="ql-field-help">' + t('core.descriptive') + '</p>');

  // ---- tabla del núcleo global ----
  const inGroup = res.groups.map((g) => new Set(g.core));
  const rows = res.core.slice().sort((a, b) => res.prevalence[b] - res.prevalence[a] || mean[b] - mean[a]);
  const tableCard = card('<h2>' + t('core.tableTitle') + '</h2>');
  tableCard.insertAdjacentHTML('beforeend', '<div class="ql-table-scroll"><table class="ql-table" data-core-table><thead><tr><th>' +
    t('barplots.bmColTaxon') + '</th><th>' + t('core.colPrevalence') + '</th><th>' + t('core.colMean') + '</th>' +
    res.groups.map((g) => '<th>' + escapeHtml(t('core.colInGroup', { group: g.name })) + '</th>').join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map((j) => '<tr><td>' + escapeHtml(shortTaxonName(m.taxa[j])) + '</td><td class="ql-num tabular">' + pct(res.prevalence[j]) +
      '</td><td class="ql-num tabular">' + pct(mean[j]) + '</td>' + inGroup.map((s) => '<td>' + (s.has(j) ? '✓' : '') + '</td>').join('') + '</tr>').join('')
      : '<tr><td colspan="' + (3 + res.groups.length) + '" style="text-align:center;color:var(--ink-muted);padding:20px;">' + t('core.empty') + '</td></tr>') +
    '</tbody></table></div>');
  container.appendChild(tableCard);

  // ---- núcleo de cada grupo, como conjuntos ----
  if (res.groups.length >= 2) {
    const names = res.groups.map((g) => g.name);
    const byMask = new Map();
    m.taxa.forEach((taxon, j) => {
      const mask = inGroup.reduce((a, s, gi) => a | (s.has(j) ? 1 << gi : 0), 0);
      if (!mask) return;
      if (!byMask.has(mask)) byMask.set(mask, []);
      byMask.get(mask).push(taxon);
    });
    const panel = card('<h2>' + t('core.byGroupTitle') + '</h2><p class="ql-panel-note">' +
      res.groups.map((g) => escapeHtml(t('core.groupSize', { group: g.name, n: g.n, core: g.core.length }))).join(' · ') + '</p>');
    const wrap = document.createElement('div');
    wrap.className = 'ql-chartwrap scroll-x';
    panel.appendChild(wrap);
    container.appendChild(panel);
    if (byMask.size) {
      const presence = new Map(res.groups.map((g) => [g.name, new Set(g.core.map((j) => m.taxa[j]))]));
      let svg;
      if (names.length <= 4) {
        wrap.style.maxWidth = '800px'; wrap.style.margin = '0 auto';
        svg = drawVenn(wrap, names, byMask, () => {});
      } else svg = drawUpset(wrap, names, byMask, presence, () => {});
      const vb = svg.viewBox.baseVal;
      editors.push(attachChartEditor({
        key: 'core-groups', svg, mount: panel, filename: 'core-' + o.group, lang: getLang(),
        elements: [{ id: 'title', create: { text: t('core.byGroupTitle'), x: vb.x + vb.width / 2, y: vb.y + 16, anchor: 'middle', cls: 'ce-title' } }],
        paletteSeries: names.map((g, i) => ({ id: 's' + i, label: g })), paletteType: 'categorical',
        onReset: () => paint(),
      }));
    }
  }

  // ---- rejilla prevalencia × detección ----
  const counts = coreGrid(res.matrix, DETECTIONS.map((d) => d / 100), PREVALENCES.map((p) => p / 100));
  const max = Math.max(1, ...counts.flat());
  const panel = card('<h2>' + t('core.gridTitle') + '</h2><p class="ql-panel-note">' + t('core.gridNote') + '</p>');
  const wrap = document.createElement('div');
  wrap.className = 'ql-chartwrap';
  const W = 640, mL = 80, mT = 44, cw = (W - mL - 10) / DETECTIONS.length, ch = 34;
  const H = mT + PREVALENCES.length * ch + 44;
  const svg = svgEl('svg', { class: 'ql-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': t('core.gridTitle') });
  const text = (x, y, cls, anchor, value, extra = {}) => {
    const e = svgEl('text', { x, y, class: cls, 'text-anchor': anchor, ...extra });
    e.textContent = value;
    svg.appendChild(e);
  };
  counts.forEach((row, r) => {
    text(mL - 8, mT + r * ch + ch / 2 + 4, 'ql-tick-label', 'end', PREVALENCES[r] + ' %');
    row.forEach((n, c) => {
      svg.appendChild(svgEl('rect', { x: mL + c * cw, y: mT + r * ch, width: cw - 2, height: ch - 2, rx: 2, fill: 'var(--accent)', 'fill-opacity': (0.06 + 0.5 * n / max).toFixed(3) }));
      text(mL + c * cw + cw / 2 - 1, mT + r * ch + ch / 2 + 3, 'ql-tick-label', 'middle', String(n));
    });
  });
  DETECTIONS.forEach((d, c) => text(mL + c * cw + cw / 2, mT + PREVALENCES.length * ch + 14, 'ql-tick-label', 'middle', d.toLocaleString(getLang()) + ' %'));
  text(mL + (W - mL) / 2, H - 8, 'ql-axis-label', 'middle', t('core.detectionLabel'), { 'data-ce': 'xtitle' });
  const yMid = mT + PREVALENCES.length * ch / 2;
  text(14, yMid, 'ql-axis-label', 'middle', t('core.prevalenceLabel'), { transform: 'rotate(-90 14 ' + yMid + ')', 'data-ce': 'ytitle' });
  wrap.appendChild(svg);
  panel.appendChild(wrap);
  container.appendChild(panel);
  editors.push(attachChartEditor({
    key: 'core-grid', svg, mount: panel, filename: 'core-grid', lang: getLang(),
    elements: [
      { id: 'title', create: { text: t('core.gridTitle'), x: W / 2, y: 22, anchor: 'middle', cls: 'ce-title' } },
      { id: 'xtitle', selector: '[data-ce="xtitle"]' },
      { id: 'ytitle', selector: '[data-ce="ytitle"]' },
    ],
    onReset: () => paint(),
  }));
  return editors;
}
