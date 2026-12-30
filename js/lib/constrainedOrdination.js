// RDA (Redundancy Analysis) y CCA (Canonical Correspondence Analysis) —
// ordenación restringida por variables explicativas (las mismas columnas de
// metadatos que ya se usan para agrupar en otras vistas). Implementación
// propia INSPIRADA en vegan::rda()/vegan::cca(), no un puerto de su código:
//
//   - Los AUTOVALORES (cuánta varianza/inercia explica cada eje restringido)
//     están verificados byte a byte contra vegan::rda()/cca() sobre el
//     dataset varespec/varechem — ver tests/stats/rda.mjs y cca.mjs.
//   - Las coordenadas de sitios/especies son la proyección estándar de
//     álgebra lineal (autovectores de la matriz ajustada, escalados por
//     sqrt(autovalor) para las especies) — proporcionales a las de vegan
//     (mismo sentido, mismo orden relativo) pero NO reproducen su sistema
//     interno de "scaling" (1/2/3), que usa otra normalización.
//   - Las flechas de las variables explicativas son un "biplot de
//     correlación" (r de Pearson entre cada variable y los ejes de sitios),
//     una convención estándar en ecología numérica y más fácil de explicar
//     que el escalado interno de vegan, pero con longitudes distintas a las
//     que dibujaría vegan.
//
// Alcance v1 (deliberado): sin partial RDA, sin selección de variables
// automática (forward selection), sin anova.cca (test de permutaciones de
// significancia del modelo restringido).
//
// RDA: Legendre & Legendre, "Numerical Ecology" §11.1 — regresión
// multivariante de Y sobre X seguida de PCA de los valores ajustados.
// CCA: ter Braak (1986) — lo mismo pero sobre residuos estandarizados de
// chi-cuadrado y con las muestras ponderadas por su abundancia total
// (la transformación clásica que reduce CCA a una RDA ponderada).

import { transpose, matMul, centerColumns, solveLinearSystem, jacobiEigenSymmetric } from './linalg.js';

function sumSquares(M) {
  let s = 0;
  for (const row of M) for (const v of row) s += v * v;
  return s;
}

function pearsonCorr(a, b) {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma, db = b[i] - mb;
    sab += da * db; saa += da * da; sbb += db * db;
  }
  const denom = Math.sqrt(saa * sbb);
  return denom > 0 ? sab / denom : 0;
}

function checkDims(Y, X) {
  const n = Y.length;
  if (n < 3) throw new Error('libErr.threeSamples');
  if (X.length !== n) throw new Error('libErr.rowsMismatch');
  const q = X[0]?.length || 0;
  if (q < 1) throw new Error('libErr.noVariables');
  if (q >= n - 1) throw new Error('libErr.tooManyVariables');
}

/** Empaqueta autovalores/autovectores ya calculados en el resultado público
 *  compartido por rda() y cca(). `siteProj`/`speciesProj` son las
 *  proyecciones YA hechas (Yc·v para sitios, v·sqrt(eig) para especies);
 *  esta función solo recorta a nAxes, calcula % de varianza y el biplot. */
function buildResult(method, { eigRaw, siteProj, siteFittedProj, speciesProj, X, totalInertia, speciesNames, varNames, sampleIds }) {
  const nAxes = Math.min(eigRaw.length, X[0].length);
  const eig = eigRaw.slice(0, nAxes).map((v) => Math.max(v, 0));
  const constrainedInertia = eig.reduce((a, b) => a + b, 0);
  const proportionExplained = eig.map((v) => (totalInertia > 0 ? v / totalInertia : 0));

  const siteScores = siteProj.map((row) => row.slice(0, nAxes));
  // "lc scores" (combinación lineal de las variables explicativas, sin la
  // parte no explicada) — mismo autovector, proyectando los valores
  // AJUSTADOS en vez de los observados. Se expone sobre todo porque permite
  // un invariante de verificación exacto: sum(lc_k^2) == eig[k] (ver
  // tests/stats/rda.mjs y cca.mjs), y de paso es una vista alternativa
  // legítima del biplot (la que vegan llama "lc" frente a "wa").
  const siteScoresFitted = siteFittedProj.map((row) => row.slice(0, nAxes));
  const speciesScores = speciesProj.slice(0, nAxes); // [axis][species] — se transpone abajo
  const speciesScoresBySpecies = speciesNames.map((_, j) => speciesScores.map((axis) => axis[j]));

  const biplotScores = varNames.map((_, j) => {
    const col = X.map((row) => row[j]);
    return Array.from({ length: nAxes }, (_, k) => pearsonCorr(col, siteScores.map((s) => s[k])));
  });

  return {
    method,
    nAxes,
    eig,
    totalInertia,
    constrainedInertia,
    proportionConstrained: totalInertia > 0 ? constrainedInertia / totalInertia : 0,
    proportionExplained,
    sampleIds,
    siteScores,                    // [nSamples][nAxes]
    siteScoresFitted,               // [nSamples][nAxes] — "lc scores"
    speciesNames,
    speciesScores: speciesScoresBySpecies, // [nSpecies][nAxes]
    varNames,
    biplotScores,                  // [nVars][nAxes]
  };
}

