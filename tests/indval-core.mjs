// tests/indval-core.mjs — IndVal.g y microbioma núcleo (js/lib/indval.js,
// js/lib/core.js): casos a mano y cuánto se equivocan sin ningún efecto.
//
//   node tests/indval-core.mjs

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { relativeMatrix, indvalTest } = await import('../js/lib/indval.js');
const { coreAnalysis, coreGrid } = await import('../js/lib/core.js');
const { mulberry32 } = await import('../js/lib/groupBoxplot.js');

let failed = false;
const check = (name, ok, extra = '') => { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? '  ' + extra : '')); if (!ok) failed = true; };
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

console.log('Matriz de abundancia relativa');
{
  const table = { headers: ['index', 'x', 'y', 'Otros'], rows: [{ index: 'S1', x: 1, y: 1, Otros: 2 }, { index: 'S2', x: 0, y: 0, Otros: 0 }, { index: 'B', x: 4, y: 0, Otros: 0 }] };
  const m = relativeMatrix(table, { keep: (s) => s !== 'B', skip: (h) => h === 'Otros' });
  check('proporciones sobre el total, sin la muestra vacía, sin blancos y sin «Otros»', JSON.stringify([m.samples, m.taxa, m.rel]) === '[["S1"],["x","y"],[[0.25,0.25]]]', JSON.stringify(m));
  check('lecturas y si son conteos', m.totals[0] === 4 && m.isCounts === true);
}

console.log('IndVal.g');
{
  // taxón 0: solo en A y en todas; taxón 1: igual en los dos; taxón 2: en una muestra de 8
  const rel = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i < 4 ? 0.5 : 0, 0.5, i === 0 ? 0.01 : 0]);
  const groups = ['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B'];
  const r = indvalTest({ rel, groups, permutations: 999, minPrev: 0.2 });
  const t0 = r.rows.find((x) => x.taxon === 0), t1 = r.rows.find((x) => x.taxon === 1);
  check('indicador perfecto: A = 1, B = 1, √IndVal = 1, grupo A', near(t0.A, 1) && near(t0.B, 1) && near(t0.stat, 1) && t0.group === 'A');
  check('mismo reparto en los dos: A = 0,5, √IndVal = 0,707 y p = 1', near(t1.A, 0.5) && near(t1.stat, Math.SQRT1_2) && t1.p === 1);
  check('el filtro de prevalencia quita el de 1 muestra de 8', r.rows.length === 2 && r.nTaxa === 3);
  check('8 muestras 4+4: 70 repartos y p mínimo 2/70 (el reparto espejo da lo mismo)', r.arrangements === 70 && near(r.pMin, 2 / 70) && r.scheme === 'free', r.arrangements + ' ' + r.pMin);
  check('p del indicador perfecto cerca de 2/70', t0.p > 0.01 && t0.p < 0.05, String(t0.p));
  check('un solo grupo: error', indvalTest({ rel, groups: groups.map(() => 'A') }).error === 'libErr.twoGroups');
}
{
  const n = 32, rel = Array.from({ length: n }, (_, i) => [(i >> 2) % 2 ? 0.2 : 0.01 + 0.001 * i]);
  const groups = rel.map((_, i) => ((i >> 2) % 2 ? 'B' : 'A')), block = rel.map((_, i) => 'P' + (i >> 2));
  const b = indvalTest({ rel, groups, block, permutations: 999 });
  check('grupo constante en cada pila: pilas enteras, 70 repartos, p mínimo 2/70', b.scheme === 'between' && b.arrangements === 70 && near(b.pMin, 2 / 70), JSON.stringify([b.scheme, b.arrangements, b.pMin]));
  const w = indvalTest({ rel, groups: rel.map((_, i) => (i % 2 ? 'B' : 'A')), block, permutations: 99 });
  check('grupo que varía dentro de la pila: se baraja dentro (6^8 repartos)', w.scheme === 'within' && w.arrangements === 6 ** 8 && near(w.pMin, 2 / 6 ** 8), JSON.stringify([w.scheme, w.arrangements, w.pMin]));
  const bad = indvalTest({ rel, groups: rel.map((_, i) => (i < 4 ? 'A' : 'B')), block });
  check('un grupo con una sola pila: error', bad.error === 'permErr.blockReplicates', bad.error);
}

