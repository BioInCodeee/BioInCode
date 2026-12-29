// Réplica de decontam 1.28 (Davis et al. 2018, Microbiome 6:226,
// doi:10.1186/s40168-018-0605-2): puntuación de prevalencia y de frecuencia,
// con la misma tabla 2×2, la misma prueba y los mismos casos límite que
// decontam:::isContaminantPrevalence / isContaminantFrequency. Pura, sin DOM.
//
// Tratamiento de las muestras, copiado de decontam:::.is_contaminant:
//  - las muestras con 0 lecturas en total se quitan antes de todo (si es un
//    control, ya no cuenta como control);
//  - la abundancia relativa se calcula sobre todos los taxones de la tabla;
//  - prevalencia: usa controles y muestras; frecuencia: solo las muestras que
//    no son controles (el paquete hace `seqtab[!neg, ]`), con su concentración;
//  - un taxón en una sola muestra (o en ninguna) da NA y nunca se marca;
//  - un taxón presente en todas las muestras da 0,5.
//
// Devuelve claves de error (`decontam.err.*`), no textos.

import { gammaP, gammaQcf, logGamma, incompleteBeta } from './stats.js';
import { mulberry32 } from './groupBoxplot.js';

/** Cola superior de la normal estándar, P(Z > z), con precisión relativa en la cola. */
export function normalUpper(z) {
  if (Number.isNaN(z)) return NaN;
  if (z === Infinity) return 0;
  if (z === -Infinity) return 1;
  if (z === 0) return 0.5;
  const x2 = (z * z) / 2;
  const half = 0.5 * (x2 < 1.5 ? 1 - gammaP(0.5, x2) : gammaQcf(0.5, x2));
  return z > 0 ? half : 1 - half;
}

// ---- hipergeométrica ----------------------------------------------------------

const LF = [0];
function logFactorial(n) {
  while (LF.length <= n) LF.push(LF[LF.length - 1] + Math.log(LF.length));
  return LF[n];
}
const logChoose = (n, k) => logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** Fisher unilateral «greater» con la corrección mid-p de decontam:::fisher.pval:
 *  P(X ≥ a) − P(X = a)/2 con X ~ Hiper(m = a+c presentes, n = b+d ausentes, k = a+b controles). */
function fisherMidP(a, b, c, d) {
  const m = a + c, n = b + d, k = a + b;
  const lgDen = logChoose(m + n, k);
  const pmf = (x) => Math.exp(logChoose(m, x) + logChoose(n, k - x) - lgDen);
  let upper = 0;
  for (let x = Math.min(m, k); x >= a; x--) upper += pmf(x);
  return upper - pmf(a) / 2;
}

/**
 * Puntuación de prevalencia de un taxón (decontam:::isContaminantPrevalence,
 * method = "auto"): prop.test(alternative = "greater") con la corrección de
 * Yates y, si alguna frecuencia esperada es menor que 5, Fisher con mid-p.
 * @param {number} a controles con el taxón
 * @param {number} b controles sin él
 * @param {number} c muestras con él
 * @param {number} d muestras sin él
 * @returns {number} p (cuanto más bajo, más probable contaminante); NaN = NA
 */
export function prevalenceScore(a, b, c, d) {
  const n1 = a + b, n2 = c + d;
  if (!(a + c > 1) || !(n1 > 0) || !(n2 > 0)) return NaN;
  if (b + d === 0) return 0.5;
  const p = (a + c) / (n1 + n2);
  const E = [n1 * p, n1 * (1 - p), n2 * p, n2 * (1 - p)];
  if (E.some((e) => e < 5)) return fisherMidP(a, b, c, d);
  const delta = a / n1 - c / n2;
  const yates = Math.min(0.5, Math.abs(delta) / (1 / n1 + 1 / n2));
  const obs = [a, b, c, d]; // en el orden de E: (ctl con, ctl sin, muestra con, muestra sin)
  const chi = obs.reduce((s, o, i) => s + (Math.abs(o - E[i]) - yates) ** 2 / E[i], 0);
  const z = Math.sign(delta) * Math.sqrt(chi);
  return normalUpper(z);
}

