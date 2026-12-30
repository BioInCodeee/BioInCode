// Generadores de los scripts de R de "Descargar script R" (ver rScript.js),
// uno por análisis de Nivel A/B: diversidad alfa (índice + test automático),
// PERMANOVA, RDA/CCA, correlograma y árbol NJ. Funciones PURAS: reciben los
// datos y parámetros que el módulo ya tiene calculados (nada de leer el
// estado aquí) y devuelven { filename, text, dataFiles }.
//
// Cada script deja sus resultados en objetos con nombre fijo (`kw`,
// `comparaciones`, `resultado`, `sitios`…): así se leen en la consola y los
// tests (tests/rscript-export.mjs) los comparan con lo que muestra la app.

import { t } from './i18n.js';
import { SPEARMAN_EXACT_N } from './stats.js';
import {
  rStr, rNum, rVec, rComment, rTail, rTable, rHeader, rPackages, rSection, assembleScript,
} from './rScript.js';

const safeName = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'datos';

// --------------------------------------------------------------------------
//  DIVERSIDAD ALFA — índice por muestra + prueba global + test por pares
// --------------------------------------------------------------------------

const ALPHA_INDEX = {
  shannon: { label: () => t('rs.idxShannon'), fn: () => 'vegan::diversity(index = "shannon")', code: 'indice <- diversity(muestras_en_filas, index = "shannon")', method: 'shannon' },
  simpson: { label: () => 'Simpson (1 − D, Gini-Simpson)', fn: () => 'vegan::diversity(index = "simpson")', code: 'indice <- diversity(muestras_en_filas, index = "simpson")', method: 'simpson' },
  observed: { label: () => t('rs.idxObserved'), fn: () => 'vegan::specnumber', code: 'indice <- specnumber(muestras_en_filas)' },
  pielou: { label: () => t('rs.idxPielou'), fn: () => 'vegan::diversity + vegan::specnumber', code: 'indice <- diversity(muestras_en_filas, index = "shannon") / log(specnumber(muestras_en_filas))', method: 'shannon' },
  chao1: { label: () => t('rs.idxChao1'), fn: () => t('rs.fnChao1'), note: () => t('rs.chao1Round'), code: 'indice <- estimateR(round(muestras_en_filas))["S.chao1", ]' },
};

// nombre corto que usa el script de R para cada test (legible, sin los ids internos de la app)
const TEST_R = {
  student: () => t('rs.testStudent'), welch: () => t('rs.testWelch'), mannwhitney: () => 'Mann-Whitney',
  'anova-tukey': () => 'ANOVA + Tukey', 'welch-anova-gh': () => t('rs.testWelchGh'), 'kruskal-dunn': () => 'Kruskal-Wallis + Dunn',
};

// prueba global (con 3+ grupos) del cuadro de estadística de la app
const GLOBAL_R = {
  'kruskal-dunn': () => 'global <- kruskal.test(valor ~ grupo, data = datos)',
  'anova-tukey': () => rComment(t('rs.oneWayNote')) + '\nglobal <- oneway.test(valor ~ grupo, data = datos, var.equal = TRUE)',
  'welch-anova-gh': () => 'global <- oneway.test(valor ~ grupo, data = datos, var.equal = FALSE)',
};

const TEST_NAME = {
  student: () => t('rs.nameStudent'),
  welch: () => t('rs.nameWelch'),
  mannwhitney: () => t('rs.nameMannWhitney'),
  'anova-tukey': () => t('rs.nameAnovaTukey'),
  'welch-anova-gh': () => t('rs.nameWelchGh'),
  'kruskal-dunn': () => t('rs.nameKruskalDunn'),
};

/** El test que de verdad se aplica según el nº de grupos (mismo criterio
 *  que groupBoxplot.js: con 2 grupos cualquier cosa que no sea Student/
 *  Welch acaba en Mann-Whitney; con 3+, en Dunn). */
function effectiveTest(choice, k) {
  if (k === 2) return (choice === 'student' || choice === 'welch') ? choice : 'mannwhitney';
  return (choice === 'anova-tukey' || choice === 'welch-anova-gh') ? choice : 'kruskal-dunn';
}

/**
 * @param {object} o
 * @param {string} o.metricName   nombre de la métrica en la app
 * @param {string|null} o.kind    'shannon'|'simpson'|'observed'|'pielou'|'chao1' si se calcula de la tabla de conteos
 * @param {boolean} o.computed    true = calculada en la app a partir de la tabla de conteos
 * @param {string} o.groupCol
 * @param {string[]} o.groupOrder orden de los grupos en la app
 * @param {{sampleId:string, group:string, value:number, unit?:string}[]} o.rows  muestras usadas
 * @param {string} [o.unitCol]    si se indica, el test usa la media de cada unidad (o.rows[].unit)
 * @param {{taxa:string[], sampleIds:string[], vectors:Object.<string,number[]>}|null} o.counts
 * @param {string} o.testChoice   test aplicado (automático o forzado)
 * @param {boolean} o.overridden  true si se eligió a mano en la app
 * @param {string} o.adjust       método de ajuste de p (nombres de p.adjust)
 * @param {number} o.threshold    nivel de significancia
 */
/**
 * Ids de methodEquivalence.js que cubre el análisis alfa con estas opciones
 * (el mismo criterio que la nota de validación del script). Lo usa también el
 * informe completo, vía alphaDiversity.js.
 * @param {{kind:string|null, computed:boolean, k:number, testChoice:string, adjust:string}} o
 */
export function alphaMethodIds(o) {
  const idx = o.computed && o.kind ? ALPHA_INDEX[o.kind] : null;
  const ids = [];
  if (idx && idx.method) ids.push(idx.method);
  if (effectiveTest(o.testChoice, o.k) === 'kruskal-dunn' && o.adjust === 'BH') ids.push('bh');
  return ids;
}

