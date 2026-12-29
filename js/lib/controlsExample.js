// Datos SINTÉTICOS (inventados por un generador determinista, no vienen de
// ningún estudio) para probar «Controles y limpieza» y sus tests: muestras,
// blancos de extracción, ~120 taxones con 12 contaminantes plantados,
// cloroplasto, mitocondria, un eucariota y un sin asignar, y la concentración
// de ADN de cada muestra. Pura, sin DOM.

import { mulberry32 } from './groupBoxplot.js';

export const PLANTED = 12;

function poisson(rnd, mu) {
  if (mu <= 0) return 0;
  if (mu > 40) { // normal para medias grandes
    const u = Math.max(1e-12, rnd()), v = rnd();
    return Math.max(0, Math.round(mu + Math.sqrt(mu) * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)));
  }
  const L = Math.exp(-mu);
  let k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > L);
  return k - 1;
}

/**
 * @param {{ nSamples?:number, nControls?:number, nTaxa?:number, planted?:number, seed?:number, contaminated?:boolean }} [o]
 *   `contaminated: false` genera la misma tabla sin contaminantes plantados (todo lo plantado pasa a taxón normal).
 * @returns {{ taxa:string[], lineages:string[], samples:string[], Y:number[][], isControl:boolean[], conc:number[],
 *   planted:string[], metaHeaders:string[], metaRows:object[], taxonomy:{headers:string[],rows:object[]} }}
 */
export function controlsExample({ nSamples = 24, nControls = 6, nTaxa = 120, planted = PLANTED, seed = 20261229, contaminated = true } = {}) {
  const rnd = mulberry32(seed);
  const pad = (n, w) => String(n).padStart(w, '0');
  const samples = [
    ...Array.from({ length: nSamples }, (_, i) => 'M' + pad(i + 1, 2)),
    ...Array.from({ length: nControls }, (_, i) => 'Blanco' + (i + 1)),
  ];
  const isControl = samples.map((_, j) => j >= nSamples);
  // ADN: muestras entre 2 y 40 ng/µl, blancos casi sin ADN
  const conc = samples.map((_, j) => (j < nSamples ? Math.round((2 + 38 * rnd() ** 2) * 100) / 100 : Math.round((0.02 + 0.08 * rnd()) * 1000) / 1000));
  const cMed = 10;

  const taxa = Array.from({ length: nTaxa }, (_, i) => 'ASV' + pad(i + 1, 3));
  const lineages = taxa.map((_, i) => 'd__Bacteria;p__Phylum' + (i % 7) + ';c__Class' + (i % 11) + ';o__Order' + (i % 13) + ';f__Family' + (i % 17) + ';g__Genus' + i);
  // taxones especiales al final: 3 cloroplasto, 2 mitocondria, 1 eucariota, 1 sin asignar
  const special = { chloroplast: [nTaxa - 7, nTaxa - 6, nTaxa - 5], mitochondria: [nTaxa - 4, nTaxa - 3], eukaryote: [nTaxa - 2], unassigned: [nTaxa - 1] };
  special.chloroplast.forEach((i) => { lineages[i] = 'd__Bacteria;p__Cyanobacteria;c__Cyanobacteriia;o__Chloroplast;f__Chloroplast;g__Chloroplast'; });
  special.mitochondria.forEach((i) => { lineages[i] = 'd__Bacteria;p__Proteobacteria;c__Alphaproteobacteria;o__Rickettsiales;f__Mitochondria;g__Mitochondria'; });
  special.eukaryote.forEach((i) => { lineages[i] = 'd__Eukaryota;p__Ascomycota;c__Sordariomycetes'; });
  special.unassigned.forEach((i) => { lineages[i] = 'Unassigned'; });
  const isSpecial = new Set(Object.values(special).flat());

  // media por taxón en las muestras: reparto log-normal; los especiales abundantes
  const depth = 6000;
  const base = taxa.map(() => Math.exp(-2 + 6 * rnd())); // de muy raros a muy abundantes, como en una tabla de ASV
  const tot = base.reduce((s, v) => s + v, 0);
  const plantedIdx = Array.from({ length: planted }, (_, k) => k * 3 + 1); // 1, 4, 7 ... (no son especiales)
  const Y = taxa.map(() => new Array(samples.length).fill(0));
  const crosstalk = new Set(Array.from({ length: 8 }, (_, k) => 40 + k * 5)); // taxones reales con 1-2 lecturas en un blanco

  taxa.forEach((_, i) => {
    const isPlanted = contaminated && plantedIdx.includes(i);
    const k = plantedIdx.indexOf(i);
    // contaminante: m_k entre 0,1 y 1,5 lecturas esperadas por cada 10 ng/µl, repartido en proporción 1/c
    const m = 0.1 * Math.pow(15, k / Math.max(1, planted - 1));
    const blankMu = 15 * Math.pow(20, k / Math.max(1, planted - 1));
    for (let j = 0; j < samples.length; j++) {
      if (isControl[j]) {
        if (isPlanted) Y[i][j] = poisson(rnd, blankMu);
        else if (crosstalk.has(i) && rnd() < 0.3) Y[i][j] = 1 + (rnd() < 0.3 ? 1 : 0);
        else if (isSpecial.has(i)) Y[i][j] = 0;
      } else {
        const mu = (depth * base[i]) / tot * (0.6 + 0.8 * rnd());
        const real = special.chloroplast.includes(i) || special.mitochondria.includes(i) ? mu * 4 : (special.unassigned.includes(i) || special.eukaryote.includes(i) ? mu * 0.5 : mu);
        const contam = isPlanted ? m * (cMed / conc[j]) : 0;
        Y[i][j] = poisson(rnd, (isPlanted ? contam : real));
      }
    }
  });

  const planted_ = contaminated ? plantedIdx.map((i) => taxa[i]) : [];
  const metaHeaders = ['SampleID', 'tipo', 'tratamiento', 'adn_ng_ul'];
  const metaRows = samples.map((s, j) => ({
    SampleID: s, tipo: isControl[j] ? 'blanco' : 'muestra',
    tratamiento: isControl[j] ? 'blanco' : (j % 2 ? 'tratado' : 'control'),
    adn_ng_ul: String(conc[j]),
  }));
  return {
    taxa, lineages, samples, Y, isControl, conc, planted: planted_, metaHeaders, metaRows,
    taxonomy: { headers: ['Feature ID', 'Taxon', 'Confidence'], rows: taxa.map((id, i) => ({ 'Feature ID': id, Taxon: lineages[i], Confidence: '0.99' })) },
  };
}
