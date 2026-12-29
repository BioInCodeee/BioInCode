// upgma() vs stats::hclust(method = "average")
//
// Se comparan las alturas de las uniones y la matriz cofenética (a qué altura se
// juntan dos muestras), que identifica el árbol sin depender de qué rama se
// dibuja a la izquierda. Datos: Bray-Curtis entre las 42 muestras del ejemplo.

import { stats, exampleCounts, verify, done, tmp } from './_shared.mjs';

const { upgma, leafOrder } = await stats();
const { samples, bySample } = await exampleCounts();
const counts = samples.map((s) => bySample[s]);
const D = counts.map((a) => counts.map((b) => {
  let diff = 0, total = 0;
  a.forEach((v, i) => { diff += Math.abs(v - b[i]); total += v + b[i]; });
  return diff / total;
}));

const tree = upgma(D, samples);
const heights = [], coph = samples.map(() => new Array(samples.length).fill(0));
(function walk(node) {
  if (!node.left) return;
  heights.push(node.height);
  for (const x of leafOrder(node.left)) for (const y of leafOrder(node.right)) {
    const i = samples.indexOf(x), j = samples.indexOf(y);
    coph[i][j] = coph[j][i] = node.height;
  }
  walk(node.left); walk(node.right);
})(tree);
heights.sort((a, b) => a - b);
const sum = coph.flat().reduce((a, b) => a + b, 0);

// salida de R: 41 alturas ordenadas, suma cofenética y fila de la primera muestra
const GOLDEN = [
  0.037675440873613346, 0.04084378583877406, 0.04201028200049752, 0.047968574635241304, 0.05049646041982482, 0.051616889107050666,
  0.05470282855023892, 0.05503223495702006, 0.055159956039552205, 0.05798771926147914, 0.05983928681966459, 0.06312063522433752,
  0.0662485080947145, 0.06753364032747358, 0.07148012624295942, 0.07341738101139272, 0.07583635828509762, 0.0758948290718977,
  0.09041974535336103, 0.09068950749464669, 0.09423203594286107, 0.09489543717566372, 0.10783707957432036, 0.11787344850832523,
  0.12039075751737041, 0.12042555068904871, 0.130077992539844, 0.13184333594831193, 0.14749024639438246, 0.14751090905695646,
  0.17650310605362202, 0.17795827490989705, 0.1891493002688415, 0.19519665910879735, 0.20584316410382583, 0.24630356003463488,
  0.3128259472901385, 0.3287903130545879, 0.34794343841156045, 0.3690058458889444, 0.45270073238062813, 539.7838109380463,
  0, 0.07583635828509762, 0.19519665910879735, 0.45270073238062813, 0.45270073238062813, 0.45270073238062813,
  0.45270073238062813, 0.45270073238062813, 0.45270073238062813, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045,
  0.45270073238062813, 0.45270073238062813, 0.45270073238062813, 0.34794343841156045, 0.34794343841156045, 0.3287903130545879,
  0.34794343841156045, 0.34794343841156045, 0.3287903130545879, 0.34794343841156045, 0.34794343841156045, 0.3287903130545879,
  0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045,
  0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045,
  0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045, 0.34794343841156045,
];

const ok = verify({
  name: 'UPGMA vs hclust(average): alturas, suma cofenética y distancia a la primera muestra',
  js: [...heights, sum, ...coph[0]], golden: GOLDEN, tol: 1e-10, rPkg: 'stats',
  rScript: () => `d <- as.matrix(jsonlite::fromJSON("${tmp('upgma.json', JSON.stringify(D))}"))
h <- hclust(as.dist(d), method = "average")
co <- as.matrix(cophenetic(h))
cat(jsonlite::toJSON(c(sort(h$height), sum(co), unname(co[1, ])), digits = 17))`,
});
const leaves = leafOrder(tree);
const allLeaves = leaves.length === samples.length && new Set(leaves).size === samples.length;
console.log('  cada muestra sale una vez en el árbol  ' + (allLeaves ? 'OK' : 'FAIL'));

done('upgma', ok && allLeaves);
