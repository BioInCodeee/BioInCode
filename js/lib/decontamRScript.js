// Script de R equivalente a «Controles y limpieza» (js/modules/controls.js).
// Función pura, como lindaRScript.js. Llama a decontam::isContaminant con la
// misma tabla y los mismos controles, y quita los taxones que el usuario dejó
// marcados en la lista (que pueden ser más o menos que los del umbral).
//
// Los nombres de muestras y taxones entran por rStr()/rTable(); ninguna columna
// del usuario forma parte del código.

import { t } from './i18n.js';
import { rStr, rVec, rComment, rTable, rHeader, rPackages, rSection, assembleScript } from './rScript.js';

/**
 * @param {{ taxa:string[], samples:string[], Y:number[][], isControl:boolean[], conc:number[]|null,
 *   method:'prevalence'|'frequency', threshold:number, remove:string[], removeControls:boolean, controlCol:string, concCol?:string }} o
 */
export function decontamScript({ taxa, samples, Y, isControl, conc, method, threshold, remove, removeControls, controlCol, concCol }) {
  const freq = method === 'frequency';
  const params = [
    [t('rs.pMethod'), t(freq ? 'rs.dcFrequency' : 'rs.dcPrevalence')],
    [t('rs.pThreshold'), String(threshold)],
    [t('rs.pSamples'), String(samples.length) + ' (' + t('rs.dcControlsN', { n: isControl.filter(Boolean).length }) + ')'],
    [t('rs.dcControlCol'), controlCol],
  ];
  if (freq && concCol) params.push([t('rs.dcConcCol'), concCol]);
  const parts = [
    rHeader({
      title: t('rs.dcTitle'), what: t('rs.dcWhat'), params,
      functions: [t('rs.dcFnIs'), t('rs.dcFnRemove')], methodIds: ['decontam'],
    }),
    rPackages(['decontam']),
    rSection(t('rs.secData')),
    rTable('conteos', [
      { name: 'taxon', values: taxa, type: 'str' },
      ...samples.map((s, j) => ({ name: s, values: Y.map((r) => r[j]), type: 'num' })),
    ], { file: 'conteos_decontam.tsv', what: t('rs.dcCounts') }),
    rTable('muestras', [
      { name: 'muestra', values: samples, type: 'str' },
      { name: 'control', values: isControl.map((v) => (v ? 'TRUE' : 'FALSE')), type: 'str' },
      ...(freq ? [{ name: 'concentracion', values: conc, type: 'num' }] : []),
    ], { file: 'muestras_decontam.tsv', what: t('rs.dcSamples') }),
    '\ntabla <- as.matrix(conteos[, -1])\nrownames(tabla) <- make.unique(conteos$taxon)\n' +
      'muestras$control <- muestras$control == "TRUE"\n' +
      'seqtab <- t(tabla[, muestras$muestra])   # ' + t('rs.dcRows'),
    rSection(t('rs.secDcModel')),
  ];
  if (freq) {
    parts.push(rComment(t('rs.dcFreqNote')) + '\n' +
      'usar <- !muestras$control & is.finite(muestras$concentracion)\n' +
      'res <- isContaminant(seqtab[usar, ], conc = muestras$concentracion[usar],\n' +
      '                     method = "frequency", threshold = ' + threshold + ', detailed = TRUE)');
  } else {
    parts.push(rComment(t('rs.dcPrevNote')) + '\n' +
      'res <- isContaminant(seqtab, neg = muestras$control, method = "prevalence",\n' +
      '                     threshold = ' + threshold + ', detailed = TRUE)');
  }
  parts.push('print(head(res[order(res$p), ], 20))\nprint(table(res$contaminant))',
    rSection(t('rs.secDcClean')),
    rComment(t('rs.dcRemoveNote')) + '\n' +
    'quitar <- ' + rVec(remove, 'str') + '\n' +
    'limpia <- tabla[!(rownames(tabla) %in% quitar), , drop = FALSE]\n' +
    (removeControls ? rComment(t('rs.dcDropCtl')) + '\nlimpia <- limpia[, !(colnames(limpia) %in% muestras$muestra[muestras$control]), drop = FALSE]\n' : '') +
    rComment(t('rs.dcZeroTaxa')) + '\n' +
    'limpia <- limpia[rowSums(limpia) > 0, , drop = FALSE]\n' +
    'cat(nrow(tabla), "->", nrow(limpia), "\\n")\n' +
    'salida <- data.frame(taxon = rownames(limpia), limpia, check.names = FALSE)\n' +
    '# write.table(salida, "tabla_limpia.tsv", sep = "\\t", quote = FALSE, row.names = FALSE)');
  return assembleScript('bioincode_controles.R', parts);
}
