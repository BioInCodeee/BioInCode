// Generador de un párrafo de "Métodos" por plantilla (NO es IA): toma los
// parámetros REALES de lo que hay en el estado (distancia elegida, métricas,
// columnas de grupo, nº de muestras…) y arma frases fijas. Va al principio del
// informe combinado, con un aviso de "revisar antes de publicar".
//
// Solo afirma lo que se puede leer del estado. Los umbrales que viven en el
// estado local de un módulo (log2FC, padj, submuestra de QC…) NO se conocen
// aquí: se nombran de forma genérica y el aviso cubre el resto.
//
// Todas las frases viven como claves i18n bajo `methods.*` (en los cinco
// diccionarios de js/i18n/): se redactan en el idioma activo de la interfaz.

import { state } from '../state.js';
import { t, getLang } from './i18n.js';
import { lindaOrigin } from './lindaData.js';
import { getPermanovaUsed } from './permanovaUsed.js';
import { getAlphaUnitUsed } from './alphaUnitUsed.js';
import { getIndvalUsed } from './indvalUsed.js';
import { communityLevels } from './community.js';
import { betaUsed } from './betaSource.js';
import { getConstrainedUsed } from './constrainedUsed.js';

function sampleCount() {
  if (state.metadata && Array.isArray(state.metadata.rows)) return state.metadata.rows.length;
  if (state.betaDiversity) {
    const m = Object.values(state.betaDiversity.metrics)[0];
    if (m && m.sampleIds) return m.sampleIds.length;
  }
  return null;
}

function groupCols() {
  if (!state.metadata) return [];
  return state.metadata.headers.filter((h) => h !== state.metadata.sampleIdKey);
}

/** Frase de la PERMANOVA: de un factor, o con covariables y bloque si eso se ejecutó. */
function permPhrase(firstGroup) {
  const u = getPermanovaUsed();
  if (u && (u.covariates.length || u.blockCol)) {
    return M('betaPermModel', {
      col: u.groupCol,
      adjust: u.covariates.length ? M('betaPermAdjust', { list: u.covariates.join(', ') }) : '',
      block: u.blockCol ? M(u.scheme === 'between' ? 'betaPermBetween' : 'betaPermWithin', { col: u.blockCol }) : '',
      pd: u.blockCol ? M('betaPermdispBlock') : '',
    });
  }
  return firstGroup ? M('betaPerm', { col: firstGroup }) : '';
}

/** De dónde salieron las distancias, si se calcularon desde los conteos. */
function betaCountsPhrase(u) {
  const rank = u.genus ? M('betaRankGenus') : '';
  if (u.metric === 'Aitchison') return M('betaCountsAit', { rank, ps: u.pseudo, prev: 100 * u.minPrev });
  if (u.norm === 'rarefy') return M('betaCountsRarefy', { rank, depth: u.depth, seed: u.seed, k: u.k, n: u.n });
  return M(u.metric === 'Jaccard' ? 'betaCountsRaw' : 'betaCountsProp', { rank });
}

/** t() atajo para las frases de esta plantilla. */
const M = (key, params) => t('methods.' + key, params);

/**
 * @param {Set<string>|string[]} selectedIds  ids de módulo incluidos en el informe
 * @returns {{ heading:string, disclaimer:string, paragraphs:string[] }}
 */
