// tests/stats/betaDistances.mjs — Bray-Curtis, Jaccard, Aitchison y PCoA desde conteos
// (js/lib/betaDistances.js) contra vegan 2.7.1, cmdscale y ape::pcoa, y
// rarefacción contra la esperanza hipergeométrica.
//
//   node tests/stats/betaDistances.mjs

import { brayCurtis, jaccard, aitchison, pcoa, rarefy, distancesFromCounts, defaultDepth, depthOptions, sampleSeed } from '../../js/lib/betaDistances.js';

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
// orden de as.vector(dist) en R: columna a columna, por debajo de la diagonal
const lower = (D) => { const o = []; for (let j = 0; j < D.length; j++) for (let i = j + 1; i < D.length; i++) o.push(D[i][j]); return o; };
const maxDiff = (a, b) => (a.length === b.length ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : Infinity);
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const Y = [[120, 98, 10, 0, 200, 5, 33], [3, 0, 55, 61, 14, 70, 33], [0, 5, 0, 9, 1, 0, 4], [45, 60, 7, 0, 88, 2, 20], [0, 2, 80, 95, 0, 60, 41], [8, 0, 1, 0, 15, 0, 2], [1, 0, 0, 2, 0, 0, 0], [0, 0, 3, 0, 0, 6, 1], [30, 41, 0, 1, 72, 0, 15], [2, 0, 12, 20, 3, 9, 8]];
const samples = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'];
// R 4.5.1, vegan 2.7.1: vegdist(prop, "bray"); vegdist(conteos, "bray"); vegdist(conteos, "jaccard", binary = TRUE);
// dist() del CLR de conteos + 0,5 en taxones con prevalencia >= 0,3; cmdscale(k = 3) y ape::pcoa
const R = {
  bray: [0.165420170019046, 0.868933697881066, 0.965972717092538, 0.0720868792383457, 0.930023923444976, 0.530216682412458, 0.889100785945446, 0.960700268539558, 0.114602633464265, 0.944238630556975, 0.532898398367448, 0.127912867274569, 0.849600145401672, 0.154761904761905, 0.364194722474977, 0.948879324346273, 0.221584546472564, 0.446910150426887, 0.910690370965582, 0.508338600670978, 0.425284948038887],
  brayN: [0.166265060240964, 0.877984084880637, 0.964735516372796, 0.308970099667774, 0.933518005540166, 0.590163934426229, 0.898395721925134, 0.959390862944162, 0.332220367278798, 0.949720670391061, 0.59228650137741, 0.174157303370787, 0.875222816399287, 0.1625, 0.378461538461538, 0.934595524956971, 0.235294117647059, 0.495652173913044, 0.911926605504587, 0.68, 0.41747572815534],
  jac: [0.666666666666667, 0.444444444444444, 0.555555555555556, 0.25, 0.555555555555556, 0.4, 0.666666666666667, 0.625, 0.5, 0.625, 0.444444444444444, 0.7, 0.444444444444444, 0.142857142857143, 0.222222222222222, 0.555555555555556, 0.666666666666667, 0.5, 0.555555555555556, 0.222222222222222, 0.333333333333333],
  ait: [4.74561253960967, 8.2919902570113, 10.7534270149726, 1.33972907275782, 9.11495210099913, 5.5317290714735, 9.11175262536479, 10.6019085004567, 5.09194285909079, 9.67378593179821, 5.59625232301998, 5.47650407227414, 8.79215917023775, 1.64600366334778, 4.11353047956817, 10.8783539116181, 5.03824982853655, 5.67831509953694, 9.5635911261434, 5.84370791343249, 4.67132171829247],
  eig: [1.2527621061384, 0.0315194512685878, 0.0150885682180286, 0.00316575814289362, 0.00223947944648798],
  ax1: [0.467081750033184, 0.474320235055156, 0.401398115739255, 0.486448722962673, 0.451158929104554, 0.453543175240596, 0.05117090025037],
  ax2: [0.0488605040015002, 0.0798346013665244, 0.0180722207242819, 0.104608693715208, 0.035014091031475, 0.0998150124861637, 0.0173185331616874],
};