export function alphaScript(o) {
  const k = o.groupOrder.length;
  const test = effectiveTest(o.testChoice, k);
  const idx = o.computed && o.kind ? ALPHA_INDEX[o.kind] : null;
  const pkgs = idx ? ['vegan'] : [];
  const methodIds = alphaMethodIds({ kind: o.kind, computed: o.computed, k, testChoice: o.testChoice, adjust: o.adjust });

  const functions = [];
  if (idx) functions.push(t('rs.fnIndex', { fn: idx.fn() }));
  functions.push(t('rs.fnAssumptions'));
  if (test === 'kruskal-dunn') functions.push(t('rs.fnKruskal'));
  if (test === 'anova-tukey') functions.push(t('rs.fnOneWay'));
  if (test === 'student' || test === 'welch') functions.push('stats::t.test');
  if (test === 'mannwhitney') functions.push('stats::wilcox.test');
  if (test === 'anova-tukey') functions.push('stats::aov + stats::TukeyHSD');
  if (test === 'welch-anova-gh') functions.push(t('rs.fnGamesHowell'));
  if (test === 'kruskal-dunn') functions.push(t('rs.fnDunn'));

  const metric = o.metricName, group = o.groupCol;
  const testName = TEST_NAME[test]();
  const params = [
    [t('rs.pMetric'), idx ? t('rs.pMetricComputed', { metric, index: idx.label() }) : t('rs.pMetricFile', { metric })],
    [t('rs.pGrouping'), t('rs.pGroupingAlpha', { group, k, n: o.rows.length })],
    [t('rs.pPairTest'), o.overridden ? t('rs.pTestManual', { test: testName }) : t('rs.pTestAuto', { test: testName })],
  ];
  if (test === 'kruskal-dunn') params.push([t('rs.pAdjust'), o.adjust]);
  params.push([t('rs.pAlpha'), String(o.threshold)]);
  if (o.unitCol) params.push([t('rs.pTestUnit'), t('rs.pTestUnitValue', { col: o.unitCol, n: new Set(o.rows.map((r) => JSON.stringify([r.group, r.unit]))).size })]);
  const unitColumn = o.unitCol ? [{ name: 'unidad', values: o.rows.map((r) => r.unit), type: 'str' }] : [];

  const how = t('rs.alphaHow');
  const header = rHeader({
    title: t('rs.alphaTitle', { metric, group }),
    what: idx ? t('rs.alphaWhatComputed', { index: idx.label(), group, how }) : t('rs.alphaWhatFile', { metric, group, how }),
    functions, methodIds, params,
  });

  const parts = [header, rPackages(pkgs), rSection(t('rs.secData'))];
  if (idx) {
    const c = o.counts;
    parts.push(rTable('conteos', [
      { name: 'taxon', values: c.taxa, type: 'str' },
      ...c.sampleIds.map((s) => ({ name: s, values: c.vectors[s], type: 'num' })),
    ], { file: 'conteos_' + safeName(o.metricName) + '.tsv', what: t('rs.dCounts') }));
    parts.push('tabla <- as.matrix(conteos[, -1])\nrownames(tabla) <- conteos$taxon\n' +
      rComment(t('rs.transpose')) + '\nmuestras_en_filas <- t(tabla)\n\n' +
      rComment(t('rs.indexPerSample')) + '\n' + (idx.note ? rComment(idx.note()) + '\n' : '') + idx.code);
    parts.push(rTable('grupos', [
      { name: 'muestra', values: o.rows.map((r) => r.sampleId), type: 'str' },
      { name: 'grupo', values: o.rows.map((r) => r.group), type: 'str' },
      ...unitColumn,
    ], { file: 'grupos_' + safeName(o.groupCol) + '.tsv', what: t('rs.dGroups', { group }) }));
    parts.push('datos <- data.frame(muestra = grupos$muestra, grupo = grupos$grupo,\n' +
      '                    valor = unname(indice[grupos$muestra]), stringsAsFactors = FALSE)\n' +
      (o.unitCol ? 'datos$unidad <- grupos$unidad\n' : '') +
      rComment(t('rs.dropUndefined')) + '\n' +
      'datos <- datos[is.finite(datos$valor), ]');
  } else {
    parts.push(rComment(t('rs.valuesFromFile', { metric })));
    parts.push(rTable('datos', [
      { name: 'muestra', values: o.rows.map((r) => r.sampleId), type: 'str' },
      { name: 'grupo', values: o.rows.map((r) => r.group), type: 'str' },
      { name: 'valor', values: o.rows.map((r) => r.value), type: 'num' },
      ...unitColumn,
    ], { file: 'alfa_' + safeName(o.metricName) + '.tsv', what: t('rs.dValues', { metric }) }));
  }
  if (o.unitCol) {
    parts.push('\n' + rComment(t('rs.unitMeans', { col: o.unitCol })) + '\n' +
      'datos <- aggregate(valor ~ unidad + grupo, data = datos, FUN = function(x) signif(mean(x), 12))\n' +
      'names(datos)[1] <- "muestra"');
  }
  parts.push('\n' + rComment(t('rs.groupOrder')) + '\n' +
    'datos$grupo <- factor(datos$grupo, levels = ' + rVec(o.groupOrder, 'str') + ')\n' +
    'nivel_significancia <- ' + rNum(o.threshold) + '\n' +
    'print(table(datos$grupo))');

  parts.push(rSection(t('rs.secAutoTest')));
  parts.push(rComment(t('rs.decisionTree')));
  parts.push([
    'por_grupo <- split(datos$valor, datos$grupo)',
    'shapiro_p <- sapply(por_grupo, function(x) {',
    '  if (length(x) >= 3 && length(x) <= 5000 && length(unique(x)) > 1) shapiro.test(x)$p.value else NA',
    '})',
    'todos_normales <- all(!is.na(shapiro_p) & shapiro_p > 0.05)',
    'levene_p <- NA',
    'if (all(lengths(por_grupo) >= 2)) {',
    rComment(t('rs.leveneNote'), '  # '),
    '  desviaciones <- abs(datos$valor - ave(datos$valor, datos$grupo, FUN = median))',
    '  levene_p <- anova(lm(desviaciones ~ datos$grupo))[["Pr(>F)"]][1]',
    '}',
    'varianzas_homogeneas <- is.na(levene_p) || levene_p > 0.05',
    'k <- nlevels(datos$grupo)',
    'test_recomendado <- if (k == 2) {',
    '  if (!todos_normales) ' + rStr(TEST_R.mannwhitney()) + ' else if (!varianzas_homogeneas) ' + rStr(TEST_R.welch()) + ' else ' + rStr(TEST_R.student()),
    '} else {',
    '  if (!todos_normales) ' + rStr(TEST_R['kruskal-dunn']()) + ' else if (!varianzas_homogeneas) ' + rStr(TEST_R['welch-anova-gh']()) + ' else ' + rStr(TEST_R['anova-tukey']()),
    '}',
    'print(round(shapiro_p, 4))',
    'cat("Levene (Brown-Forsythe) p =", signif(levene_p, 4), "\\n")',
    'cat(' + rStr(t('rs.outRecommended')) + ', test_recomendado, "\\n")',
    'test_usado <- ' + rStr(TEST_R[test]()) + rTail(o.overridden ? t('rs.testUsedManual') : t('rs.testUsedAuto')),
    o.overridden ? '' : 'if (test_recomendado != test_usado) warning(' + rStr(t('rs.warnTestDiffers')) + ')',
  ].filter(Boolean).join('\n'));

  parts.push(rSection(t('rs.secGlobal')));
  if (k === 2) {
    const call = test === 'student' ? 't.test(x, y, var.equal = TRUE)' : test === 'welch' ? 't.test(x, y)' : 'wilcox.test(x, y)';
    parts.push([
      rComment(t('rs.twoGroupsSame')),
      'x <- por_grupo[[1]]',
      'y <- por_grupo[[2]]',
      test === 'mannwhitney' ? rComment(t('rs.wilcoxExact')) : '',
      'global <- ' + call,
      'print(global)',
    ].filter(Boolean).join('\n'));
  } else {
    parts.push(GLOBAL_R[test]() + '\nprint(global)');
  }

  parts.push(rSection(t('rs.secPairs', { test: testName })));
  if (k === 2) {
    parts.push([
      'prueba <- global',
      rComment(t('rs.twoGroupsNoAdjust')),
      'comparaciones <- data.frame(grupo1 = levels(datos$grupo)[1], grupo2 = levels(datos$grupo)[2],',
      '                            p_ajustado = prueba$p.value)',
    ].filter(Boolean).join('\n'));
  } else {
    parts.push('pares <- combn(levels(datos$grupo), 2)\ncomparaciones <- data.frame(grupo1 = pares[1, ], grupo2 = pares[2, ])');
    if (test === 'anova-tukey') {
      parts.push([
        'modelo <- aov(valor ~ grupo, data = datos)',
        'print(summary(modelo))',
        'tukey <- TukeyHSD(modelo)$grupo',
        rComment(t('rs.tukeyOrder')),
        'comparaciones$diferencia <- -tukey[, "diff"]',
        'comparaciones$p_ajustado <- tukey[, "p adj"]',
      ].join('\n'));
    } else if (test === 'welch-anova-gh') {
      parts.push([
        rComment(t('rs.gamesHowellNote')),
        'medias <- tapply(datos$valor, datos$grupo, mean)',
        'varianzas <- tapply(datos$valor, datos$grupo, var)',
        'n <- tapply(datos$valor, datos$grupo, length)',
        'a <- pares[1, ]; b <- pares[2, ]',
        'ee2 <- varianzas[a] / n[a] + varianzas[b] / n[b]',
        'q <- abs(medias[a] - medias[b]) / sqrt(ee2 / 2)',
        'gl <- ee2^2 / ((varianzas[a] / n[a])^2 / (n[a] - 1) + (varianzas[b] / n[b])^2 / (n[b] - 1))',
        'comparaciones$diferencia <- as.numeric(medias[a] - medias[b])',
        'comparaciones$p_ajustado <- as.numeric(ptukey(q, nmeans = k, df = gl, lower.tail = FALSE))',
      ].join('\n'));
    } else {
      parts.push([
        rComment(t('rs.dunnNote')),
        'rangos <- rank(datos$valor)' + rTail(t('rs.midranks')),
        'N <- length(rangos)',
        'rango_medio <- tapply(rangos, datos$grupo, mean)',
        'n <- tapply(rangos, datos$grupo, length)',
        'empates <- rle(sort(datos$valor))$lengths',
        'varianza <- N * (N + 1) / 12 - sum(empates^3 - empates) / (12 * (N - 1))',
        'a <- pares[1, ]; b <- pares[2, ]',
        'comparaciones$z <- as.numeric((rango_medio[a] - rango_medio[b]) / sqrt(varianza * (1 / n[a] + 1 / n[b])))',
        'comparaciones$p <- 2 * pnorm(-abs(comparaciones$z))',
        'comparaciones$p_ajustado <- p.adjust(comparaciones$p, method = ' + rStr(o.adjust) + ')',
      ].join('\n'));
    }
  }
  parts.push('comparaciones$significativa <- comparaciones$p_ajustado <= nivel_significancia\n' +
    'print(comparaciones, digits = 4)\n' +
    'cat(' + rStr('\n' + t('rs.outSignificant')) + ', nivel_significancia, "):", sum(comparaciones$significativa), "\\n")\n' +
    'print(comparaciones[comparaciones$significativa, c("grupo1", "grupo2", "p_ajustado")], digits = 4)');
  parts.push(rSection(t('rs.secQuickPlot')));
  parts.push('boxplot(valor ~ grupo, data = datos, las = 2, xlab = "", ylab = ' + rStr(o.metricName) + ',\n' +
    '        main = ' + rStr(t('rs.quickPlotTitle', { metric, group })) + ')\nstripchart(valor ~ grupo, data = datos, vertical = TRUE, add = TRUE, pch = 16, method = "jitter")');
  return assembleScript('bioincode_alfa_' + safeName(o.metricName) + '.R', parts);
}

