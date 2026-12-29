// Script de R equivalente a las distancias calculadas desde los conteos
// (js/lib/betaDistances.js) y su PCoA. Función pura, como decontamRScript.js:
// los nombres de muestras y taxones entran por rTable(), nunca como código.

import { t } from './i18n.js';
import { rComment, rTable, rHeader, rPackages, rSection, assembleScript } from './rScript.js';

/**
 * @param {{ taxa:string[], samples:string[], Y:number[][], metric:string, norm:'rarefy'|'prop',
 *   depth:number|null, seed:number, minPrev:number, pseudo:number }} o  solo las muestras que entraron en el cálculo
 */
export function betaDistanceScript({ taxa, samples, Y, metric, norm, depth, seed, minPrev, pseudo }) {
  const ait = metric === 'Aitchison';
  const rare = !ait && norm === 'rarefy';
  const params = [[t('rs.pSamples'), String(samples.length)]];
  if (rare) params.push([t('rs.bdDepth'), String(depth)], [t('rs.pSeed'), String(seed)]);
  if (ait) params.push([t('rs.bdPseudo'), String(pseudo)], [t('rs.bdPrev'), String(minPrev)]);
  const call = metric === 'Jaccard' ? 'vegdist(X, method = "jaccard", binary = TRUE)' : 'vegdist(X, method = "bray")';
  const calc = ait
    ? rComment(t('rs.bdAitNote')) + '\n' +
      'frecuentes <- colMeans(X > 0) >= ' + minPrev + ' & colSums(X) > 0\n' +
      'L <- log(X[, frecuentes, drop = FALSE] + ' + pseudo + ')\n' +
      'D <- dist(L - rowMeans(L))'
    : (rare ? rComment(t('rs.bdRareNote')) + '\nset.seed(' + seed + ')\nX <- rrarefy(X, ' + depth + ')\n'
      : metric === 'Jaccard' ? '' : 'X <- X / rowSums(X)\n') + 'D <- ' + call;
  return assembleScript('bioincode_beta_' + metric.toLowerCase().replace(/[^a-z]/g, '_') + '.R', [
    rHeader({
      title: t('rs.bdTitle', { metric }), what: t('rs.bdWhat', { metric }), params,
      functions: [ait ? 'stats::dist' : 'vegan::vegdist', ...(rare ? ['vegan::rrarefy'] : []), 'stats::cmdscale'],
      methodIds: rare ? ['rarefy'] : [], notes: rare ? [t('rs.bdRareNote')] : [],
    }),
    rPackages(['vegan']),
    rSection(t('rs.secData')),
    rTable('conteos', [
      { name: 'taxon', values: taxa, type: 'str' },
      ...samples.map((s, j) => ({ name: s, values: Y.map((r) => r[j]), type: 'num' })),
    ], { file: 'conteos_beta.tsv', what: t('rs.dcCounts') }),
    '\nX <- t(as.matrix(conteos[, -1]))   # ' + t('rs.bdRows'),
    rSection(t('rs.secBdDist')),
    calc + '\nprint(summary(as.vector(D)))',
    rSection('3. PCoA'),
    rComment(t('rs.bdPcoaNote')) + '\n' +
      'pcoa <- cmdscale(D, k = 2, eig = TRUE)\n' +
      'porcentaje <- 100 * pcoa$eig[1:2] / sum(pcoa$eig[pcoa$eig > 0])\n' +
      'print(round(porcentaje, 1))\n' +
      'plot(pcoa$points, pch = 19, xlab = sprintf("PCo1 (%.1f %%)", porcentaje[1]), ylab = sprintf("PCo2 (%.1f %%)", porcentaje[2]))\n' +
      'text(pcoa$points, labels = rownames(X), pos = 3, cex = 0.7)',
  ]);
}