console.log('Distancias frente a R');
const colsN = samples.map((_, j) => Y.map((r) => r[j]));
const bray = distancesFromCounts({ Y, samples }, { metric: 'Bray-Curtis', norm: 'prop' });
check('Bray-Curtis sobre proporciones', maxDiff(lower(bray.matrix), R.bray) < 1e-12);
check('Bray-Curtis sobre conteos', maxDiff(lower(brayCurtis(colsN)), R.brayN) < 1e-12);
check('Jaccard de presencia y ausencia', maxDiff(lower(jaccard(colsN)), R.jac) < 1e-12);
const ait = distancesFromCounts({ Y, samples }, { metric: 'Aitchison', minPrev: 0.3 });
check('Aitchison con pseudoconteo 0,5 y prevalencia 0,3', maxDiff(lower(ait.matrix), R.ait) < 1e-12 && ait.taxaIn === 9, ait.taxaIn + ' taxones');
check('Aitchison no cambia si una muestra se secuencia el doble (sin ceros)', maxDiff(lower(aitchison([[4, 8, 2], [8, 16, 4], [1, 5, 9]], 0)), lower(aitchison([[8, 16, 4], [8, 16, 4], [1, 5, 9]], 0))) < 1e-12);

console.log('PCoA frente a cmdscale y ape::pcoa');
const p = pcoa(bray.matrix);
check('autovalores positivos', maxDiff(p.eigvals, R.eig) < 1e-10, p.eigvals.length + ' ejes');
check('coordenadas de los dos primeros ejes (sin signo)', maxDiff(p.coords.map((c) => Math.abs(c[0])), R.ax1) < 1e-9 && maxDiff(p.coords.map((c) => Math.abs(c[1])), R.ax2) < 1e-9);
const sumPos = R.eig.reduce((a, b) => a + b, 0);
check('porcentaje sobre la suma de positivos, como scikit-bio', Math.abs(p.proportionExplained[0] - (100 * R.eig[0]) / sumPos) < 1e-9, p.proportionExplained[0].toFixed(2) + ' %');
check('menos de 3 ejes: se completa con ceros', (() => { const q = pcoa([[0, 1, 1], [1, 0, 0], [1, 0, 0]]); return q.coords[0].length === 3 && q.proportionExplained[1] === 0; })());
check('una distancia que falta: sin PCoA, no se cuenta como 0', [NaN, null, undefined].every((x) => pcoa([[0, 1, x], [1, 0, 0.5], [x, 0.5, 0]]) === null));
check('distancias todas 0: sin PCoA', pcoa([[0, 0, 0], [0, 0, 0], [0, 0, 0]]) === null);