// --------------------------------------------------------------------------
//  PERMANOVA (vegan::adonis2)
// --------------------------------------------------------------------------

// PERMANOVA con covariables y bloque: columnas del diseño y fórmula (nombres fijos en R:
// grupo, cov1, cov2…, bloque; el nombre real de cada una va en los comentarios)
function modelParams(o) {
  const out = [];
  (o.covariates || []).forEach((c, i) => out.push([t('rs.pCovariate', { k: i + 1 }), t(c.type === 'num' ? 'rs.pCovNum' : 'rs.pCovCat', { name: c.name })]));
  if (o.block) out.push([t('rs.pBlock'), t('rs.pBlockValue', { col: o.blockCol, scheme: t('rs.scheme_' + o.scheme) })]);
  return out;
}

function modelFactors(o) {
  const lines = [];
  (o.covariates || []).forEach((c, i) => { if (c.type !== 'num') lines.push('metadatos$cov' + (i + 1) + ' <- factor(metadatos$cov' + (i + 1) + ')'); });
  if (o.block) lines.push('metadatos$bloque <- factor(metadatos$bloque)');
  return lines.join('\n');
}

function permanovaModelBlock(o) {
  const N = o.permutations;
  const covs = (o.covariates || []).map((_, i) => 'cov' + (i + 1));
  const terms = ['grupo', ...covs];
  const lhs = (list) => 'as.dist(D) ~ ' + list.join(' + ');
  const out = [];
  const tail = (row) => 'cat(sprintf(' + rStr('\n' + t('rs.outR2') + '\n') + ',\n' +
    '            resultado$R2[' + row + '], 100 * resultado$R2[' + row + '], ' + (row === 'fila' ? 'p_grupo' : 'resultado$`Pr(>F)`[' + row + ']') + ', ' + N + '))';
  if (o.scheme === 'free') {
    out.push(rComment(t('rs.pmMarginal')) + '\nset.seed(' + o.seed + ')\n' +
      'resultado <- adonis2(' + lhs(terms) + ', data = metadatos,\n                     permutations = ' + N + ', by = "margin")\nprint(resultado)\n\n' + tail('1'));
  } else if (o.scheme === 'within') {
    out.push(rComment(t('rs.pmMarginal') + '\n' + t('rs.pmWithin')) + '\nset.seed(' + o.seed + ')\n' +
      'perm <- how(nperm = ' + N + ', blocks = metadatos$bloque)\n' +
      'resultado <- adonis2(' + lhs(['bloque', ...terms]) + ', data = metadatos,\n                     permutations = perm, by = "margin")\nprint(resultado)\n' +
      'fila <- which(rownames(resultado) == "grupo")\n\n' +
      'cat(sprintf(' + rStr('\n' + t('rs.outR2') + '\n') + ',\n' +
      '            resultado$R2[fila], 100 * resultado$R2[fila], resultado$`Pr(>F)`[fila], ' + N + '))');
  } else {
    const betw = terms.filter((tm, i) => i === 0 || o.covSchemes[i - 1] === 'between');
    out.push(rComment(t('rs.pmBetween') + '\n' + t('rs.pmBetweenWithin')) + '\nset.seed(' + o.seed + ')\n' +
      'perm <- how(nperm = ' + N + ', blocks = metadatos$bloque)\n' +
      'resultado <- adonis2(' + lhs(terms) + ', data = metadatos,\n                     permutations = perm, by = "margin")\nprint(resultado)');
    out.push(rComment(t('rs.pmBetweenLoop')) + '\n' +
      'p_entre_bloques <- function(var, otros) {\n' +
      '  modelo <- function(d) adonis2(as.formula(paste("as.dist(D) ~", paste(c(otros, var), collapse = " + "))),\n' +
      '                                data = d, permutations = 0, by = "terms")$F[length(otros) + 1]\n' +
      '  F0 <- modelo(metadatos)\n' +
      '  bl <- unique(metadatos$bloque)\n' +
      '  valor <- metadatos[[var]][match(bl, metadatos$bloque)]\n' +
      '  d <- metadatos\n  ge <- 0\n' +
      '  for (k in seq_len(' + N + ')) {\n' +
      '    d[[var]] <- valor[sample(length(valor))][match(metadatos$bloque, bl)]\n' +
      '    ge <- ge + (modelo(d) >= F0 - sqrt(.Machine$double.eps))\n  }\n' +
      '  (ge + 1) / (' + N + ' + 1)\n}\n' +
      'p_entre <- c(' + betw.map((tm) => tm + ' = p_entre_bloques(' + rStr(tm) + ', ' + (terms.length > 1 ? 'c(' + terms.filter((x) => x !== tm).map(rStr).join(', ') + ')' : 'character(0)') + ')').join(', ') + ')\n' +
      'print(p_entre)');
    out.push('p_grupo <- p_entre[["grupo"]]\nfila <- 1\n' + tail('fila'));
    out.push(rComment(t('rs.pmNested')) + '\n' +
      'bloque_anidado <- adonis2(' + lhs([...terms, 'bloque']) + ', data = metadatos, permutations = 0, by = "terms")\nprint(bloque_anidado)');
  }
  return out.join('\n\n');
}

