// Lanza LinDA en un worker. Si el navegador no deja crearlo, calcula en el hilo
// principal con el mismo resultado. Cancelar deja de llamar a los avisos: un
// cálculo viejo nunca pisa a uno nuevo.

import { lindaAnalysis, lindaShuffle } from './linda.js';

/**
 * @param {object} input  salida de buildLindaInput()
 * @param {{ B:number, seed:number, alpha:number }} options  del barajado
 * @param {{ fit:Function, progress:Function, shuffle:Function, error:Function }} on
 * @returns {() => void} cancela
 */
export function runLinda(input, options, on) {
  // solo lo que usa el cálculo: lo demás (avisos, nombres) no viaja
  const { Y, groups, levels, ref, extra, blocks } = input;
  const data = { Y, groups, levels, ref, extra, blocks };
  let live = true;
  let worker = null;
  const stop = () => { live = false; if (worker) worker.terminate(); };

  const inline = () => setTimeout(() => {
    if (!live) return;
    try {
      on.fit(lindaAnalysis(data));
      setTimeout(() => { if (live) on.shuffle(lindaShuffle({ ...data, ...options })); }, 30);
    } catch (e) { on.error(e.message); }
  }, 0);

  try {
    worker = new Worker(new URL('../workers/lindaWorker.js', import.meta.url), { type: 'module' });
  } catch (e) { inline(); return stop; }
  let answered = false;
  worker.onmessage = ({ data: m }) => {
    if (!live) return;
    answered = true;
    if (m.type === 'shuffle' || m.type === 'error') worker.terminate();
    on[m.type](m.value);
  };
  worker.onerror = () => { if (live && !answered) { worker.terminate(); inline(); } };
  worker.postMessage({ input: data, options });
  return stop;
}
