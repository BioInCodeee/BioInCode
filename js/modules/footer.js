// Pie de página común a todas las vistas. Pequeño y discreto: autoría
// (BioInCode), contacto y enlace al repositorio. Vive fuera de #app-view,
// así que no lo tocan los módulos al repintar.

import { t } from '../lib/i18n.js';
import { pwa } from '../lib/pwa.js';
import { wordmarkHtml } from '../lib/brand.js';

const REPO_URL = 'https://github.com/BioInCodeee/BioInCode';
const CONTACT = 'bioincode.info@gmail.com';

export function renderFooter(el) {
  if (!el) return;
  el.innerHTML =
    '<div class="ql-footer-inner">' +
    wordmarkHtml('ql-footer-brand') +
    '<span class="ql-footer-sep" aria-hidden="true">·</span>' +
    '<a class="ql-footer-link" href="mailto:' + CONTACT + '">' + CONTACT + '</a>' +
    '<a class="ql-footer-link" href="' + REPO_URL + '" target="_blank" rel="noopener noreferrer">' + t('footer.source') + '</a>' +
    '</div>';

  // Botón "Instalar app": solo si el navegador ofreció beforeinstallprompt
  // (Chromium en la web; oculto en el resto y una vez instalada).
  if (pwa.canInstall) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ql-footer-install';
    btn.textContent = t('pwa.install');
    btn.addEventListener('click', () => pwa.promptInstall());
    el.querySelector('.ql-footer-inner').appendChild(btn);
  } else if (isIosBrowser()) {
    // Safari de iPhone/iPad no lanza beforeinstallprompt: se explica el camino manual.
    const hint = document.createElement('span');
    hint.className = 'ql-footer-ios';
    hint.textContent = t('pwa.iosHint');
    el.querySelector('.ql-footer-inner').appendChild(hint);
  }
}

// iPhone/iPad en el navegador (no ya instalada). iPadOS se presenta como Mac con pantalla táctil.
function isIosBrowser() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !navigator.standalone;
}