/**
 * @param {{ metricName:string, groupCol:string, sampleIds:string[], groups:string[],
 *           matrix:number[][], permutations:number, seed:number, nDropped:number }} o
 */
export function permanovaScript(o) {
  const model = !!((o.covariates && o.covariates.length) || o.block);
  const n = o.sampleIds.length;
  const metric = o.metricName, group = o.groupCol;
  const header = rHeader({
    title: 'PERMANOVA + PERMDISP: ' + metric + ' ~ "' + group + '"',
    what: t(model ? 'rs.pmWhatModel' : 'rs.pmWhat', { metric, group }),
    functions: [t('rs.fnAdonis'), t('rs.fnBetadisper')],
    methodIds: ['permanova', 'permdisp'],
    params: [
      [t('rs.pDistMatrix'), t('rs.pMetricSamples', { metric, n })],
      [t('rs.pGrouping'), o.nDropped ? t('rs.pGroupingDropped', { group, n: o.nDropped }) : t('rs.pGroupingPlain', { group })],
      ...(model ? modelParams(o) : []),
      [t('rs.pPermutations'), String(o.permutations)],
      [t('rs.pSeed'), t('rs.pSeedValue', { seed: o.seed })],
    ],
    notes: model ? [t('rs.pmNoteP'), t('rs.pmNoteModel')] : [t('rs.pmNoteP')],
  });
  const parts = [header, rPackages(['vegan']), rSection(t('rs.secData'))];
  parts.push(rTable('distancias', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    ...o.sampleIds.map((s, j) => ({ name: s, values: o.matrix.map((row) => row[j]), type: 'num' })),
  ], { file: 'distancias_' + safeName(o.metricName) + '.tsv', what: t('rs.dDistances', { metric }) }));
  parts.push(rTable('metadatos', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    { name: 'grupo', values: o.groups, type: 'str' },
    ...(o.covariates || []).map((c, i) => ({ name: 'cov' + (i + 1), values: c.values, type: c.type === 'num' ? 'num' : 'str' })),
    ...(o.block ? [{ name: 'bloque', values: o.block, type: 'str' }] : []),
  ], { file: 'grupos_' + safeName(o.groupCol) + '.tsv', what: t('rs.dGroupsOrdered', { group }) }));
  parts.push('\nD <- as.matrix(distancias[, -1])\nrownames(D) <- distancias$muestra\n' +
    rComment(t('rs.checkMatrix')) + '\n' +
    'stopifnot(identical(rownames(D), colnames(D)), identical(metadatos$muestra, rownames(D)))\n' +
    'metadatos$grupo <- factor(metadatos$grupo)\nprint(table(metadatos$grupo))' +
    (model ? '\n' + modelFactors(o) : ''));
  parts.push(rSection('2. PERMANOVA'));
  parts.push(model ? permanovaModelBlock(o) : 'set.seed(' + o.seed + ')\n' +
    'resultado <- adonis2(as.dist(D) ~ grupo, data = metadatos, permutations = ' + o.permutations + ')\n' +
    'print(resultado)\n\n' +
    'cat(sprintf(' + rStr('\n' + t('rs.outR2') + '\n') + ',\n' +
    '            resultado$R2[1], 100 * resultado$R2[1], resultado$`Pr(>F)`[1], ' + o.permutations + '))');
  parts.push(rSection(t('rs.secPermdisp')));
  parts.push(rComment(t('rs.permdispWhy') + '\n' + t('rs.permdispCentroid')) +
    '\nset.seed(' + o.seed + ')\n' +
    'disp <- betadisper(as.dist(D), metadatos$grupo, type = "centroid")\n' +
    'print(anova(disp))' + rTail(t('rs.permdispAnova')) + '\n' +
    'print(permutest(disp, permutations = ' + o.permutations + '))' + rTail(t('rs.permdispPerm')) + '\n' +
    'print(tapply(disp$distances, disp$group, mean))' + rTail(t('rs.permdispMeans')) + '\n\n' +
    rComment(t('rs.permdispPairs')) + '\n' +
    'pw <- permutest(disp, pairwise = TRUE, permutations = ' + o.permutations + ')\n' +
    'print(p.adjust(pw$pairwise$permuted, method = "BH"))\n\n' +
    rComment(t('rs.permdispBox')) + '\n' +
    'boxplot(disp, xlab = ' + rStr(o.groupCol) + ', ylab = ' + rStr(t('rs.permdispYlab')) + ')');
  parts.push(rSection(t('rs.secReadTogether')));
  parts.push(rComment([t('rs.readBothClean'), t('rs.readBothAmbiguous'), t('rs.readOnlyDisp'), t('rs.readNone')].join('\n')));
  return assembleScript('bioincode_permanova_' + safeName(o.metricName) + '.R', parts);
}

