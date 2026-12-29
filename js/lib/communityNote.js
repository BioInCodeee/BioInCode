// Nota «Calculado con tu tabla de conteos…» que acompaña a las figuras hechas
// con niveles derivados (js/lib/community.js). Devuelve null si los datos se subieron.

import { t } from './i18n.js';

/** @param {{derived?:boolean,total?:number,unmatched?:number,fromNames?:boolean}|null} cl */
export function communityNote(cl) {
  if (!cl || !cl.derived) return null;
  const p = document.createElement('p');
  p.className = 'ql-note';
  p.setAttribute('data-community-note', '');
  p.style.margin = '14px 0 12px';
  const n = Number(cl.total) || 0;
  p.textContent = t(cl.fromNames ? 'community.derivedNames' : 'community.derived', { n }) +
    (cl.unmatched > 0 ? ' ' + t('community.unmatched', { n: Number(cl.unmatched) }) : '');
  return p;
}
