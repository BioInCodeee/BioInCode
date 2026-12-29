// Nombre corto de un taxón para ejes, leyendas y tablas.

import { t } from './i18n.js';

const EMPTY_RE = /^_*$/;                                                        // «», «__»
const VAGUE_RE = /^(uncultured|unidentified|metagenome|ambiguous_taxa)([ _].*)?$/i; // nombres que no dicen qué es

/**
 * «d__Bacteria;…;g__Bacillus» → «Bacillus». Si el último rango viene vacío
 * («…;f__Rhizobiaceae;__») o con un nombre genérico, se dice el último con nombre:
 * «Rhizobiaceae (sin clasificar)», «Rhizobiaceae (uncultured)». Así no hay varios
 * «__» distintos en la misma leyenda.
 */
export function shortTaxonName(fullTax) {
  const names = String(fullTax ?? '').split(';').map((p) => p.trim().replace(/^([a-z]|D_\d+)__/i, '').trim());
  const last = names[names.length - 1];
  const vague = VAGUE_RE.test(last);
  if (!EMPTY_RE.test(last) && !vague) return last;
  const known = names.filter((n) => !EMPTY_RE.test(n) && !VAGUE_RE.test(n)).pop();
  if (!known) return vague ? last : t('barplots.unclassified');
  if (/^unassigned$/i.test(known)) return known;
  return vague ? known + ' (' + last + ')' : t('barplots.unclassifiedIn', { name: known });
}