// --------------------------------------------------------------------------
//  RDA / CCA (vegan::rda / vegan::cca)
// --------------------------------------------------------------------------

/**
 * @param {object} o
 * @param {'rda'|'cca'|'dbrda'} o.method
 * @param {number[][]} [o.D]          dbRDA: matriz de distancias de esas muestras
 * @param {string} [o.metricName]     dbRDA: nombre de la métrica
 * @param {{block:string[]|null, scheme:'free'|'within'|'between'|'mixed', permutations:number, seed:number}} [o.test]
 *   test de permutaciones de la app (RDA y dbRDA)
 * @param {boolean} o.hellinger
 * @param {number} o.topN
 * @param {string[]} o.taxa           nombres de las columnas de Y (top-N taxones)
 * @param {string[]} o.sampleIds      muestras con dato en todas las variables
 * @param {number[][]} o.Y            abundancia relativa (%), muestras × taxones (antes de Hellinger)
 * @param {{name:string, type:'num'|'cat', values:Array, levels?:string[]}[]} o.vars  en el orden de la app
 * @param {string[]} o.varNames       nombres de las columnas del diseño (dummies "col=nivel")
 * @param {number} o.nAxes
 * @param {number} o.nDropped
 */
export function constrainedScript(o) {
  const db = o.method === 'dbrda';
  const M = db ? 'dbRDA' : o.method === 'cca' ? 'CCA' : 'RDA';
  const fn = o.method;
  const cats = o.vars.filter((v) => v.type === 'cat');
  const functions = [db ? t('rs.fnDbrda') : o.method === 'cca' ? t('rs.fnCca') : t('rs.fnRda')];
  if (o.test) functions.push(t('rs.fnAnovaCca'));
  if (o.method === 'rda' && o.hellinger) functions.push(t('rs.fnHellinger'));
  functions.push(t('rs.fnCorAxes'));
  const nTaxa = o.taxa.length;
  const header = rHeader({
    title: t('rs.ordTitle', { method: M }),
    what: db ? t('rs.ordWhatDb', { metric: o.metricName }) : t('rs.ordWhat', { n: nTaxa }),
    functions,
    methodIds: [o.method],
    params: [
      [t('rs.pMethod'), o.method === 'cca' || db ? M : o.hellinger ? t('rs.pHellinger', { method: M }) : t('rs.pNoTransform', { method: M })],
      db ? [t('rs.pDistMatrix'), t('rs.pMetricSamples', { metric: o.metricName, n: o.sampleIds.length })] : [t('rs.pTaxa'), t('rs.pTaxaTop', { n: nTaxa, top: o.topN })],
      [t('rs.pExplanatory'), o.vars.map((v) => (v.type === 'cat' ? t('rs.varCat', { name: v.name }) : t('rs.varNum', { name: v.name }))).join(', ')],
      [t('rs.pSamples'), o.nDropped ? t('rs.pSamplesDropped', { n: o.sampleIds.length, dropped: o.nDropped }) : String(o.sampleIds.length)],
    ],
    notes: [t('rs.ordNoteCoords')],
  });
  const parts = [header, rPackages(['vegan']), rSection(t('rs.secData'))];
  if (db) parts.push(rTable('distancias', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    ...o.sampleIds.map((sid, j) => ({ name: sid, values: o.D.map((row) => row[j]), type: 'num' })),
  ], { file: 'distancias_' + safeName(o.metricName) + '.tsv', what: t('rs.dDistances', { metric: o.metricName }) }));
  else parts.push(rTable('abundancias', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    ...o.taxa.map((tx, j) => ({ name: tx, values: o.Y.map((row) => row[j]), type: 'num' })),
  ], { file: 'abundancias_top' + o.taxa.length + '.tsv', what: t('rs.dAbundance') }));
  parts.push(rTable('explicativas', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    ...o.vars.map((v) => ({ name: v.name, values: v.values, type: v.type === 'cat' ? 'str' : 'num' })),
  ], { file: 'variables_explicativas.tsv', what: t('rs.dExplanatory') }));
  const lines = db
    ? ['', 'D <- as.matrix(distancias[, -1])', 'rownames(D) <- distancias$muestra', 'd <- as.dist(D)']
    : ['', 'Y <- as.matrix(abundancias[, -1])', 'rownames(Y) <- abundancias$muestra'];
  if (o.method === 'rda' && o.hellinger) {
    lines.push(rComment(t('rs.hellingerNote')), 'Y <- decostand(Y, method = "hellinger")');
  }
  lines.push('X <- explicativas[, -1, drop = FALSE]');
  cats.forEach((v) => {
    lines.push(rComment(t('rs.catReference')),
      'X[[' + rStr(v.name) + ']] <- factor(X[[' + rStr(v.name) + ']], levels = ' + rVec(v.levels, 'str') + ')');
  });
  parts.push(lines.join('\n'));
  parts.push(rSection('2. ' + M));
  const lhs = db ? 'd' : 'Y';
  parts.push('modelo <- ' + fn + '(' + lhs + ' ~ ., data = X)\nprint(modelo)\n\n' +
    'n_ejes <- ' + o.nAxes + '\n' +
    'autovalores <- modelo$CCA$eig[1:n_ejes]\n' +
    'porcentaje_eje <- 100 * autovalores / modelo$tot.chi\n' +
    'porcentaje_restringido <- 100 * modelo$CCA$tot.chi / modelo$tot.chi\n' +
    'print(round(porcentaje_eje, 2))\n' +
    'cat(sprintf(' + rStr((o.method === 'cca' ? t('rs.outInertia') : t('rs.outVariance')) + '\n') + ', porcentaje_restringido))');
  parts.push(rSection(t('rs.secCoords')));
  parts.push(db
    ? 'sitios <- modelo$CCA$wa[, 1:n_ejes, drop = FALSE]'
    : o.method === 'cca'
    ? rComment(t('rs.projCca')) + '\n' +
      'ejes <- sweep(modelo$CCA$v[, 1:n_ejes, drop = FALSE], 1, sqrt(modelo$colsum), "*")\n' +
      'sitios <- ordiYbar(modelo, "initial") %*% ejes'
    : rComment(t('rs.projRda')) + '\n' +
      'sitios <- scale(Y, center = TRUE, scale = FALSE) %*% modelo$CCA$v[, 1:n_ejes, drop = FALSE]');
  parts.push('print(round(sitios, 4))\n\n' +
    rComment(t('rs.arrows')) + '\n' +
    'Xd <- model.matrix(~ ., data = X)[, -1, drop = FALSE]\n' +
    'colnames(Xd) <- ' + rVec(o.varNames, 'str') + '\n' +
    'correlaciones <- cor(Xd, sitios)\nprint(round(correlaciones, 3))');
  parts.push(rSection(t('rs.secBiplot')));
  parts.push(db ? 'plot(modelo, main = ' + rStr(M) + ')' : 'plot(modelo, scaling = 2, display = c("sites", "bp"), main = ' + rStr(M) + ')');
  if (o.test) parts.push(rSection(t('rs.secConstrTest')), constrainedTestBlock(o.test, fn, lhs));
  return assembleScript('bioincode_' + o.method + '.R', parts);
}