export function methodsText(selectedIds) {
  const sel = new Set(Array.isArray(selectedIds) ? selectedIds : [...(selectedIds || [])]);
  const P = [];
  const n = sampleCount();
  const gc = groupCols();
  const firstGroup = gc[0];
  const groupPhrase = firstGroup ? M('groupsOf', { col: firstGroup }) : M('groupsBare');

  // --- datos de partida ---
  {
    const bits = [];
    if (n != null) bits.push(M('bitSamples', { n }));
    if (state.metadata && gc.length) {
      bits.push(M('bitMetadata', { g: gc.length, list: gc.slice(0, 4).join(', ') + (gc.length > 4 ? '…' : '') }));
    }
    if (state.taxonomy) bits.push(M('bitTaxonomy'));
    if (bits.length) P.push(M('intro', { list: bits.join(', ') }));
  }

  // --- controles negativos ---
  // solo si se usa la tabla limpia: mirar la página no cambia el análisis
  const clean = state.taxaCounts && state.taxaCounts.origin;
  if (clean && clean.method === 'limpieza') {
    const n = Number(clean.removed) || 0;
    P.push(clean.filter === 'prevalence' || clean.filter === 'frequency'
      ? M('decontam', { how: M(clean.filter === 'frequency' ? 'dcFreq' : 'dcPrev'), th: Number(clean.threshold) || 0, n })
      : M('cleanManual', { n }));
  }

  // --- barplots ---
  const cl = communityLevels();
  if (sel.has('barplots') && cl) {
    const levels = Object.keys(cl.levels);
    P.push(M('barplots', {
      levels: levels.length ? M(levels.length > 1 ? 'levelTagN' : 'levelTag1', { levels: levels.join(', ') }) : '',
      group: firstGroup ? M('groupTag', { col: firstGroup }) : '',
    }) + (cl.derived ? M('barplotsDerived') : ''));
  }

  const iv = sel.has('barplots') && getIndvalUsed();
  if (iv) {
    P.push(M('indval', { level: iv.level, col: iv.groupCol, n: iv.permutations }) +
      (iv.blockCol ? M(iv.scheme === 'between' ? 'indvalBetween' : 'indvalWithin', { col: iv.blockCol }) : ''));
  }

  // --- diversidad alfa ---
  if (sel.has('alfa') && (state.alphaDiversity || state.taxaCounts)) {
    const metrics = state.alphaDiversity ? Object.keys(state.alphaDiversity.metrics) : [];
    P.push(M('alfa', {
      metrics: metrics.length ? M('metricsTag', { metrics: metrics.join(', ') }) : '',
      groups: groupPhrase,
    }));
    if (state.taxaCounts) P.push(M('rarefy'));
    if (getAlphaUnitUsed()) P.push(M('alfaUnit', { col: getAlphaUnitUsed() }));
  }

  // --- diversidad beta ---
  const calc = betaUsed(); // calculadas aquí desde los conteos, o null
  if (sel.has('beta') && (calc || state.betaDiversity || state.ordination)) {
    const dist = calc ? [calc.metric] : state.betaDiversity ? Object.keys(state.betaDiversity.metrics) : [];
    const distName = dist.length ? dist.join(', ') : (state.ordination && state.ordination.metricName) || M('betaDistFallback');
    const bits = [];
    if (calc || state.betaDiversity) bits.push(M('betaHeatmap'));
    if (calc || state.ordination) bits.push(M('betaPcoa'));
    P.push(M('beta', {
      dist: distName,
      viz: bits.join(M('joinAnd')),
      perm: permPhrase(firstGroup),
    }) + (calc ? betaCountsPhrase(calc) : ''));
  }

  const cu = sel.has('beta') && getConstrainedUsed();
  if (cu && [state.metadata, state.taxaCounts, state.taxaBarplot, state.betaDiversity].every((x, i) => x === cu.src[i])) {
    const gap = getLang() === 'zh' ? '' : ' ';
    P.push(M('constrained', {
      method: cu.method === 'dbrda' ? 'dbRDA' : 'RDA',
      data: cu.method === 'dbrda' ? M('constrainedDist', { metric: cu.metric }).trimStart() : M('constrainedTaxa'),
      vars: cu.vars.join(', '), n: cu.permutations, samples: cu.n,
    }) + (cu.block ? gap + M(cu.scheme === 'between' ? 'constrainedBetween' : 'constrainedWithin', { col: cu.block }).trim() : '') +
      (cu.method === 'dbrda' ? gap + M('constrainedSame').trim() : ''));
  }

  // --- abundancia diferencial ---
  if (sel.has('diferencial') && state.differentialAbundance) {
    const isKO = state.differentialAbundance.entityType === 'ko';
    const own = lindaOrigin(state.differentialAbundance);
    const gap = getLang() === 'zh' ? '' : ' '; // en chino no se deja espacio tras el punto
    P.push(own
      ? M('difLinda', {
        a: own.level, b: own.ref, n: own.n, prev: own.minPrev, k: own.contrasts,
        adjust: own.adjust ? M('difLindaAdjust', { list: own.adjust }) : '',
        unit: own.unitCol ? gap + M('difLindaUnit', { col: own.unitCol }) : '',
        zeros: own.zeroMode === 'none' ? '' : gap + M(own.zeroMode === 'impute' ? 'difLindaImpute' : 'difLindaPseudo'),
      })
      : M('dif', { entity: M(isKO ? 'entityKO' : 'entityTaxa') }));
  }
  if (sel.has('diferencial') && Array.isArray(state.diffComparisons) && state.diffComparisons.length >= 2) {
    P.push(M('difOverlay', { n: state.diffComparisons.length }));
  }

  // --- recuentos microbianos ---
  if (sel.has('recuentos') && Array.isArray(state.microbialCounts) && state.microbialCounts.length) {
    const orgs = state.microbialCounts.length;
    P.push(M('recuentos', { orgs: M(orgs > 1 ? 'orgCountN' : 'orgCount1', { n: orgs }) }));
  }

  // --- venn / upset ---
  if (sel.has('venn') && state.taxaCounts && state.metadata) {
    P.push(M('venn', { group: firstGroup ? M('vennGroupTag', { col: firstGroup }) : '' }));
  }

  // --- correlograma ---
  if (sel.has('correlograma') && state.metadata) {
    P.push(M('correl'));
  }

  // --- funcional ---
  if (sel.has('funcional') && state.functionalKO && state.functionalCategories) {
    P.push(M('funcional', { groups: groupPhrase }));
  }

  // --- QC ---
  if (sel.has('qc') && Array.isArray(state.sequenceQC)) {
    const done = state.sequenceQC.filter((e) => e.report);
    if (done.length) {
      const anySub = done.some((e) => e.report.subsampled);
      P.push(M('qc', {
        files: M('fileCount', { n: done.length }),
        sub: M(anySub ? 'qcSub' : 'qcWhole'),
      }));
    }
  }

  // --- multiple-testing note (si hay algo que lo use) ---
  if (sel.has('diferencial') || (sel.has('alfa') && gc.length)) {
    P.push(M('bh'));
  }

  return {
    heading: t('informe.methodsHeading'),
    disclaimer: t('informe.methodsDisclaimer'),
    paragraphs: P,
  };
}
