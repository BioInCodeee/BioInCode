// js/lib/decontam.js contra decontam 1.28 de R: valores guardados en
// tests/fixtures/decontam-ref.json (se regeneran con decontam-ref.R), 200 tablas
// 2×2 aleatorias contra isContaminantPrevalence en vivo si hay R, la tabla
// completa contra isContaminant, y la prueba de barajado (controles al azar)
// y de sensibilidad con los 12 contaminantes plantados.
//
//   node tests/stats/decontam.mjs

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { APP_ROOT, hasR, hasRPackage, tmp, done } from './_shared.mjs';
import { rJson } from '../lib/env.mjs';

// R corre scripts largos desde un archivo (-e se corta)
const rFile = (script) => {
  const out = execFileSync('Rscript', [tmp('decontam.R', script)], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  return JSON.parse(out.slice(Math.min(...['{', '['].map((c) => { const i = out.indexOf(c); return i < 0 ? Infinity : i; }))));
};

const { prevalenceScore, frequencyScore, contaminants, shuffleBaseline, detectionLimit } = await import(APP_ROOT + '/js/lib/decontam.js');
const { controlsExample } = await import(APP_ROOT + '/js/lib/controlsExample.js');

let ok = true;
const check = (name, cond, extra = '') => { console.log((cond ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  ' + extra : '')); if (!cond) ok = false; };
const sci = (v) => v.toExponential(2);
const same = (js, r) => (Number.isNaN(js) && (r === null || r === 'NA')) || (typeof r === 'number' && !Number.isNaN(js) && Math.abs(js - r) <= Math.max(1e-9 * Math.abs(r), 1e-15));
const live = hasR() && hasRPackage('decontam');

console.log('--- 1. Prevalencia: tablas 2×2 contra R (GOLDEN) ---');
const ref = JSON.parse(readFileSync(join(APP_ROOT, 'tests/fixtures/decontam-ref.json'), 'utf8'));
let bad = [];
for (const c of ref.prevalencia) { const js = prevalenceScore(...c.tabla); if (!same(js, c.p)) bad.push(c.tabla.join(',') + ' js=' + js + ' R=' + c.p); }
check(ref.prevalencia.length + ' tablas (chi-cuadrado, Fisher mid-p, todas, una, NA)', bad.length === 0, bad.join(' | '));

console.log('--- 2. Frecuencia contra R (GOLDEN) ---');
for (const [k, c] of ref.frecuencia.entries()) {
  const js = frequencyScore(c.freq, c.conc);
  check('caso ' + (k + 1) + ' (n = ' + c.freq.length + ')', same(js, c.p), 'JS ' + js + ' R ' + c.p);
}

console.log('--- 3. 200 tablas 2×2 aleatorias contra R en vivo (tolerancia 1e-9 relativa o 1e-15 absoluta: el mid-p de R pierde precisión por debajo de 1e-15) ---');
if (!live) console.log('  (sin R o sin decontam: omitido)');
else {
  const r = rJson(`suppressMessages(library(decontam)); set.seed(7)
rr <- t(sapply(1:200, function(i){ n1 <- sample(2:60,1); n2 <- sample(5:200,1); c(rbinom(1,n1,runif(1)), n1, rbinom(1,n2,runif(1)), n2)}))
p <- apply(rr, 1, function(x){ a<-x[1]; b<-x[2]-a; c<-x[3]; d<-x[4]-c
  neg <- c(rep(TRUE,a+b), rep(FALSE,c+d)); f <- c(rep(1,a),rep(0,b),rep(1,c),rep(0,d))
  suppressWarnings(decontam:::isContaminantPrevalence(f, neg)) })
cat(jsonlite::toJSON(list(t=rr, p=p), digits=NA, na="string"))`);
  const worst = []; let nNA = 0, nFisher = 0;
  r.t.forEach((x, i) => {
    const [a, n1, c, n2] = x; const js = prevalenceScore(a, n1 - a, c, n2 - c);
    const rp = Array.isArray(r.p[i]) ? r.p[i][0] : r.p[i];
    if (rp === 'NA') nNA++;
    const pp = (a + c) / (n1 + n2); if ([n1 * pp, n1 * (1 - pp), n2 * pp, n2 * (1 - pp)].some((e) => e < 5)) nFisher++;
    if (!same(js, rp)) worst.push(x.join(',') + ' js=' + js + ' R=' + rp);
  });
  check('200 tablas iguales a 1e-9 (rama Fisher: ' + nFisher + ', NA: ' + nNA + ')', worst.length === 0, worst.slice(0, 3).join(' | '));
}

console.log('--- 4. Tabla completa contra decontam::isContaminant ---');
const ex = controlsExample();
const toR = (Y) => 'matrix(c(' + Y.flat().join(',') + '), nrow=' + Y.length + ', byrow=TRUE)';
if (!live) console.log('  (sin R: omitido)');
else {
  for (const method of ['prevalence', 'frequency']) {
    const res = contaminants({ Y: ex.Y, samples: ex.samples, isControl: ex.isControl, conc: ex.conc, method, threshold: 0.1 });
    const nonCtl = method === 'frequency';
    const r = rFile(`suppressMessages(library(decontam))
Y <- ${toR(ex.Y)}; neg <- c(${ex.isControl.map((v) => (v ? 'TRUE' : 'FALSE')).join(',')}); conc <- c(${ex.conc.join(',')})
S <- t(Y); ${nonCtl ? 'S <- S[!neg, ]; conc <- conc[!neg]; neg <- neg[!neg]' : ''}
d <- suppressWarnings(isContaminant(S, method="${method}", ${nonCtl ? 'conc=conc' : 'neg=neg'}, threshold=0.1, detailed=TRUE))
p <- d$p; p[is.na(p)] <- -1
cat(jsonlite::toJSON(list(p=p, c=d$contaminant), digits=NA))`);
    const pr = r.p.map((v) => (v === -1 ? NaN : v));
    const eq = pr.every((v, i) => (Number.isNaN(v) ? Number.isNaN(res.score[i]) : same(res.score[i], v)));
    const flagsEq = r.c.every((v, i) => v === res.flagged[i]);
    check(method + ': ' + ex.taxa.length + ' taxones, puntuaciones y marcados idénticos a isContaminant', eq && flagsEq, 'marcados ' + res.flagged.filter(Boolean).length);
  }
}

console.log('--- 5. Muestras sin lecturas: se quitan como en el paquete ---');
{
  const Y = [[5, 0, 0, 3, 0], [4, 0, 1, 0, 2], [0, 0, 0, 1, 1]];
  const r = contaminants({ Y, samples: ['b1', 'b2', 'm1', 'm2', 'm3'], isControl: [true, true, false, false, false], threshold: 0.1 });
  check('b2 (0 lecturas) sale y no cuenta como control', r.ok && r.dropped.join() === 'b2' && r.nControls === 1);
}

console.log('--- 6. Límite de detección contra R ---');
{
  const pairs = [[6, 24], [3, 24], [2, 24], [10, 24], [1, 24], [6, 60], [4, 12]];
  const rLimit = live ? rFile(`suppressMessages(library(decontam))
pr <- function(a,b,c,d){ neg <- c(rep(TRUE,a+b), rep(FALSE,c+d)); f <- c(rep(1,a),rep(0,b),rep(1,c),rep(0,d)); suppressWarnings(decontam:::isContaminantPrevalence(f, neg)) }
cat(jsonlite::toJSON(sapply(list(${pairs.map((q) => 'c(' + q + ')').join(',')}), function(q){ x <- 0:q[2]; p <- sapply(x, function(v) pr(q[1],0,v,q[2]-v)); ok <- which(!is.na(p) & p < 0.1); if (length(ok)) x[max(ok)] else -1 })))`) : null;
  pairs.forEach(([k, n], i) => {
    const js = detectionLimit(k, n, 0.1);
    // con 1 control el mid-p vale exactamente m/(2N) y a m = 5, N = 25 cae justo en 0,1: ahí decide el ruido de coma flotante de R
    const tie = rLimit && rLimit[i] !== js && Math.abs(prevalenceScore(k, 0, rLimit[i], n - rLimit[i]) - 0.1) < 1e-12;
    check(k + ' controles y ' + n + ' muestras: límite ' + js, rLimit ? rLimit[i] === js || tie : true, rLimit ? 'R ' + rLimit[i] + (tie ? ' (empate exacto con el umbral)' : '') : '(sin R)');
  });
}

console.log('--- 7. Barajado: controles al azar (200 barajados, semilla 42) ---');
// tabla nula: los 12 plantados dejan de serlo, el resto es idéntico
const nul = controlsExample({ contaminated: false });
const nulls = {};
for (const th of [0.1, 0.5]) {
  const a = shuffleBaseline({ Y: ex.Y, samples: ex.samples, isControl: ex.isControl, threshold: th });
  const b = shuffleBaseline({ Y: nul.Y, samples: nul.samples, isControl: nul.isControl, threshold: th });
  nulls[th] = { a, b };
  console.log(`  umbral ${th}: ejemplo con contaminantes  media ${a.mean.toFixed(2)} de ${a.nTaxa} taxones (${(100 * a.mean / a.nTaxa).toFixed(1)} %), min ${a.min}, max ${a.max}, barajados con alguno ${a.anyPct.toFixed(0)} %`);
  console.log(`  umbral ${th}: tabla sin contaminantes   media ${b.mean.toFixed(2)} de ${b.nTaxa} taxones (${(100 * b.mean / b.nTaxa).toFixed(1)} %), min ${b.min}, max ${b.max}, barajados con alguno ${b.anyPct.toFixed(0)} %`);
}
check('umbral 0,1: con controles al azar se marca menos del 10 % de los taxones (tabla sin contaminantes)', 100 * nulls[0.1].b.mean / nulls[0.1].b.nTaxa < 10);
const real = contaminants({ Y: ex.Y, samples: ex.samples, isControl: ex.isControl, threshold: 0.1 });
check('con los controles de verdad se marcan más que al azar', real.flagged.filter(Boolean).length > nulls[0.1].a.mean, real.flagged.filter(Boolean).length + ' marcados vs ' + nulls[0.1].a.mean.toFixed(2));

console.log('--- 8. Sensibilidad: 12 contaminantes plantados con 2, 3, 6 y 10 controles (24 muestras) ---');
for (const nc of [2, 3, 6, 10]) {
  const e = controlsExample({ nControls: nc });
  const r = contaminants({ Y: e.Y, samples: e.samples, isControl: e.isControl, threshold: 0.1 });
  const hit = e.planted.filter((id) => r.flagged[e.taxa.indexOf(id)]).length;
  const fp = r.flagged.filter((v, i) => v && !e.planted.includes(e.taxa[i])).length;
  const b = shuffleBaseline({ Y: e.Y, samples: e.samples, isControl: e.isControl, threshold: 0.1 });
  const lim = detectionLimit(nc, 24, 0.1);
  console.log(`  ${String(nc).padStart(2)} controles: plantados marcados ${hit}/12, otros marcados ${fp}, azar ${b.mean.toFixed(2)}, límite de detección ${lim} muestras`);
}

done('decontam', ok);
