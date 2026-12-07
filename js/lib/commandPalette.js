// Buscador global (Ctrl/Cmd + K, o el botón de la barra superior): una lista
// filtrable de todos los análisis y páginas. Flechas para moverse, Intro para
// ir, Escape para cerrar. Es un diálogo modal con el foco atrapado (mismo
// patrón que modal.js) y no guarda nada.

import { t } from './i18n.js';
import { trapFocus } from './modal.js';
import { ROUTES, GROUPS } from '../modules/shell.js';
import { escapeHtml } from './dom.js';

let overlay = null;
let untrap = null;
let opener = null;

// sin acentos y en minúsculas: «Diversidad alfa» se encuentra con «diver alfa»
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function entries() {
  return ROUTES.map((r) => {
    const g = GROUPS.find((x) => x.id === r.group);
    return { href: '#/' + r.id, label: t(r.navKey), group: g ? t(g.titleKey) : '' };
  });
}

export function closePalette() {
  if (!overlay) return;
  if (untrap) { untrap(); untrap = null; }
  overlay.remove();
  overlay = null;
  document.documentElement.classList.remove('bc-palette-open');
  if (opener && document.contains(opener)) opener.focus();
  opener = null;
}

export function openPalette() {
  if (overlay) return;
  opener = document.activeElement;
  const all = entries();
  overlay = document.createElement('div');
  overlay.className = 'bc-palette';
  overlay.innerHTML =
    '<div class="bc-palette-card" role="dialog" aria-modal="true" aria-label="' + escapeHtml(t('shell.searchTitle')) + '">' +
    '<div class="bc-palette-field">' +
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
    '<input type="search" autocomplete="off" spellcheck="false" placeholder="' + escapeHtml(t('shell.searchPlaceholder')) + '" aria-label="' + escapeHtml(t('shell.searchTitle')) + '">' +
    '<kbd>Esc</kbd></div>' +
    '<ul class="bc-palette-list" role="listbox"></ul></div>';
  document.body.appendChild(overlay);
  document.documentElement.classList.add('bc-palette-open');

  const input = overlay.querySelector('input');
  const list = overlay.querySelector('ul');
  let shown = [];
  let sel = 0;

  function paint() {
    const q = norm(input.value.trim());
    shown = q ? all.filter((e) => norm(e.label + ' ' + e.group).includes(q)) : all;
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.innerHTML = shown.length
      ? shown.map((e, i) => '<li role="option" id="bc-pal-' + i + '" aria-selected="' + (i === sel) + '"><a href="' + e.href + '">' +
        '<span>' + escapeHtml(e.label) + '</span><small>' + escapeHtml(e.group) + '</small></a></li>').join('')
      : '<li class="bc-palette-empty">' + escapeHtml(t('shell.searchEmpty')) + '</li>';
    const cur = list.querySelector('[aria-selected="true"]');
    if (cur) { input.setAttribute('aria-activedescendant', cur.id); cur.scrollIntoView({ block: 'nearest' }); }
  }

  input.addEventListener('input', () => { sel = 0; paint(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
    else if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); const h = shown[sel].href; closePalette(); location.hash = h; }
  });
  list.addEventListener('click', (e) => { if (e.target.closest('a[href]')) closePalette(); });
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) closePalette(); });
  untrap = trapFocus(overlay.querySelector('.bc-palette-card'), closePalette);
  paint();
  input.focus();
}

/** Atajo global Ctrl/Cmd + K. Llamar una sola vez al arrancar. */
export function initPaletteShortcut() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (overlay) closePalette(); else openPalette();
    }
  });
}