/** El mismo test que la app, con anova.cca y permute::how(). */
function constrainedTestBlock({ block, scheme, permutations, seed }, fn, lhs) {
  if (scheme === 'mixed') return rComment(t('rs.testSkipMixed'));
  const sizes = new Map();
  (block || []).forEach((b) => sizes.set(b, (sizes.get(b) || 0) + 1));
  // vegan solo reparte bloques enteros si todos tienen el mismo tamaño
  if (scheme === 'between' && new Set(sizes.values()).size > 1) return rComment(t('rs.testSkipUnequal'));
  const lines = [];
  if (block) lines.push('bloques <- factor(' + rVec(block, 'str') + ')');
  lines.push('set.seed(' + seed + ')');
  if (scheme === 'within') {
    lines.push(rComment(t('rs.testWithin')), 'h <- how(nperm = ' + permutations + ', blocks = bloques)',
      'modelo_prueba <- ' + fn + '(' + lhs + ' ~ . + Condition(bloques), data = X)');
  } else if (scheme === 'between') {
    lines.push(rComment(t('rs.testBetween')),
      'h <- how(nperm = ' + permutations + ', plots = Plots(strata = bloques, type = "free"), within = Within(type = "none"), minperm = 1)',
      'modelo_prueba <- modelo');
  } else {
    lines.push(rComment(t('rs.testFree')), 'h <- how(nperm = ' + permutations + ')', 'modelo_prueba <- modelo');
  }
  lines.push('prueba_modelo <- anova(modelo_prueba, permutations = h)', 'print(prueba_modelo)',
    'print(anova(modelo_prueba, by = "margin", permutations = h))');
  if (!block) lines.push('print(RsquareAdj(modelo))');
  return lines.join('\n');
}

// --------------------------------------------------------------------------
//  CORRELOGRAMA (stats::cor.test)
// --------------------------------------------------------------------------

/**
 * @param {{ methods:string[], sampleIds:string[], vars:{label:string, values:number[]}[], threshold:number,
 *           network?:{rMin:number, minN:number, clrTaxa:number}|null }} o
 *   methods[0] = el método elegido; methods[1] (opcional) = el de la mitad inferior en la matriz partida.
 *   network: vista de red. El umbral es entonces el q máximo; minN, las muestras que necesita una pareja
 *   para probarse; clrTaxa, con cuántos taxones se calculó la escala CLR (0 = no hay taxones elegidos).
 */