console.log('Rarefacción');
{
  const c = [500, 300, 150, 40, 9, 1], N = 1000, depth = 200, B = 4000, rnd = rng(3);
  const mean = c.map(() => 0); let seen = 0, exact = true;
  for (let b = 0; b < B; b++) { const r = rarefy(c, depth, rnd); if (r.reduce((a, v) => a + v, 0) !== depth || r.some((v, i) => v > c[i])) exact = false; r.forEach((v, i) => { mean[i] += v / B; }); if (r[5]) seen++; }
  check('cada muestra queda con el total exacto y nunca con más de lo que había', exact);
  const z = c.map((v, i) => { const pr = v / N, sd = Math.sqrt((depth * pr * (1 - pr) * (N - depth)) / (N - 1) / B); return Math.abs(mean[i] - depth * pr) / sd; });
  check('media de 4.000 repeticiones = esperanza hipergeométrica (|z| < 4)', z.every((v) => v < 4), z.map((v) => v.toFixed(1)).join(' '));
  check('un taxón con 1 lectura aparece en el 20 % de los sorteos', Math.abs(seen / B - 0.2) < 0.026, (100 * seen / B).toFixed(1) + ' %');
  check('a la profundidad total no cambia nada; por encima, nada', rarefy(c, N, rng(1)).join() === c.join() && rarefy(c, N + 1, rng(1)) === null);
}
{
  const a = distancesFromCounts({ Y, samples }, { metric: 'Bray-Curtis', norm: 'rarefy' });
  const b = distancesFromCounts({ Y, samples }, { metric: 'Bray-Curtis', norm: 'rarefy' });
  check('misma semilla, mismo resultado', JSON.stringify(a) === JSON.stringify(b));
  check('profundidad por defecto: la menor', a.depth === 152 && a.lowDepth.length === 0, String(a.depth));
  const cut = distancesFromCounts({ Y, samples, excluded: [false, false, false, false, true, false, false] }, { metric: 'Bray-Curtis', norm: 'rarefy', depth: 152 });
  check('quitar una muestra no cambia las distancias entre las demás', cut.sampleIds.length === 6 && cut.matrix[0][1] === a.matrix[0][1] && cut.matrix[4][5] === a.matrix[5][6]);
  const deep = distancesFromCounts({ Y, samples }, { metric: 'Jaccard', norm: 'rarefy', depth: 180 });
  check('las muestras que no llegan a la profundidad salen y se nombran', deep.lowDepth.join() === 'S3,S6,S7' && deep.sampleIds.length === 4, deep.lowDepth.join());
  check('semillas distintas por muestra', sampleSeed('S1') !== sampleSeed('S2'));
}

console.log('Profundidad');
check('los blancos no fijan la profundidad', defaultDepth([5000, 40, 6000, 0], [false, true, false, false]) === 5000);
const o = depthOptions([1000, 9000, 10000, 12000, 30], [false, false, false, false, true]);
check('tabla de profundidades: muestras que quedan y lecturas usadas', o[0].depth === 1000 && o[0].kept === 4 && o[0].usedPct === 12.5 && o[1].depth === 9000 && o[1].kept === 3 && Math.abs(o[1].usedPct - 84.375) < 1e-9, JSON.stringify(o));

console.log('Por qué se iguala la profundidad (misma comunidad, unas muestras con 20 veces más lecturas)');
{
  const u = rng(9); const T = 400; const w = Array.from({ length: T }, () => Math.exp(2.2 * Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()))); const W = w.reduce((a, b) => a + b, 0);
  const draw = (N) => { const c = new Array(T).fill(0); const cum = []; let s = 0; w.forEach((v) => { s += v / W; cum.push(s); }); for (let i = 0; i < N; i++) { const x = u(); let lo = 0, hi = T - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } c[lo]++; } return c; };
  const S = Array.from({ length: 12 }, (_, i) => draw(i < 6 ? 1000 : 20000)); const ids = S.map((_, i) => 'M' + i);
  const tab = { Y: Array.from({ length: T }, (_, t) => S.map((c) => c[t])), samples: ids };
  const gap = (norm) => { const D = distancesFromCounts(tab, { metric: 'Jaccard', norm }).matrix; let bt = 0, wi = 0, nb = 0, nw = 0; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) if ((i < 6) !== (j < 6)) { bt += D[i][j]; nb++; } else { wi += D[i][j]; nw++; } return bt / nb - wi / nw; };
  const raw = gap('prop'), rar = gap('rarefy');
  check('Jaccard sin igualar separa las muestras por profundidad', raw > 0.1, raw.toFixed(3));
  check('con rarefacción, no', Math.abs(rar) < 0.03, rar.toFixed(3));
}

console.log('Errores');
check('menos de 3 muestras', distancesFromCounts({ Y: [[1, 2], [3, 4]], samples: ['a', 'b'] }, { metric: 'Jaccard' }).err === 'betaErr.fewSamples');
check('las muestras sin lecturas salen y se nombran', distancesFromCounts({ Y: [[1, 2, 3, 0], [3, 4, 1, 0]], samples: ['a', 'b', 'c', 'vacía'] }, { metric: 'Bray-Curtis', norm: 'prop' }).empty.join() === 'vacía');
console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
