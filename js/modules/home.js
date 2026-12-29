import { state, subscribe } from '../state.js';
import { t } from '../lib/i18n.js';
import { getProfileName } from '../lib/profile.js';
import { slotFilled, GROUPS } from './shell.js';
import { healthBannerEl } from '../lib/healthBanner.js';
import { escapeHtml } from '../lib/dom.js';
import { moduleThumb } from '../lib/moduleThumbs.js';
import { loadRealCommunityData } from '../lib/exampleData.js';

// La portada tiene UNA tarea: que quien entra sepa qué hacer a continuación.
// Antes mostraba de golpe el estado de 8 huecos de datos y 15 módulos en 5
// grupos abiertos — en un móvil, varias pantallas de scroll antes de poder
// hacer nada. Ahora todo lo que no es la acción principal está plegado en
// <details> nativos: se ve el resumen en una línea y se abre lo que interese.
//
// Se usan <details>/<summary> del navegador a propósito, y no un plegable
// propio: traen la accesibilidad por teclado y el estado abierto/cerrado
// gratis, y funcionan aunque falle el JavaScript.

// route = fragmento de ruta; qKey = pregunta en lenguaje llano (texto principal);
// nameKey/descKey = rótulo y descripción técnicos (secundarios); glos = id del
// término de glosario más relevante (#/glosario?t=<glos>); group = misma
// sección que en la navegación principal (shell.js GROUPS) — la rejilla usa
// las mismas cabeceras/orden, así que no se repite ni se puede desincronizar.
const MODULES_INFO = [
  { route: 'qc', thumb: 'qc', qKey: 'home.q.qc', nameKey: 'nav.qc', descKey: 'modules.qc.desc', glos: 'qc', group: 'data' },
  { route: 'controles', thumb: 'controles', qKey: 'home.q.controles', nameKey: 'nav.controles', descKey: 'modules.controles.desc', glos: 'decontam', group: 'data' },
  { route: 'barplots', thumb: 'barplots', qKey: 'home.q.barplots', nameKey: 'nav.barplots', descKey: 'modules.barplots.desc', glos: 'relAbund', group: 'composition' },
  { route: 'alfa', thumb: 'alfa', qKey: 'home.q.alfa', nameKey: 'nav.alpha', descKey: 'modules.alpha.desc', glos: 'alphaDiv', group: 'composition' },
  { route: 'beta', thumb: 'beta', qKey: 'home.q.beta', nameKey: 'nav.beta', descKey: 'modules.beta.desc', glos: 'betaDiv', group: 'composition' },
  { route: 'arbolcalor', thumb: 'arbolcalor', qKey: 'home.q.arbolcalor', nameKey: 'nav.arbolcalor', descKey: 'modules.arbolcalor.desc', glos: 'relAbund', group: 'composition' },
  { route: 'temporal', thumb: 'temporal', qKey: 'home.q.temporal', nameKey: 'nav.temporal', descKey: 'modules.temporal.desc', glos: 'alphaDiv', group: 'composition' },
  { route: 'venn', thumb: 'venn', qKey: 'home.q.venn', nameKey: 'nav.venn', descKey: 'modules.venn.desc', glos: 'venn', group: 'composition' },
  { route: 'correlograma', thumb: 'correlograma', qKey: 'home.q.correlograma', nameKey: 'nav.correlograma', descKey: 'modules.correlograma.desc', glos: 'correlation', group: 'composition' },
  { route: 'diferencial', thumb: 'diferencial', qKey: 'home.q.diferencial', nameKey: 'nav.differential', descKey: 'modules.differential.desc', glos: 'diffAbund', group: 'stats' },
  { route: 'funcional', thumb: 'funcional', qKey: 'home.q.funcional', nameKey: 'nav.funcional', descKey: 'modules.funcional.desc', glos: 'kegg', group: 'stats' },
  { route: 'inferencia', thumb: 'inferencia', qKey: 'home.q.inferencia', nameKey: 'nav.inference', descKey: 'modules.inferencia.desc', glos: 'kegg', group: 'stats' },
  { route: 'recuentos', thumb: 'recuentos', qKey: 'home.q.recuentos', nameKey: 'nav.recuentos', descKey: 'modules.recuentos.desc', glos: 'sdvsse', group: 'counts' },
  { route: 'recuentos?tab=foto', thumb: 'placa', qKey: 'home.q.placa', nameKey: 'recuentos.sectionPhoto', descKey: 'modules.placa.desc', glos: 'sdvsse', group: 'counts' },
  { route: 'primers', thumb: 'primers', qKey: 'home.q.primers', nameKey: 'nav.primers', descKey: 'modules.primers.desc', glos: 'primerTm', group: 'primers' },
  { route: 'arbol', thumb: 'arbol', qKey: 'home.q.arbol', nameKey: 'nav.arbol', descKey: 'modules.arbol.desc', glos: 'neighborJoiningTerm', group: 'primers' },
  { route: 'sanger', thumb: 'sanger', qKey: 'home.q.sanger', nameKey: 'nav.sanger', descKey: 'modules.sanger.desc', glos: 'sangerConsensusTerm', group: 'primers' },
];

