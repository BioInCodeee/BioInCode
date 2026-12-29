// Worker (módulo ES) de LinDA: primero devuelve el análisis y después, poco a
// poco, la prueba de etiquetas barajadas (200 ajustes: ~1 s con 250 taxones,
// bastante más con miles). Cliente: js/lib/lindaClient.js.

import { lindaAnalysis, lindaShuffle } from '../lib/linda.js';

self.onmessage = ({ data: { input, options } }) => {
  try {
    self.postMessage({ type: 'fit', value: lindaAnalysis(input) });
    let last = 0;
    const onProgress = (i, n) => { if (i === n || Date.now() - last > 120) { last = Date.now(); self.postMessage({ type: 'progress', value: i / n }); } };
    self.postMessage({ type: 'shuffle', value: lindaShuffle({ ...input, ...options, onProgress }) });
  } catch (e) {
    self.postMessage({ type: 'error', value: e && e.message ? e.message : String(e) });
  }
};