/**
 * Puntuación de frecuencia (decontam:::isContaminantFrequency): compara el
 * ajuste log f = intercepto − log c (contaminante) con el de log f constante.
 * p = pf(SS1/SS0, dof, dof). Solo cuentan las muestras con f > 0.
 * @param {number[]} freq abundancia relativa del taxón en cada muestra
 * @param {number[]} conc concentración de ADN de cada muestra (> 0)
 */
export function frequencyScore(freq, conc) {
  const lf = [], lc = [];
  freq.forEach((f, i) => { if (f > 0) { lf.push(Math.log(f)); lc.push(Math.log(conc[i])); } });
  const n = lf.length;
  if (n < 2) return NaN;
  const r1 = lf.map((v, i) => v + lc[i]);
  const m1 = r1.reduce((s, v) => s + v, 0) / n;
  const m0 = lf.reduce((s, v) => s + v, 0) / n;
  const ss1 = r1.reduce((s, v) => s + (v - m1) ** 2, 0);
  const ss0 = lf.reduce((s, v) => s + (v - m0) ** 2, 0);
  const dof = n - 1;
  if (ss0 === 0) return ss1 === 0 ? NaN : 1;
  const F = ss1 / ss0;
  return incompleteBeta(dof / 2, dof / 2, F / (1 + F));
}

// ---- tabla completa -----------------------------------------------------------

/** Quita las muestras sin lecturas, como el paquete. Devuelve los índices que quedan. */
function usable(Y, nSamples) {
  const keep = [], dropped = [];
  for (let j = 0; j < nSamples; j++) {
    let tot = 0;
    for (let i = 0; i < Y.length; i++) tot += Y[i][j];
    (tot > 0 ? keep : dropped).push(j);
  }
  return { keep, dropped };
}

/**
 * @param {{ Y:number[][], samples:string[], isControl:boolean[], conc?:number[]|null,
 *   method?:'prevalence'|'frequency', threshold?:number }} o  Y = taxón × muestra (conteos)
 * @returns {{ ok:true, method, threshold, nControls:number, nSamples:number, dropped:string[], noConc:string[],
 *   score:number[], flagged:boolean[], prevCtl:number[], prevSmp:number[], meanCtl:number[], meanSmp:number[] }
 *   | { ok:false, err:string }}
 */