console.log('Sin ningún efecto');
{
  const rnd = mulberry32(175);
  const g = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const N = 100, T = 40;
  const sim = (pileSd) => {
    const base = Array.from({ length: T }, () => 0.5 + rnd() * 2);
    const pe = Array.from({ length: 8 }, () => base.map(() => pileSd * g()));
    return Array.from({ length: 32 }, (_, i) => base.map((b, j) => (rnd() < 0.2 ? 0 : Math.exp(b + pe[i >> 2][j] + 0.5 * g()))));
  };
  const groups = Array.from({ length: 32 }, (_, i) => ((i >> 2) % 2 ? 'B' : 'A')), block = groups.map((_, i) => 'P' + (i >> 2));
  let free = 0, freeQ = 0, each = 0, whole = 0, total = 0, wholeQ = 0;
  for (let r = 0; r < N; r++) {
    const iid = indvalTest({ rel: sim(0), groups, permutations: 199, seed: r });
    free += iid.rows.filter((x) => x.p <= 0.05).length; freeQ += iid.rows.filter((x) => x.q < 0.05).length;
    const x = sim(1);
    each += indvalTest({ rel: x, groups, permutations: 199, seed: r }).rows.filter((y) => y.p <= 0.05).length;
    const w = indvalTest({ rel: x, groups, block, permutations: 199, seed: r });
    whole += w.rows.filter((y) => y.p <= 0.05).length; wholeQ += w.rows.filter((y) => y.q < 0.05).length;
    total += w.rows.length;
  }
  const pc = (v) => (100 * v / total).toFixed(1) + ' %';
  check('muestras independientes: p ≤ 0,05 en 7 % o menos', free / total <= 0.07, pc(free));
  check('muestras independientes: menos de 1 taxón con q < 0,05 por análisis', freeQ / N < 1, (freeQ / N).toFixed(2));
  check('con efecto de pila, permutar muestras: p ≤ 0,05 en más del 10 %', each / total > 0.1, pc(each));
  check('con efecto de pila, permutar pilas enteras: 7 % o menos', whole / total <= 0.07, pc(whole));
  check('con efecto de pila y pilas enteras: menos de 1 taxón con q < 0,05', wholeQ / N < 1, (wholeQ / N).toFixed(2));
}

console.log('Microbioma núcleo');
{
  // P1 tiene 6 muestras y P2, P3 una: el taxón 0 está solo en P1
  const rel = [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0, 1], [0, 1]];
  const units = ['P1', 'P1', 'P1', 'P1', 'P1', 'P1', 'P2', 'P3'];
  const groups = ['A', 'A', 'A', 'A', 'A', 'A', 'A', 'B'];
  const by = coreAnalysis({ rel, groups, detection: 0.001, prevalence: 0.7 });
  const un = coreAnalysis({ rel, groups, units, detection: 0.001, prevalence: 0.7 });
  check('por muestra el taxón 0 es núcleo (6 de 8)', by.n === 8 && JSON.stringify(by.core) === '[0,1]' && near(by.prevalence[0], 0.75));
  check('por unidad deja de serlo (1 de 3)', un.n === 3 && JSON.stringify(un.core) === '[1]' && near(un.prevalence[0], 1 / 3), JSON.stringify(un.prevalence));
  check('núcleo por grupo (A: P1 y P2)', JSON.stringify(un.groups.map((g) => [g.name, g.n, g.core])) === '[["A",2,[1]],["B",1,[1]]]', JSON.stringify(un.groups));
  check('la detección es estricta (>)', coreAnalysis({ rel: [[0.1, 0.9]], detection: 0.1, prevalence: 1 }).core.join() === '1');
  check('prevalencia exacta cuenta (4 de 5 con 80 %)', coreAnalysis({ rel: [[1], [1], [1], [1], [0]], detection: 0, prevalence: 0.8 }).core.length === 1);
  const grid = coreGrid(by.matrix, [0, 0.6], [0.5, 1]);
  check('rejilla prevalencia × detección', JSON.stringify(grid) === '[[2,0],[1,0]]', JSON.stringify(grid));
}

console.log('\nRESULTADO: ' + (failed ? 'FAIL' : 'PASS'));
process.exit(failed ? 1 : 0);