/**
 * RDA — ordenación restringida lineal.
 * @param {number[][]} Y  n muestras × p taxones/variables respuesta (p.ej. abundancia relativa; NO hace falta transformar antes, pero es habitual aplicar Hellinger a datos de comunidad — eso lo decide quien llama)
 * @param {number[][]} X  n muestras × q variables explicativas (numéricas; las categóricas ya dummy-codificadas por quien llama)
 * @param {string[]} speciesNames  nombres de columnas de Y, longitud p
 * @param {string[]} varNames      nombres de columnas de X, longitud q
 * @param {string[]} sampleIds
 */
export function rda(Y, X, speciesNames, varNames, sampleIds) {
  checkDims(Y, X);
  const n = Y.length;
  const { centered: Yc } = centerColumns(Y);
  const { centered: Xc } = centerColumns(X);

  const totalInertia = sumSquares(Yc) / (n - 1);

  const XtX = matMul(transpose(Xc), Xc);
  const XtY = matMul(transpose(Xc), Yc);
  const B = solveLinearSystem(XtX, XtY);
  const Yhat = matMul(Xc, B);

  const S = matMul(transpose(Yhat), Yhat).map((row) => row.map((v) => v / (n - 1)));
  const { values, vectors } = jacobiEigenSymmetric(S);

  const siteProj = Yc.map((row) => vectors.map((v) => row.reduce((s, x, i) => s + x * v[i], 0)));
  const siteFittedProj = Yhat.map((row) => vectors.map((v) => row.reduce((s, x, i) => s + x * v[i], 0)));
  const speciesProj = vectors.map((v, k) => v.map((x) => x * Math.sqrt(Math.max(values[k], 0))));

  return buildResult('rda', { eigRaw: values, siteProj, siteFittedProj, speciesProj, X, totalInertia, speciesNames, varNames, sampleIds });
}

/**
 * CCA — ordenación restringida por correspondencias (chi-cuadrado),
 * apropiada para tablas de abundancia/conteos no negativas.
 * Mismos parámetros que rda().
 */
export function cca(Y, X, speciesNames, varNames, sampleIds) {
  checkDims(Y, X);
  const n = Y.length;
  let total = 0;
  for (const row of Y) for (const v of row) {
    if (v < 0) throw new Error('libErr.ccaNegative');
    total += v;
  }
  if (total <= 0) throw new Error('libErr.emptyTable');

  const rw = Y.map((row) => row.reduce((s, v) => s + v, 0) / total); // pesos de fila (muestra), suman 1
  const cw = speciesNames.map((_, j) => Y.reduce((s, row) => s + row[j], 0) / total); // pesos de columna (especie)

  const Q = Y.map((row, i) => row.map((v, j) => {
    const e = rw[i] * cw[j];
    return e > 0 ? (v / total - e) / Math.sqrt(e) : 0;
  }));
  const totalInertia = sumSquares(Q);

  const xbarW = X[0].map((_, j) => X.reduce((s, row, i) => s + row[j] * rw[i], 0));
  const Xc = X.map((row) => row.map((v, j) => v - xbarW[j]));
  const Z = Xc.map((row, i) => row.map((v) => v * Math.sqrt(rw[i])));

  const ZtZ = matMul(transpose(Z), Z);
  const ZtQ = matMul(transpose(Z), Q);
  const B = solveLinearSystem(ZtZ, ZtQ);
  const Qhat = matMul(Z, B);

  const S = matMul(transpose(Qhat), Qhat);
  const { values, vectors } = jacobiEigenSymmetric(S);

  // sitios: se proyecta Q (no Z) para que la escala de las coordenadas de
  // sitio no dependa del peso de fila, igual que el "wa" de vegan/CCA clásico
  const siteProj = Q.map((row) => vectors.map((v) => row.reduce((s, x, i) => s + x * v[i], 0)));
  const siteFittedProj = Qhat.map((row) => vectors.map((v) => row.reduce((s, x, i) => s + x * v[i], 0)));
  const speciesProj = vectors.map((v, k) => v.map((x) => x * Math.sqrt(Math.max(values[k], 0))));

  return buildResult('cca', { eigRaw: values, siteProj, siteFittedProj, speciesProj, X, totalInertia, speciesNames, varNames, sampleIds });
}

/**
 * Mayor autovalor (con signo) de una matriz simétrica y su autovector, por
 * Lanczos con reortogonalización completa: descomponer entera una matriz de
 * 500×500 con Jacobi dejaba la página parada varios segundos.
 */
