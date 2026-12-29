// Miniaturas de la portada: un pictograma por módulo, en una sola gama (el
// color de marca en tres intensidades + gris de línea) para que la rejilla se
// lea como una familia y no compita con los colores de DATOS de las figuras.
// Son ilustraciones, no datos: ninguna cifra ni color de aquí significa nada.
// Los colores salen de clases (.th-1/.th-2/.th-3/.th-l en css/bioincode.css),
// así que siguen solos al tema claro/oscuro.

const bars = (xs, hs, cls) => xs.map((x, i) => `<rect class="${cls[i % cls.length]}" x="${x}" y="${64 - hs[i]}" width="9" height="${hs[i]}" rx="1.5"/>`).join('');

const THUMBS = {
  controles: () =>
    '<path class="th-l" d="M8 64h104M8 10v54" fill="none"/>' +
    [[20, 20, 0], [34, 30, 0], [46, 22, 0], [60, 40, 0], [76, 34, 0], [26, 52, 1], [40, 56, 1], [92, 18, 0], [100, 44, 0]]
      .map(([x, y, f]) => `<circle class="${f ? 'th-2' : 'th-1'}" cx="${x}" cy="${y}" r="4.5" fill-opacity=".75"/>`).join(''),
  qc: () =>
    '<path class="th-l" d="M8 64h104M8 10v54" fill="none"/>' +
    bars([14, 27, 40, 53, 66, 79, 92], [30, 38, 44, 46, 41, 26, 18], ['th-2']) +
    '<path class="th-1" d="M8 26h104" fill="none" stroke-dasharray="4 3"/>',
  barplots: () =>
    '<path class="th-l" d="M8 64h104" fill="none"/>' +
    [14, 32, 50, 68, 86].map((x, i) => {
      const a = [26, 18, 30, 22, 28][i], b = [16, 22, 12, 20, 14][i], c = [12, 12, 10, 10, 12][i];
      return `<rect class="th-3" x="${x}" y="${64 - a - b - c}" width="14" height="${c}" rx="1"/>` +
        `<rect class="th-2" x="${x}" y="${64 - a - b}" width="14" height="${b}"/>` +
        `<rect class="th-1" x="${x}" y="${64 - a}" width="14" height="${a}"/>`;
    }).join(''),
  alfa: () =>
    '<path class="th-l" d="M8 64h104" fill="none"/>' +
    [[22, 34, 24, 16, 46], [54, 28, 18, 8, 40], [86, 20, 12, 4, 30]].map(([cx, q1, q3, lo, hi], i) =>
      `<path class="th-l" d="M${cx} ${64 - hi}v${hi - lo}" fill="none"/>` +
      `<rect class="${['th-1', 'th-2', 'th-3'][i]}" x="${cx - 9}" y="${64 - q1}" width="18" height="${q1 - q3}" rx="2"/>` +
      `<path class="th-l" d="M${cx - 9} ${64 - (q1 + q3) / 2}h18" fill="none" stroke-width="2"/>`).join(''),
  beta: () => {
    let g = '';
    for (let r = 0; r < 6; r++) for (let c = 0; c < 9; c++) {
      const d = Math.abs(r - (c * 6) / 9);
      g += `<rect class="${d < 0.8 ? 'th-1' : d < 1.8 ? 'th-2' : d < 3 ? 'th-3' : 'th-l'}" x="${14 + c * 10.5}" y="${8 + r * 9.4}" width="9.5" height="8.4" rx="1.2"${d >= 3 ? ' fill-opacity=".5"' : ''}/>`;
    }
    return g;
  },
  arbolcalor: () =>
    '<path class="th-l" d="M10 36h14M24 20v32M24 20h16M24 52h16M40 12v16M40 12h18M40 28h18M40 44v16M40 44h18M40 60h18" fill="none" stroke-width="1.6"/>' +
    [[60, 12], [60, 28], [60, 44], [60, 60]].map(([x, y], i) => `<rect class="${['th-1', 'th-2', 'th-3', 'th-2'][i]}" x="${x}" y="${y - 4}" width="${[44, 30, 20, 36][i]}" height="8" rx="2"/>`).join(''),
  temporal: () =>
    '<path class="th-l" d="M8 64h104M8 10v54" fill="none"/>' +
    '<path class="th-1" d="M10 50 30 40 50 44 70 24 90 28 110 14" fill="none" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<path class="th-2" d="M10 56 30 52 50 54 70 44 90 46 110 38" fill="none" stroke-width="2.4" stroke-linejoin="round"/>',
  venn: () =>
    '<circle class="th-1" cx="46" cy="36" r="22" fill-opacity=".45"/><circle class="th-2" cx="74" cy="36" r="22" fill-opacity=".45"/>',
  correlograma: () => {
    let g = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      if (c > r) continue;
      const v = r === c ? 1 : ((r * 3 + c * 5) % 7) / 7;
      g += `<circle class="${v > 0.66 ? 'th-1' : v > 0.33 ? 'th-2' : 'th-3'}" cx="${30 + c * 20}" cy="${14 + r * 15}" r="${3 + v * 5.5}"/>`;
    }
    return g;
  },
  diferencial: () =>
    '<path class="th-l" d="M8 64h104M60 8v56" fill="none"/>' +
    [[22, 50], [30, 38], [38, 44], [44, 54], [52, 58], [68, 56], [76, 46], [84, 36], [92, 22], [100, 18], [90, 40], [30, 28], [100, 34]]
      .map(([x, y], i) => `<circle class="${x < 40 || x > 84 ? (i % 2 ? 'th-1' : 'th-2') : 'th-3'}" cx="${x}" cy="${y}" r="3"/>`).join(''),
  funcional: () =>
    [[24, 20, 7], [52, 26, 11], [82, 18, 8], [36, 48, 9], [70, 50, 12], [98, 44, 6]]
      .map(([x, y, r], i) => `<circle class="${['th-2', 'th-1', 'th-3', 'th-1', 'th-2', 'th-3'][i]}" cx="${x}" cy="${y}" r="${r}" fill-opacity=".85"/>`).join(''),
  inferencia: () =>
    '<path class="th-l" d="M30 36 60 16M30 36 60 56M60 16 92 36M60 56 92 36M60 16 60 56" fill="none" stroke-width="1.6"/>' +
    [[30, 36, 8, 'th-2'], [60, 16, 9, 'th-1'], [60, 56, 7, 'th-3'], [92, 36, 8, 'th-2']].map(([x, y, r, c]) => `<circle class="${c}" cx="${x}" cy="${y}" r="${r}"/>`).join(''),
  recuentos: () => {
    let g = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
      g += `<circle class="${(r * 7 + c * 3) % 5 === 0 ? 'th-1' : (r + c) % 3 === 0 ? 'th-2' : 'th-3'}" cx="${22 + c * 15.5}" cy="${14 + r * 14.5}" r="5.2"/>`;
    }
    return g;
  },
  placa: () =>
    '<circle class="th-l" cx="60" cy="36" r="27" fill="none" stroke-width="2"/>' +
    [[50, 26], [64, 24], [72, 36], [56, 40], [46, 42], [66, 48], [58, 32], [74, 28]].map(([x, y], i) => `<circle class="${i % 3 === 0 ? 'th-1' : 'th-2'}" cx="${x}" cy="${y}" r="3.4"/>`).join(''),
  primers: () =>
    '<path class="th-l" d="M10 24h100M10 48h100" fill="none"/>' +
    '<rect class="th-1" x="18" y="19" width="34" height="10" rx="2"/><rect class="th-2" x="62" y="43" width="34" height="10" rx="2"/>' +
    '<path class="th-3" d="M52 24h10M96 48h8" fill="none" stroke-width="2"/>',
  arbol: () =>
    '<path class="th-1" d="M12 36h16M28 20v32M28 20h24M28 52h24M52 12v16M52 12h22M52 28h22M52 44v16M52 44h22M52 60h22" fill="none" stroke-width="2.2" stroke-linecap="round"/>' +
    [12, 28, 44, 60].map((y) => `<circle class="th-2" cx="78" cy="${y}" r="3"/>`).join(''),
  sanger: () =>
    '<path class="th-1" d="M8 52C16 52 16 18 24 18S32 52 40 52 48 30 56 30 64 52 72 52 80 14 88 14 96 52 104 52" fill="none" stroke-width="2.2"/>' +
    '<path class="th-2" d="M8 58C20 58 22 44 32 44S44 58 56 58 68 40 80 40 96 58 108 58" fill="none" stroke-width="2.2"/>',
};

/** SVG decorativo (aria-hidden) de un módulo; '' si no hay pictograma. */
export function moduleThumb(id) {
  const body = THUMBS[id];
  if (!body) return '';
  return '<svg class="bc-thumb" viewBox="0 0 120 72" aria-hidden="true" focusable="false">' + body() + '</svg>';
}