export function correlogramScript(o) {
  const NAME = { pearson: 'Pearson', spearman: 'Spearman' };
  const methodIds = o.methods.slice();
  const names = o.methods.map((m) => NAME[m]);
  const net = o.network || null;
  const header = rHeader({
    title: t('rs.corrTitle', { methods: names.join(' + ') }),
    what: t('rs.corrWhat', { n: o.vars.length }),
    functions: [t('rs.fnCorTest'), ...(net ? [t('rs.fnCorAdjust')] : [])],
    methodIds,
    params: [
      [t('rs.pMethod'), names.length > 1 ? t('rs.pSplit', { upper: names[0], lower: names[1] }) : names[0]],
      [t('rs.pVariables'), o.vars.map((v) => v.label).join(', ')],
      [t('rs.pSamples'), t('rs.pSamplesPairwise', { n: o.sampleIds.length })],
      ...(net
        ? [[t('rs.pEdges'), t('rs.pEdgesRule', { r: net.rMin, q: o.threshold, n: net.minN })]]
        : [[t('rs.pAlphaStars'), String(o.threshold)]]),
    ],
    notes: [...(o.methods.includes('spearman') ? [t('rs.spearmanNote')] : []), ...(net && net.clrTaxa ? [t('rs.clrNote', { n: net.clrTaxa })] : [])],
  });
  const parts = [header, rPackages([]), rSection(t('rs.secData'))];
  parts.push(rTable('datos', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    ...o.vars.map((v) => ({ name: v.label, values: v.values, type: 'num' })),
  ], { file: 'variables_correlograma.tsv', what: t('rs.dVariables') }));
  parts.push('variables <- datos[, -1, drop = FALSE]\nnivel_significancia <- ' + rNum(o.threshold));
  if (net && net.clrTaxa) {
    parts.push([
      rComment(t('rs.clrRepeat')),
      'clr_modificado <- function(abundancias) {',
      '  x <- as.matrix(abundancias)',
      '  logaritmos <- ifelse(x > 0, log(x), NA)',
      '  clr <- logaritmos - rowMeans(logaritmos, na.rm = TRUE)',
      '  clr[is.na(clr)] <- min(clr, na.rm = TRUE) - 1' + rTail(t('rs.clrZeros')),
      '  clr',
      '}',
    ].join('\n'));
  }
  parts.push(rSection(t('rs.secCorr')));
  // Con pocas muestras el p de Spearman es exacto, como en la app (spearman() de stats.js)
  const exactP = o.methods.includes('spearman');
  if (exactP) {
    parts.push(rComment(t('rs.spearmanExact')) + '\n' + [
      'ordenaciones <- function(n) {',
      '  if (n == 1) return(matrix(1L))',
      '  resto <- ordenaciones(n - 1)',
      '  do.call(rbind, lapply(seq_len(n), function(i) cbind(i, resto + (resto >= i))))',
      '}',
      'p_spearman_exacto <- function(x, y) {',
      '  rx <- rank(x); ry <- rank(y); n <- length(x)',
      '  centro <- sum(rx) * sum(ry) / n',
      '  sumas <- matrix(rx[ordenaciones(n)], ncol = n) %*% ry',
      '  mean(abs(sumas - centro) >= abs(sum(rx * ry) - centro) - 1e-7)',
      '}',
      '',
    ].join('\n'));
  }
  parts.push([
    'correlacion_por_pares <- function(variables, metodo) {',
    '  pares <- combn(ncol(variables), 2)',
    '  res <- data.frame(variable_a = names(variables)[pares[1, ]], variable_b = names(variables)[pares[2, ]],',
    '                    r = NA_real_, p = NA_real_, n = NA_integer_, stringsAsFactors = FALSE)',
    '  for (i in seq_len(ncol(pares))) {',
    '    x <- variables[[pares[1, i]]]',
    '    y <- variables[[pares[2, i]]]',
    '    ok <- is.finite(x) & is.finite(y)' + rTail(t('rs.onlyComplete')),
    '    res$n[i] <- sum(ok)',
    '    if (sum(ok) >= 3) {',
    '      prueba <- suppressWarnings(cor.test(x[ok], y[ok], method = metodo, exact = FALSE))',
    '      res$r[i] <- unname(prueba$estimate)',
    '      res$p[i] <- prueba$p.value',
    ...(exactP ? [
      '      if (metodo == "spearman" && sum(ok) <= ' + SPEARMAN_EXACT_N + ' && !is.na(res$r[i])) res$p[i] <- p_spearman_exacto(x[ok], y[ok])',
    ] : []),
    '    }',
    '  }',
    '  res',
    '}',
    '',
    'resultados <- correlacion_por_pares(variables, ' + rStr(o.methods[0]) + ')',
    o.methods[1] ? 'resultados$r_' + o.methods[1] + ' <- correlacion_por_pares(variables, ' + rStr(o.methods[1]) + ')$r' : '',
    ...(net ? [
      rComment(t('rs.networkEdges')),
      'r_minimo <- ' + rNum(net.rMin),
      'n_minimo <- ' + rNum(net.minN) + rTail(t('rs.networkMinN')),
      'probada <- !is.na(resultados$p) & resultados$n >= n_minimo',
      'resultados$q <- NA_real_',
      'resultados$q[probada] <- p.adjust(resultados$p[probada], method = "BH")',
      'resultados$arista_en_red <- probada & resultados$q <= nivel_significancia & abs(resultados$r) >= r_minimo',
    ] : ['resultados$significativa <- !is.na(resultados$p) & resultados$p <= nivel_significancia']),
    rComment(t('rs.corrOrder')),
    'resultados <- resultados[order(-abs(resultados$r)), ]',
    'print(resultados, digits = 4, row.names = FALSE)',
  ].filter(Boolean).join('\n'));
  parts.push(rSection(t('rs.secRMatrix')));
  parts.push('matriz_r <- diag(1, ncol(variables))\ndimnames(matriz_r) <- list(names(variables), names(variables))\n' +
    'for (i in seq_len(nrow(resultados))) {\n' +
    '  a <- match(resultados$variable_a[i], names(variables)); b <- match(resultados$variable_b[i], names(variables))\n' +
    '  matriz_r[a, b] <- matriz_r[b, a] <- resultados$r[i]\n}\nprint(round(matriz_r, 3))');
  return assembleScript('bioincode_correlograma_' + o.methods[0] + '.R', parts);
}

// --------------------------------------------------------------------------
//  ÁRBOL FILOGENÉTICO — distancias + Neighbor-Joining (ape)
// --------------------------------------------------------------------------

/**
 * @param {{ names:string[], aligned:string[], correction:'p'|'jc', nni:boolean,
 *           rooting:'none'|'midpoint'|'reference', referenceLeaf:string,
 *           newickNJ:string }} o   newickNJ = árbol NJ de la app ANTES de NNI/enraizado
 */
export function phyloScript(o) {
  const jc = o.correction === 'jc';
  const functions = [t('rs.fnDistDna', { model: jc ? 'JC69' : 'raw' }), t('rs.fnNj'), t('rs.fnTreeCompare')];
  if (o.rooting === 'reference') functions.push(t('rs.fnRoot'));
  if (o.rooting === 'midpoint') functions.push(t('rs.fnMidpoint'));
  const header = rHeader({
    title: t('rs.treeTitle'),
    what: jc ? t('rs.treeWhatJc') : t('rs.treeWhatP'),
    functions,
    methodIds: ['nj', 'msa-progressive'],
    params: [
      [t('rs.pSequences'), String(o.names.length)],
      [t('rs.pDistance'), jc ? 'Jukes-Cantor (JC69)' : t('rs.pDistanceP')],
      [t('rs.pGaps'), t('rs.pGapsValue')],
      [t('rs.pNni'), o.nni ? t('rs.pNniOn') : t('rs.pNniOff')],
      [t('rs.pRooting'), o.rooting === 'midpoint' ? t('rs.pRootMid') : o.rooting === 'reference' ? t('rs.pRootRef', { leaf: o.referenceLeaf }) : t('rs.pRootNone')],
    ],
    notes: [t('rs.treeNoteAlign')].concat(o.nni ? [t('rs.treeNoteNni')] : []),
  });
  const parts = [header, rPackages(['ape']), rSection(t('rs.secAlignment'))];
  parts.push(rTable('alineamiento', [
    { name: 'nombre', values: o.names, type: 'str' },
    { name: 'secuencia', values: o.aligned, type: 'str' },
  ], { file: 'alineamiento_bioincode.tsv', what: t('rs.dAligned') }));
  parts.push('adn <- as.DNAbin(setNames(strsplit(tolower(alineamiento$secuencia), ""), alineamiento$nombre))\nprint(adn)');
  parts.push(rSection(t('rs.secDistances')));
  parts.push('distancias <- dist.dna(adn, model = ' + rStr(jc ? 'JC69' : 'raw') + ', pairwise.deletion = TRUE, as.matrix = TRUE)\n' +
    (jc
      ? rComment(t('rs.jcSaturated')) + '\n' +
        'print(sum(!is.finite(distancias[upper.tri(distancias)])))' + rTail(t('rs.nSaturated')) + '\n' +
        'distancias[!is.finite(distancias)] <- 3'
      : rComment(t('rs.noSharedSites')) + '\n' +
        'distancias[!is.finite(distancias)] <- 0') +
    '\nprint(round(distancias, 4))');
  parts.push(rSection('3. Neighbor-Joining'));
  parts.push('arbol <- nj(distancias)\nprint(arbol)');
  parts.push(rSection(t('rs.secTreeCompare')));
  parts.push(rComment(t('rs.treeCompareNote')) + '\n' +
    'arbol_bioincode <- read.tree(text = ' + rStr(o.newickNJ) + ')\n' +
    'hojas <- sort(arbol$tip.label)\n' +
    'diferencia_topologia <- as.numeric(dist.topo(unroot(arbol), unroot(arbol_bioincode)))\n' +
    'diferencia_longitudes <- max(abs(cophenetic(arbol)[hojas, hojas] - cophenetic(arbol_bioincode)[hojas, hojas]))\n' +
    'cat(' + rStr(t('rs.outTopology')) + ', diferencia_topologia, "\\n")\n' +
    'cat(' + rStr(t('rs.outLengths')) + ', signif(diferencia_longitudes, 3), "\\n")');
  const rootLines = [];
  if (o.rooting === 'reference') {
    rootLines.push('arbol <- root(arbol, outgroup = ' + rStr(o.referenceLeaf) + ', resolve.root = TRUE)');
  } else if (o.rooting === 'midpoint') {
    rootLines.push('if (requireNamespace("phangorn", quietly = TRUE)) {', '  arbol <- phangorn::midpoint(arbol)',
      '} else {', '  message(' + rStr(t('rs.msgPhangorn')) + ')', '}');
  }
  parts.push(rSection(t('rs.secDraw')));
  parts.push((rootLines.length ? rootLines.join('\n') + '\n' : '') +
    'plot(arbol, cex = 0.8)\nadd.scale.bar()\nwrite.tree(arbol)' + rTail(t('rs.writeTree')));
  return assembleScript('bioincode_arbol_nj.R', parts);
}

