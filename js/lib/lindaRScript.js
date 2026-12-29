// Script de R equivalente a «Calcular desde conteos» (js/modules/diffCompute.js).
// Función pura, como las de rScriptBuilders.js. Llama a MicrobiomeStat (CRAN),
// de los autores de LinDA: el paquete LinDA original solo está en GitHub.
//
// Los nombres de columnas del usuario no entran en la fórmula: las variables se
// llaman grupo, bloque, cov1, cov2… y un comentario dice cuál es cada una.

import { t } from './i18n.js';
import { rStr, rVec, rComment, rTable, rHeader, rPackages, rSection, assembleScript } from './rScript.js';

const ZERO_KEY = { impute: 'rs.lindaZeroImpute', pseudo: 'rs.lindaZeroPseudo', none: 'rs.lindaZeroNone' };

/**
 * @param {{ input:object, fit:object, groupCol:string, blockCol?:string, unitCol?:string, minPrev:number }} o
 *   `input` = buildLindaInput(), `fit` = lindaAnalysis(), `minPrev` en %
 */
export function lindaScript({ input, fit, groupCol, blockCol, unitCol, minPrev }) {
  const { Y, taxa, units, groups, levels, ref, blocks, covData } = input;
  const covs = covData.map((c, i) => ({ ...c, id: 'cov' + (i + 1) }));
  const adjust = [...covs.map((c) => c.id), ...(blocks ? ['bloque'] : [])];
  const formula = '~ ' + ['grupo', ...adjust].join(' + ');
  const mixed = '~ ' + ['grupo', ...covs.map((c) => c.id), '(1 | bloque)'].join(' + ');
  const several = levels.length > 2;

  const functions = [t('rs.fnLinda'), t('rs.fnLindaAdjust')];
  if (several) functions.push(t('rs.fnLindaWald'));
  const params = [
    [t('rs.pGrouping'), t('rs.pGroupingPlain', { group: groupCol })],
    [t('rs.pReference'), ref],
    [t('rs.pSamples'), String(units.length)],
    [t('rs.pMinPrev'), t('rs.pMinPrevValue', { prev: minPrev, n: taxa.length })],
    [t('rs.pZeros'), t(ZERO_KEY[fit.zeroMode])],
  ];
  if (covs.length) params.push([t('rs.pCovariates'), covs.map((c) => c.id + ' = ' + c.name).join(', ')]);
  if (blocks) params.push([t('rs.pBlock'), 'bloque = ' + blockCol]);
  if (unitCol) params.push([t('rs.pUnit'), unitCol]);

  const parts = [
    rHeader({ title: t('rs.lindaTitle', { group: groupCol }), what: t('rs.lindaWhat', { group: groupCol, ref }), functions, methodIds: ['linda'], params }),
    rPackages(['MicrobiomeStat']),
    rSection(t('rs.secData')),
    rTable('conteos', [
      { name: 'taxon', values: taxa, type: 'str' },
      ...units.map((u, j) => ({ name: u, values: Y.map((r) => r[j]), type: 'num' })),
    ], { file: 'conteos_linda.tsv', what: t(unitCol ? 'rs.dLindaCountsUnit' : 'rs.dLindaCounts', { unit: unitCol }) }),
    rTable('datos', [
      { name: 'muestra', values: units, type: 'str' },
      { name: 'grupo', values: groups, type: 'str' },
      ...covs.map((c) => ({ name: c.id, values: c.values, type: c.type === 'cat' ? 'str' : 'num' })),
      ...(blocks ? [{ name: 'bloque', values: blocks, type: 'str' }] : []),
    ], { file: 'diseno_linda.tsv', what: t('rs.dLindaDesign') }),
    '\ntabla <- as.matrix(conteos[, -1])\nrownames(tabla) <- make.unique(conteos$taxon)\nrownames(datos) <- datos$muestra\n' +
      rComment(t('rs.lindaRefFirst')) + '\n' +
      'datos$grupo <- factor(datos$grupo, levels = ' + rVec(levels, 'str') + ')' +
      [...covs.filter((c) => c.type === 'cat').map((c) => c.id), ...(blocks ? ['bloque'] : [])].map((id) => '\ndatos$' + id + ' <- factor(datos$' + id + ')').join(''),
    rSection(t('rs.secLindaModel')),
    rComment(t('rs.lindaAdaptive')) + '\n' +
      'modelo <- linda(tabla, datos, formula = ' + rStr(formula) + ', feature.dat.type = "count",\n' +
      '                prev.filter = 0, is.winsor = FALSE, adaptive = FALSE,\n' +
      '                zero.handling = ' + rStr(fit.zeroMode === 'impute' ? 'imputation' : 'pseudo-count') + ', pseudo.cnt = 0.5, verbose = FALSE)',
    rSection(t('rs.secLindaResults')),
    rComment(t('rs.lindaJointBh')) + '\n' +
      'niveles <- levels(datos$grupo)[-1]\n' +
      'resultado <- do.call(rbind, lapply(niveles, function(nivel) {\n' +
      '  s <- modelo$output[[paste0("grupo", nivel)]]\n' +
      '  data.frame(contraste = nivel, taxon = conteos$taxon, s[, c("log2FoldChange", "lfcSE", "stat", "pvalue")],\n' +
      '             row.names = NULL, stringsAsFactors = FALSE)\n' +
      '}))\n' +
      'resultado$padj <- p.adjust(resultado$pvalue, method = "BH")\n' +
      'print(head(resultado[order(resultado$padj), ], 20))\n' +
      '# write.csv(resultado, "linda_resultado.csv", row.names = FALSE)',
  ];
  let n = 4;
  if (several) {
    parts.push(rSection(t('rs.secLindaGlobal', { n: n++ })),
      rComment(t('rs.lindaGlobal')) + '\n' +
      'L <- matrix(0, nrow = length(niveles), ncol = nrow(modelo$wald$beta))\n' +
      'for (i in seq_along(niveles)) L[i, i + 1] <- 1\n' +
      'prueba <- linda.wald.test(modelo, L, model = "LM")\n' +
      'global <- data.frame(taxon = conteos$taxon, F = prueba$Fstat, pvalue = prueba$pvalue,\n' +
      '                     padj = p.adjust(prueba$pvalue, method = "BH"), stringsAsFactors = FALSE)\n' +
      'print(head(global[order(global$padj), ], 20))');
  }
  parts.push(rSection(t('rs.secLindaMixed', { n })),
    rComment(t(blocks ? 'rs.lindaMixedBlock' : 'rs.lindaMixedNoBlock')) + '\n' +
    '# mixto <- linda(tabla, datos, formula = ' + rStr(mixed) + ', feature.dat.type = "count",\n' +
    '#                prev.filter = 0, is.winsor = FALSE, adaptive = FALSE,\n' +
    '#                zero.handling = ' + rStr(fit.zeroMode === 'impute' ? 'imputation' : 'pseudo-count') + ', pseudo.cnt = 0.5)\n' +
    '# str(mixto$output, max.level = 1)');
  return assembleScript('bioincode_linda.R', parts);
}