function leadingEigen(A) {
  const n = A.length;
  const dot = (a, b) => { let s = 0; for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; };
  const unit = (v) => { const nr = Math.sqrt(dot(v, v)); return { nr, v: v.map((x) => x / nr) }; };
  let z = 1234567;
  const V = [unit(Array.from({ length: n }, () => (z = (z * 48271) % 2147483647) / 2147483647 - 0.5)).v];
  const alpha = [], beta = [];
  for (;;) {
    const m = V.length;
    const w = A.map((row) => dot(row, V[m - 1]));
    alpha.push(dot(w, V[m - 1]));
    for (let pass = 0; pass < 2; pass++) {
      for (const q of V) { const d = dot(w, q); for (let i = 0; i < n; i++) w[i] -= d * q[i]; }
    }
    const next = unit(w);
    const done = m === n || !(next.nr > 1e-12);
    if (done || m % 10 === 0) {
      const T = alpha.map((a, i) => alpha.map((_, j) => (i === j ? a : Math.abs(i - j) === 1 ? beta[Math.min(i, j)] : 0)));
      const e = jacobiEigenSymmetric(T);
      const y = e.vectors[0];
      // cota del error: beta_m · |última componente|
      if (done || next.nr * Math.abs(y[m - 1]) < 1e-9 * Math.abs(e.values[0])) {
        return { value: e.values[0], vector: V[0].map((_, i) => V.reduce((s, q, k) => s + y[k] * q[i], 0)) };
      }
    }
    beta.push(next.nr);
    V.push(next.v);
  }
}

/**
 * dbRDA (McArdle & Anderson 2001) como vegan::dbrda: coordenadas principales
 * de la parte de la matriz de Gower que explican las variables. Los
 * autovalores negativos de distancias no euclídeas se dejan como están y solo
 * se dibujan los ejes restringidos positivos. Con un solo eje, el segundo es
 * el primero no restringido (axisKinds: 'MDS').
 * @param {number[][]} D distancias n×n
 */
export function dbrda(D, X, varNames, sampleIds) {
  const n = D.length;
  checkDims(D, X);
  if (D.some((r, i) => r.some((v, j) => i !== j && (v == null || !Number.isFinite(Number(v)))))) throw new Error('libErr.incompleteMatrix');
  const A = D.map((r, i) => r.map((v, j) => (i === j ? 0 : -0.5 * v * v)));
  const rm = A.map((r) => r.reduce((a, b) => a + b, 0) / n);
  const gm = rm.reduce((a, b) => a + b, 0) / n;
  const G = A.map((r, i) => r.map((v, j) => v - rm[i] - rm[j] + gm));
  const totalInertia = G.reduce((s, r, i) => s + r[i], 0);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

  // base ortonormal de las columnas centradas de X
  const Q = [];
  for (const col of transpose(centerColumns(X).centered)) {
    const v = col.slice();
    const norm0 = Math.sqrt(dot(v, v));
    for (let pass = 0; pass < 2; pass++) {
      for (const q of Q) { const d = dot(v, q); for (let i = 0; i < n; i++) v[i] -= d * q[i]; }
    }
    const nr = Math.sqrt(dot(v, v));
    if (nr > 1e-7 * norm0 && nr > 1e-12) Q.push(v.map((x) => x / nr));
  }
  if (!Q.length) throw new Error('libErr.noVariables');

  // Q'GQ (r×r): mismos autovalores que HGH sin descomponer una matriz n×n
  const GQ = Q.map((q) => G.map((row) => dot(row, q)));
  const { values, vectors } = jacobiEigenSymmetric(Q.map((q) => GQ.map((gq) => dot(q, gq))));
  const tiny = 1e-10 * Math.abs(totalInertia);
  const eig = values.filter((v) => v > tiny);
  if (!eig.length) throw new Error('libErr.noConstrainedAxis');
  const axes = eig.map((l, k) => Array.from({ length: n }, (_, i) => vectors[k].reduce((s, w, c) => s + w * GQ[c][i], 0) / Math.sqrt(l)));
  // como vegan (CCA$tot.chi), la parte restringida incluye los autovalores negativos
  const constrainedInertia = values.reduce((a, b) => a + b, 0);
  const axisKinds = eig.map(() => 'dbRDA');
  const shown = eig.slice();

  if (eig.length === 1) {
    // (I-H) G (I-H)
    const res = G.map((r) => r.slice());
    for (const q of Q) {
      const d = res.map((row) => dot(row, q));
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) res[i][j] -= d[i] * q[j];
    }
    for (const q of Q) {
      const d = Array.from({ length: n }, (_, j) => res.reduce((s, row, i) => s + q[i] * row[j], 0));
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) res[i][j] -= q[i] * d[j];
    }
    const e = leadingEigen(res);
    if (e.value > tiny) {
      shown.push(e.value);
      axisKinds.push('MDS');
      axes.push(e.vector.map((v) => v * Math.sqrt(e.value)));
    }
  }

  const siteScores = Array.from({ length: n }, (_, i) => axes.map((a) => a[i]));
  return {
    method: 'dbrda',
    nAxes: axes.length,
    axisKinds,
    eig: shown,
    totalInertia,
    constrainedInertia,
    proportionConstrained: constrainedInertia / totalInertia,
    proportionExplained: shown.map((v) => v / totalInertia),
    sampleIds,
    siteScores,
    biplotScores: varNames.map((_, j) => axes.map((a) => pearsonCorr(X.map((row) => row[j]), a))),
    varNames,
    speciesNames: [],
    speciesScores: [],
  };
}