/**
 * IndVal.g con indicspecies, sobre la misma matriz de abundancia relativa que
 * usa la app. El p se cuenta aquí, reparto a reparto, con los empates con
 * tolerancia: el «>=» exacto de multipatt pierde los repartos que solo cambian
 * los nombres de los grupos.
 *
 * @param {{level:string, groupCol:string, blockCol:string, scheme:'free'|'within'|'between',
 *          permutations:number, minPrev:number, threshold:number, sampleIds:string[],
 *          groups:string[], blocks:string[]|null, groupOrder:string[], taxa:string[], rel:number[][]}} o
 */
export function indvalScript(o) {
  const group = o.groupCol;
  const params = [
    [t('rs.pGrouping'), t('rs.pGroupingAlpha', { group, k: o.groupOrder.length, n: o.sampleIds.length })],
    [t('rs.pLevel'), String(o.level)],
    [t('rs.pMinPrev'), t('rs.pIndvalPrev', { prev: o.minPrev * 100 })],
    [t('rs.pPermutations'), String(o.permutations)],
  ];
  if (o.blockCol) params.push([t('rs.pBlock'), o.blockCol]);
  params.push([t('rs.pAlpha'), String(o.threshold)]);

  const header = rHeader({
    title: t('rs.indvalTitle', { group }), what: t('rs.indvalWhat', { group }),
    functions: ['indicspecies::multipatt(func = "IndVal.g", duleg = TRUE)', 'stats::p.adjust(method = "BH")'],
    methodIds: ['indval', 'bh'], params,
  });

  const parts = [header, rPackages(['indicspecies']), rSection(t('rs.secData'))];
  parts.push(rTable('abundancia', [
    { name: 'taxon', values: o.taxa, type: 'str' },
    ...o.sampleIds.map((s, i) => ({ name: s, values: o.rel[i], type: 'num' })),
  ], { file: 'abundancia_nivel' + safeName(String(o.level)) + '.tsv', what: t('rs.dRelative') }));
  parts.push(rTable('muestras', [
    { name: 'muestra', values: o.sampleIds, type: 'str' },
    { name: 'grupo', values: o.groups, type: 'str' },
    ...(o.blocks ? [{ name: 'bloque', values: o.blocks, type: 'str' }] : []),
  ], { file: 'muestras_' + safeName(group) + '.tsv', what: t('rs.dGroups', { group }) }));
  parts.push([
    'x <- t(as.matrix(abundancia[, -1]))',
    'colnames(x) <- abundancia$taxon',
    'rownames(x) <- muestras$muestra',
    'x <- x[, colMeans(x > 0) >= ' + rNum(o.minPrev) + ' - 1e-9, drop = FALSE]',
    'grupo <- factor(muestras$grupo, levels = ' + rVec(o.groupOrder, 'str') + ')',
    'permutaciones <- ' + rNum(o.permutations),
    'nivel_significancia <- ' + rNum(o.threshold),
  ].join('\n'));

  const repartir = {
    free: 'repartir <- function() sample(grupo)',
    within: [
      'bloque <- factor(muestras$bloque)',
      'repartir <- function() {',
      '  g <- grupo',
      '  for (i in split(seq_along(g), bloque)) g[i] <- grupo[i[sample.int(length(i))]]',
      '  g',
      '}',
    ].join('\n'),
    between: [
      'bloque <- factor(muestras$bloque)',
      'grupo_del_bloque <- grupo[match(levels(bloque), bloque)]',
      'repartir <- function() sample(grupo_del_bloque)[as.integer(bloque)]',
    ].join('\n'),
  }[o.scheme];

  parts.push(rSection(t('rs.secIndval')));
  parts.push(rComment(t('rs.indvalScheme_' + o.scheme)) + '\n' + repartir);
  parts.push([
    'set.seed(42)',
    'maximo <- function(g) multipatt(x, g, duleg = TRUE, control = how(nperm = 1))',
    'observado <- maximo(grupo)',
    'veces <- rep(1, ncol(x))',
    'for (i in seq_len(permutaciones)) {',
    '  veces <- veces + (maximo(repartir())$sign$stat >= observado$sign$stat - 1e-10)',
    '}',
    'elegido <- cbind(seq_len(ncol(x)), observado$sign$index)',
    'resultado <- data.frame(',
    '  taxon = colnames(x), grupo = levels(grupo)[observado$sign$index],',
    '  A = observado$A[elegido], B = observado$B[elegido], estadistico = observado$sign$stat,',
    '  p = veces / (permutaciones + 1)',
    ')',
    'resultado$q <- p.adjust(resultado$p, "BH")',
    'significativos <- resultado[resultado$q < nivel_significancia, ]',
    'print(significativos[order(-significativos$estadistico), ], row.names = FALSE, digits = 4)',
  ].join('\n'));
  return assembleScript('bioincode_indval_nivel' + safeName(String(o.level)) + '.R', parts);
}
