// Panel del test de permutaciones de la RDA y la dbRDA (Diversidad beta).
// La página guarda las opciones; aquí se pintan los controles y la tabla.

import { t } from '../lib/i18n.js';
import { escapeHtml } from '../lib/dom.js';
import { formatP } from '../lib/stats.js';
import { constraintTestAsync } from '../lib/heavyStats.js';

const PERMS = [99, 499, 999, 4999, 9999];
let cache = null; // { key, res }: repintar por un color no repite las permutaciones

function field(label, opts, current, onChange, attr, help) {
  const f = document.createElement('div');
  f.className = 'ql-field';
  f.style.cssText = 'flex:1 1 160px;margin:0;';
  f.innerHTML = '<label>' + label + '</label>';
  const sel = document.createElement('select');
  sel.setAttribute(attr, '');
  opts.forEach(([v, text]) => {
    const o = document.createElement('option');
    o.value = v; o.textContent = text;
    if (v === current) o.selected = true;
    sel.appendChild(o);
  });
  sel.addEventListener('change', () => onChange(sel.value));
  f.appendChild(sel);
  if (help) f.insertAdjacentHTML('beforeend', '<p class="ql-field-help">' + help + '</p>');
  return f;
}

function fill(body, res, method) {
  const note = (html, cls = 'ql-field-help') => body.insertAdjacentHTML('beforeend', '<p class="' + cls + '">' + html + '</p>');
  if (res.error) {
    body.innerHTML = '<p class="ql-field-help">' + t(res.error, { term: escapeHtml(res.term || ''), b: res.b }) + '</p>';
    return;
  }
  body.innerHTML = '';
  const pTxt = (p) => (p == null ? '-' : formatP(p));
  const row = (name, x) => '<tr><td>' + name + '</td><td class="ql-num tabular">' + x.df + '</td><td class="ql-num tabular">' + x.F.toFixed(3) + '</td><td class="ql-num tabular">' + pTxt(x.p) + '</td></tr>';
  body.insertAdjacentHTML('beforeend',
    '<div class="ql-table-scroll scroll-x"><table class="ql-table"><thead><tr><th>' + t('beta.constrTerm') + '</th><th>' + t('beta.constrDf') + '</th><th>F</th><th>p</th></tr></thead><tbody>' +
    row(t('beta.constrModel'), res.model) + res.terms.map((x) => row(escapeHtml(x.name), x)).join('') + '</tbody></table></div>');
  if (res.noTest) body.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="note">' + t(res.noTest) + '</div>');
  const pct = (v) => (100 * v).toFixed(1);
  note(res.model.adjR2 == null ? t('beta.constrR2Block', { r2: pct(res.model.R2) }) : t('beta.constrR2', { r2: pct(res.model.R2), adj: pct(res.model.adjR2) }));
  if (!res.noTest) {
    note(t(res.scheme === 'within' ? 'beta.constrSchemeWithin' : res.scheme === 'between' ? 'beta.constrSchemeBetween' : 'beta.constrSchemeFree', { b: res.nBlocks, n: res.permutations }));
    if (res.arrangements < 1e6) note(t('beta.constrPmin', { p: formatP(res.pMin), n: res.arrangements }));
  }
  if (method === 'dbrda') note(t('beta.constrSameAsPerm'));
  note(t('beta.constrLimits'));
}

/**
 * @param {HTMLElement} parent
 * @param {{method:'rda'|'dbrda', D:number[][], vars:object[], block:string, blockValues:any[]|null,
 *   blockOptions:string[], unitCol:string|null, permutations:number,
 *   onBlock:(v:string)=>void, onPerms:(n:number)=>void, onResult:(res:object)=>void}} o
 */
export function constraintPanel(parent, o) {
  const card = document.createElement('section');
  card.className = 'ql-card ql-panel';
  card.style.marginTop = '20px';
  card.setAttribute('data-constr-test', '');
  card.innerHTML = '<h2>' + t('beta.constrTitle') + '</h2>';
  const controls = document.createElement('div');
  controls.className = 'ql-inputrow';
  controls.style.cssText = 'flex-wrap:wrap;gap:14px;margin-bottom:14px;';
  controls.appendChild(field(t('beta.permBlock'), [['', t('beta.permBlockNone')], ...o.blockOptions.map((h) => [h, h])], o.block, o.onBlock, 'data-constr-block', t('beta.permBlockHelp')));
  controls.appendChild(field(t('beta.permPermutations'), PERMS.map((v) => [String(v), String(v)]), String(o.permutations), (v) => o.onPerms(parseInt(v, 10)), 'data-constr-perms'));
  card.appendChild(controls);
  if (o.unitCol) card.insertAdjacentHTML('beforeend', '<div class="ql-alert-warning" role="note" data-constr-unit-hint>' + t('beta.permUnitHint', { col: escapeHtml(o.unitCol) }) + '</div>');
  const body = document.createElement('div');
  card.appendChild(body);
  parent.appendChild(card);

  const spec = { vars: o.vars, block: o.blockValues };
  const key = JSON.stringify([spec, o.permutations, o.D]);
  const show = (res) => { fill(body, res, o.method); o.onResult(res); };
  if (cache && cache.key === key) { show(cache.res); return; }
  body.innerHTML = '<p class="ql-panel-note" role="status">' + t('beta.permCalculating') + '</p>';
  // si la página se repinta mientras tanto, `body` ya no está en el documento
  constraintTestAsync(o.D, spec, { permutations: o.permutations }).then((res) => {
    cache = { key, res };
    if (body.isConnected) show(res);
  });
}
