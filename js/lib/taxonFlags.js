// Clasifica un taxón por su linaje: cloroplasto, mitocondria, eucariota o sin
// asignar. Compara el rango y el nombre completos (nada de subcadenas): un
// género «Mitomyces» o «Chloroplastida_x» no cae. Pura, sin DOM.
//
// Linajes que entiende: SILVA de QIIME2 (`d__…;o__Chloroplast`, `f__Mitochondria`,
// también `D_3__Chloroplast`), Greengenes (`c__Chloroplast`, `f__mitochondria`).

const RANK_BY_D = ['d', 'p', 'c', 'o', 'f', 'g', 's'];

/** «d__Bacteria; p__X» → [{ rank:'d', name:'Bacteria' }, …]. Las partes sin prefijo de rango llevan rank ''. */
export function parseLineage(s) {
  return String(s ?? '').split(';').map((p) => p.trim()).filter((p) => p && !/^_+$/.test(p) && !/^(?:[A-Za-z]|D_\d+)__\s*$/.test(p)).map((p) => {
    const m = /^(?:([A-Za-z])|D_(\d+))__(.*)$/.exec(p);
    if (!m) return { rank: '', name: p };
    return { rank: m[1] ? m[1].toLowerCase() : (RANK_BY_D[Number(m[2])] || ''), name: m[3].trim() };
  });
}

const is = (part, ranks, name) => ranks.includes(part.rank) && part.name.toLowerCase() === name;

/** @returns {'chloroplast'|'mitochondria'|'eukaryote'|'unassigned'|null} */
export function classifyLineage(lineage) {
  const parts = parseLineage(lineage);
  if (!parts.length) return 'unassigned';
  if (parts.some((p) => is(p, ['o', 'c'], 'chloroplast'))) return 'chloroplast';
  if (parts.some((p) => is(p, ['f'], 'mitochondria'))) return 'mitochondria';
  if (is(parts[0], ['d', 'k'], 'eukaryota')) return 'eukaryote';
  if (parts[0].name.toLowerCase() === 'unassigned') return 'unassigned';
  if (parts.length === 1 && ['d', 'k'].includes(parts[0].rank)) return 'unassigned';
  return null;
}

export const FLAG_ORDER = ['chloroplast', 'mitochondria', 'eukaryote', 'unassigned'];

/**
 * Un linaje por taxón: el de `state.taxonomy` si el id está ahí; si no, el propio nombre.
 * @param {string[]} taxa
 * @param {{ headers:string[], rows:object[] }|null} taxonomy
 * @returns {Array<'chloroplast'|'mitochondria'|'eukaryote'|'unassigned'|null>}
 */
export function flagTaxa(taxa, taxonomy) {
  let byId = null;
  if (taxonomy && taxonomy.headers && taxonomy.rows) {
    const norm = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
    const idCol = taxonomy.headers[0];
    const txCol = taxonomy.headers.find((h) => ['taxon', 'taxonomy'].includes(norm(h)));
    if (txCol) byId = new Map(taxonomy.rows.map((r) => [String(r[idCol]).trim(), String(r[txCol] ?? '')]));
  }
  return taxa.map((id) => classifyLineage(byId && byId.has(id) ? byId.get(id) : id));
}