const MORE_LINKS = [
  { route: 'recuentos?tab=calc', navKey: 'nav.ufc' },
  { route: 'informe', navKey: 'nav.informe' },
  { route: 'recursos', navKey: 'nav.recursos' },
  { route: 'glosario', navKey: 'nav.glosario' },
  { route: 'validacion', navKey: 'nav.validacion' },
];

const SLOT_ROWS = [
  ['slots.metadata', () => !!state.metadata],
  ['slots.taxonomy', () => !!state.taxonomy],
  ['slots.taxaBarplot', () => !!state.taxaBarplot],
  ['slots.taxaCounts', () => !!state.taxaCounts],
  ['slots.alpha', () => !!state.alphaDiversity],
  ['slots.beta', () => !!state.betaDiversity],
  ['slots.differential', () => !!state.differentialAbundance],
  ['slots.fastq', () => Array.isArray(state.sequenceQC) && state.sequenceQC.length > 0],
];

// Pasteles de las tarjetas de análisis (fondo, trazo). Ciclan por orden.
const TILE_COLORS = [
  ['#d1fae5', '#047857'], ['#ede9fe', '#6d28d9'], ['#ffedd5', '#c2410c'],
  ['#fee2e2', '#b91c1c'], ['#dbeafe', '#1d4ed8'], ['#fef9c3', '#a16207'],
];

const hasAnyData = () => !!(state.metadata || state.taxonomy || state.taxaBarplot || state.alphaDiversity ||
  state.betaDiversity || state.differentialAbundance || state.taxaCounts ||
  (Array.isArray(state.sequenceQC) && state.sequenceQC.length > 0) ||
  (Array.isArray(state.microbialCounts) && state.microbialCounts.length > 0));

