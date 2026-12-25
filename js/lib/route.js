// Coloca en el estado compartido un resultado ya clasificado por ingest.js.
// Lo usan tanto el módulo de carga (upload.js) como los cargadores de datos
// de ejemplo (exampleData.js), para que ambos caminos hagan exactamente lo
// mismo con cada tipo de archivo.

import { state, setSlot, addAlphaMetric, addBetaMetric, addTaxaBarplotLevel, addSequenceQC, addMicrobialCountSeries } from '../state.js';
import { t } from './i18n.js';

let autoLevelSeq = 0;

/**
 * Aplica `result` (salida de classifyTable) al estado y devuelve una etiqueta
 * humana de qué se cargó.
 */
export function routeResultToState(fileId, result) {
  switch (result.kind) {
    case 'metadata':
      setSlot('metadata', { sourceFileId: fileId, headers: result.headers, rows: result.rows, sampleIdKey: result.sampleIdKey });
      return t('load.metadata', { n: result.rows.length });

    case 'taxonomy':
      setSlot('taxonomy', { sourceFileId: fileId, headers: result.headers, rows: result.rows });
      return t('load.taxonomy', { n: result.rows.length });

    case 'taxaBarplotLevel': {
      const level = result.level != null ? result.level : ('auto-' + (++autoLevelSeq));
      addTaxaBarplotLevel(fileId, level, result.headers, result.rows);
      // Si la tabla ancha trae su propia columna de grupo y todavía no hay
      // metadatos, sintetizamos unos mínimos para poder agrupar el barplot sin
      // tener que subir el archivo de metadatos aparte.
      if (result.groupColumn && !state.metadata) {
        const idKey = result.headers[0];
        const seen = new Set();
        const rows = [];
        result.rows.forEach((r) => {
          const id = String(r[idKey] || '').trim();
          if (!id || seen.has(id)) return;
          seen.add(id);
          rows.push({ 'sample-id': id, [result.groupColumn]: r[result.groupColumn] });
        });
        setSlot('metadata', { sourceFileId: fileId, headers: ['sample-id', result.groupColumn], rows, sampleIdKey: 'sample-id', synthetic: true });
      }
      return t('load.barplot', { level, n: result.rows.length });
    }

    case 'alphaDiversity':
      addAlphaMetric(result.metricName, fileId, result.values);
      return t('load.alpha', { name: result.metricName, n: Object.keys(result.values).length });

    case 'betaDiversity':
      addBetaMetric(result.metricName, fileId, result.sampleIds, result.matrix);
      return t('load.beta', { name: result.metricName, n: result.sampleIds.length });

    case 'differentialAbundance': {
      const et = result.entityType || 'taxon';
      setSlot('differentialAbundance', { sourceFileId: fileId, headers: result.headers, rows: result.rows, mapping: result.mapping, entityType: et });
      return t(et === 'ko' ? 'load.diffKo' : 'load.diffTaxa', { n: result.rows.length });
    }

    case 'taxaCounts':
      setSlot('taxaCounts', { sourceFileId: fileId, headers: result.headers, rows: result.rows, taxonKey: result.taxonKey });
      return t('load.counts', { taxa: result.rows.length, n: result.headers.length - 1 });

    case 'microbialCounts': {
      // una serie por columna de valor (varios organismos en la misma tabla)
      const fileEntry = state.files.find((f) => f.id === fileId);
      const fbase = (fileEntry && fileEntry.name ? fileEntry.name : t('load.countName')).replace(/\.[^.]+$/, '');
      const cols = (result.valueCols && result.valueCols.length) ? result.valueCols : [result.valueCol];
      const generic = /^(valor|value|count|counts|recuento|log|log10|dato|resultado)$/i;
      cols.forEach((vc, k) => {
        const rawLabel = String(result.headers[vc] || '').trim();
        const label = (!rawLabel || generic.test(rawLabel.replace(/[^a-z0-9]/gi, '')))
          ? (cols.length > 1 ? fbase + ' - ' + (rawLabel || t('load.seriesN', { n: k + 1 })) : fbase)
          : rawLabel;
        addMicrobialCountSeries({
          label,
          sourceFileId: fileId,
          headers: result.headers,
          rows: result.rows,
          mapping: {
            groupCols: (result.groupCols || []).slice(),
            valueCol: vc,
            dilutionCol: result.dilutionCol != null ? result.dilutionCol : null,
            alreadyLog: !!result.alreadyLog,
          },
        });
      });
      return t(cols.length === 1 ? 'load.microbialOne' : 'load.microbialMany', { n: cols.length, rows: result.rows.length });
    }

    case 'functionalKO':
      setSlot('functionalKO', { sourceFileId: fileId, headers: result.headers, rows: result.rows, koKey: result.koKey });
      return t('load.functionalKO', { kos: result.rows.length, n: result.headers.length - 1 });

    case 'functionalCategories':
      setSlot('functionalCategories', { sourceFileId: fileId, headers: result.headers, rows: result.rows, mapping: result.mapping });
      return t('load.functionalCategories', { n: result.rows.length });

    case 'sequenceQC':
      addSequenceQC({ sourceFileId: fileId, name: result.name, file: result.file, report: null });
      return t('load.fastq', { name: result.name });

    case 'ordination':
      setSlot('ordination', {
        sourceFileId: fileId, metricName: result.metricName, sampleIds: result.sampleIds,
        coords: result.coords, proportionExplained: result.proportionExplained, eigvals: result.eigvals,
      });
      return t('load.ordination', { name: result.metricName, n: result.sampleIds.length });

    default:
      return result.kind;
  }
}