export function contaminants({ Y, samples, isControl, conc = null, method = 'prevalence', threshold = 0.1 }) {
  if (!(threshold >= 0 && threshold <= 1)) return { ok: false, err: 'decontam.err.threshold' };
  const { keep, dropped } = usable(Y, samples.length);
  const ctl = keep.filter((j) => isControl[j]);
  const smp = keep.filter((j) => !isControl[j]);
  const base = { method, threshold, dropped: dropped.map((j) => samples[j]), noConc: [], nControls: ctl.length, nSamples: smp.length };
  if (method === 'prevalence') {
    if (!ctl.length) return { ok: false, err: 'decontam.err.noControls' };
    if (!smp.length) return { ok: false, err: 'decontam.err.noSamples' };
  } else if (method === 'frequency') {
    if (!conc) return { ok: false, err: 'decontam.err.noConc' };
    if (smp.length < 3) return { ok: false, err: 'decontam.err.fewSamples' };
  } else return { ok: false, err: 'decontam.err.method' };

  const T = Y.length;
  const score = new Array(T).fill(NaN);
  const prevCtl = new Array(T).fill(0), prevSmp = new Array(T).fill(0), meanCtl = new Array(T).fill(0), meanSmp = new Array(T).fill(0);
  const memo = new Map();
  const colTot = keep.map(() => 0);
  keep.forEach((j, k) => { for (let i = 0; i < T; i++) colTot[k] += Y[i][j]; });
  const tot = new Map(keep.map((j, k) => [j, colTot[k]]));

  let useF = null;
  if (method === 'frequency') {
    useF = smp.filter((j) => Number.isFinite(conc[j]) && conc[j] > 0);
    base.noConc = smp.filter((j) => !useF.includes(j)).map((j) => samples[j]);
    if (useF.length < 3) return { ok: false, err: 'decontam.err.fewSamples' };
  }

  for (let i = 0; i < T; i++) {
    const row = Y[i];
    let a = 0, c = 0, sa = 0, sc = 0;
    for (const j of ctl) { if (row[j] > 0) a++; sa += row[j]; }
    for (const j of smp) { if (row[j] > 0) c++; sc += row[j]; }
    prevCtl[i] = a; prevSmp[i] = c;
    meanCtl[i] = ctl.length ? sa / ctl.length : 0;
    meanSmp[i] = smp.length ? sc / smp.length : 0;
    if (method === 'prevalence') {
      const key = a * (smp.length + 1) + c;
      if (!memo.has(key)) memo.set(key, prevalenceScore(a, ctl.length - a, c, smp.length - c));
      score[i] = memo.get(key);
    } else {
      score[i] = frequencyScore(useF.map((j) => row[j] / tot.get(j)), useF.map((j) => conc[j]));
    }
  }
  const flagged = score.map((s) => s < threshold); // NaN < x es false: NA nunca se marca
  return { ok: true, ...base, score, flagged, prevCtl, prevSmp, meanCtl, meanSmp };
}

/**
 * Cuántos taxones se marcarían si los controles fueran muestras cualesquiera:
 * `B` barajados con semilla de qué muestras llevan la etiqueta de control (el
 * mismo número de controles), solo con prevalencia.
 * @returns {{ B:number, mean:number, sd:number, min:number, max:number, anyPct:number, nTaxa:number } | null}
 */
export function shuffleBaseline({ Y, samples, isControl, threshold = 0.1, B = 200, seed = 42 }) {
  const { keep } = usable(Y, samples.length);
  const k = keep.filter((j) => isControl[j]).length;
  const n = keep.length;
  if (k < 1 || n - k < 1) return null;
  const present = Y.map((r) => keep.map((j) => r[j] > 0));
  const total = present.map((r) => r.reduce((s, v) => s + (v ? 1 : 0), 0));
  const rnd = mulberry32(seed);
  const idx = keep.map((_, q) => q);
  const memo = new Map();
  const counts = [];
  for (let b = 0; b < B; b++) {
    for (let q = n - 1; q > 0; q--) { const r = Math.floor(rnd() * (q + 1)); const tmp = idx[q]; idx[q] = idx[r]; idx[r] = tmp; }
    let hits = 0;
    for (let i = 0; i < Y.length; i++) {
      let a = 0;
      for (let q = 0; q < k; q++) if (present[i][idx[q]]) a++;
      const c = total[i] - a;
      const key = a * (n + 1) + c;
      let s = memo.get(key);
      if (s === undefined) { s = prevalenceScore(a, k - a, c, n - k - c); memo.set(key, s); }
      if (s < threshold) hits++;
    }
    counts.push(hits);
  }
  const mean = counts.reduce((s, v) => s + v, 0) / B;
  const sd = Math.sqrt(counts.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, B - 1));
  return { B, mean, sd, min: Math.min(...counts), max: Math.max(...counts), anyPct: (100 * counts.filter((v) => v > 0).length) / B, nTaxa: Y.length, counts };
}

/**
 * El mayor número de muestras en que puede estar un taxón presente en TODOS los
 * controles y aún quedar marcado con prevalencia; -1 si nunca se marca.
 */
export function detectionLimit(nControls, nSamples, threshold = 0.1) {
  let best = -1;
  for (let x = 0; x <= nSamples; x++) {
    if (prevalenceScore(nControls, 0, x, nSamples - x) < threshold) best = x;
  }
  return best;
}