export function render(container) {
  let filter = 'all'; // 'all' o un id de sección (GROUPS)

  function paint() {
    container.innerHTML = '';
    const anyData = hasAnyData();

    // ---- titular: lo principal de la portada ----
    const hero = document.createElement('header');
    hero.className = 'bc-hero';
    const who = getProfileName();
    hero.innerHTML =
      (who ? '<p class="bc-hello">' + t('shell.greeting', { name: escapeHtml(who) }) + '</p>' : '') +
      '<h1>' + t('home.heroTitleA') + ' <mark>' + t('home.heroTitleB') + '</mark></h1>' +
      '<p class="bc-hero-sub">' + t('home.heroSub') + '</p>';
    const actions = document.createElement('div');
    actions.className = 'bc-hero-actions';
    const go = document.createElement('a');
    go.href = '#/cargar';
    go.className = 'ql-btn ql-btn-primary bc-btn-lg';
    go.textContent = anyData ? t('home.ctaBtnMore') : t('home.heroCta');
    actions.appendChild(go);
    if (!anyData) {
      const ex = document.createElement('button');
      ex.type = 'button';
      ex.className = 'ql-btn bc-btn-lg';
      ex.textContent = t('home.heroExample');
      ex.addEventListener('click', async () => {
        ex.disabled = true;
        ex.textContent = t('home.heroExampleBusy');
        try {
          await loadRealCommunityData();
          // llevar directamente a una figura: la primera impresión es el resultado
          location.hash = '#/barplots';
        } catch (e) { ex.disabled = false; ex.textContent = t('home.heroExample'); }
      });
      actions.appendChild(ex);
    }
    hero.appendChild(actions);
    container.appendChild(hero);

    const stack = document.createElement('div');
    stack.className = 'ql-stack';

    // ---- cuatro pasos: el actual sale de los datos cargados ----
    const cur = anyData ? 2 : 0; // 0 Carga · 1 Revisa · 2 Analiza · 3 Comparte
    const STEPS = [
      ['home.stepLoadT', 'home.stepLoadD', '#/cargar'],
      ['home.stepCheckT', 'home.stepCheckD', null],
      ['home.stepRunT', 'home.stepRunD', null],
      ['home.stepShareT', 'home.stepShareD', '#/informe'],
    ];
    const steps = document.createElement('ol');
    steps.className = 'bc-steps';
    STEPS.forEach(([tk, dk, href], i) => {
      const li = document.createElement('li');
      li.className = 'bc-step' + (i === cur ? ' is-current' : '') + (i < cur ? ' is-done' : '');
      li.style.setProperty('--i', i);
      const inner = (i < cur ? '✓' : String(i + 1));
      const body = '<span class="bc-step-n">' + inner + '</span><h3>' + t(tk) + '</h3><p>' + t(dk) + '</p>';
      if (href) li.innerHTML = '<a href="' + href + '">' + body + '</a>';
      else li.innerHTML = '<div>' + body + '</div>';
      steps.appendChild(li);
    });
    stack.appendChild(steps);

    // panel de estado (semáforo) — solo si ya hay algo cargado
    const banner = healthBannerEl({ compact: true, link: true, hideWhenEmpty: true });
    if (banner) stack.appendChild(banner);

    // ---- ¿Qué quieres saber? ----
    const ask = document.createElement('section');
    ask.className = 'bc-ask';
    ask.innerHTML = '<h2>' + t('home.askTitle') + '</h2><p class="bc-ask-sub">' + t('home.askSub') + '</p>';

    const chips = document.createElement('div');
    chips.className = 'bc-chips';
    chips.setAttribute('role', 'group');
    [{ id: 'all', label: t('home.filterAll') }, ...GROUPS.filter((g) => MODULES_INFO.some((m) => m.group === g.id))
      .map((g) => ({ id: g.id, label: t(g.titleKey) }))].forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'bc-chip' + (filter === c.id ? ' is-on' : '');
      b.setAttribute('aria-pressed', String(filter === c.id));
      b.textContent = c.label;
      b.addEventListener('click', () => { filter = c.id; paint(); });
      chips.appendChild(b);
    });
    ask.appendChild(chips);

    const grid = document.createElement('div');
    grid.className = 'bc-grid';
    MODULES_INFO.filter((m) => filter === 'all' || m.group === filter).forEach((m, i) => {
      const has = slotFilled(m.route.split('?')[0]);
      const [bg, fg] = TILE_COLORS[i % TILE_COLORS.length];
      const card = document.createElement('a');
      card.href = '#/' + m.route;
      card.className = 'bc-card' + (has ? ' has-data' : '');
      card.style.cssText = '--bg:' + bg + ';--fg:' + fg + ';--i:' + i;
      card.innerHTML =
        '<span class="bc-card-thumb">' + moduleThumb(m.thumb) + '</span>' +
        '<span class="bc-card-q">' + t(m.qKey) + '</span>' +
        '<span class="bc-card-name">' + t(m.nameKey) + '</span>' +
        '<span class="bc-card-status"><i aria-hidden="true"></i>' + t(has ? 'home.modHas' : 'home.modNo') + '</span>';
      grid.appendChild(card);
    });
    ask.appendChild(grid);

    const more = document.createElement('p');
    more.className = 'bc-more';
    more.innerHTML = t('home.moreLinks') + ' ' + MORE_LINKS
      .map((l) => '<a href="#/' + l.route + '">' + t(l.navKey) + '</a>')
      .join(' · ');
    ask.appendChild(more);
    stack.appendChild(ask);

    container.appendChild(stack);
  }
  paint();
  return subscribe(paint);
}
