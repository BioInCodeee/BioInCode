// pearson(x, y) y spearman(x, y) → {r, p, n} vs R.
//   · Pearson: cor.test(x, y, method = "pearson") (r y p exactos).
//   · Spearman con 10 muestras o más: Pearson sobre los rangos con el mismo p-valor t,
//     así que la referencia es cor.test(rank(x), rank(y), method = "pearson").
//   · Spearman con 9 o menos: p exacto por enumeración, también con empates. Sin
//     empates es el de cor.test(method = "spearman", exact = TRUE).
import { stats, verify, tmp, done } from './_shared.mjs';

const { pearson, spearman } = await stats();

const X1 = [2.1, 3.4, 1.0, 5.5, 4.2, 6.1, 2.9, 7.0, 3.3, 5.8];
const Y1 = [1.5, 2.0, 0.9, 4.1, 3.0, 5.5, 2.2, 6.8, 2.5, 4.9];
const X2 = [10, 8, 6, 4, 2, 1, 3, 5, 7, 9];
const Y2 = [1, 2, 3, 4, 5, 6, 5, 4, 3, 2];   // con empates → Spearman sobre rangos medios

// GOLDEN de R: [r, p] por caso
const P_GOLDEN = [
  0.97246383970168127, 2.4331458403103151e-06,   // Pearson X1,Y1
  -0.98644005041562111, 1.455210848294147e-07,    // Pearson X2,Y2
];
const S_GOLDEN = [
  0.96363636363636362, 7.3209748095298041e-06,   // Spearman X1,Y1
  -0.9878044218151566, 9.5371282240775195e-08,    // Spearman X2,Y2
];

const pJs = [pearson(X1, Y1), pearson(X2, Y2)].flatMap((o) => [o.r, o.p]);
const sJs = [spearman(X1, Y1), spearman(X2, Y2)].flatMap((o) => [o.r, o.p]);

let ok = true;
ok = verify({
  name: 'Pearson r, p',
  js: pJs, golden: P_GOLDEN, tol: 1e-9,
  rScript: () => {
    const f = tmp('corr-p.json', JSON.stringify([[X1, Y1], [X2, Y2]]));
    return `d <- jsonlite::fromJSON("${f}", simplifyVector = FALSE)
o <- unlist(lapply(d, function(e) { t <- cor.test(as.numeric(unlist(e[[1]])), as.numeric(unlist(e[[2]])), method = "pearson"); c(as.numeric(t$estimate), t$p.value) }))
cat(jsonlite::toJSON(o, digits = 17))`;
  },
}) && ok;

ok = verify({
  name: 'Spearman rho, p (Pearson sobre rangos)',
  js: sJs, golden: S_GOLDEN, tol: 1e-9,
  rScript: () => {
    const f = tmp('corr-s.json', JSON.stringify([[X1, Y1], [X2, Y2]]));
    return `d <- jsonlite::fromJSON("${f}", simplifyVector = FALSE)
o <- unlist(lapply(d, function(e) { x <- rank(as.numeric(unlist(e[[1]]))); y <- rank(as.numeric(unlist(e[[2]]))); t <- cor.test(x, y, method = "pearson"); c(as.numeric(t$estimate), t$p.value) }))
cat(jsonlite::toJSON(o, digits = 17))`;
  },
}) && ok;

// Pocas muestras: los ceros empatados son lo normal en una tabla de taxones
const SMALL = [
  [[1, 2, 3], [1, 3, 2]], [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5]], [[1, 2, 3, 4, 5], [1, 2, 3, 5, 4]],
  [[2, 5, 1, 6, 3, 4], [1, 6, 2, 5, 4, 3]], [[9, 2, 7, 4, 5, 6, 3, 8, 1], [8, 1, 9, 3, 6, 4, 2, 7, 5]],
  [[0, 0, 0, 0, 1], [0, 0, 0, 0, 2]], [[0, 0, 0, 1, 2, 3, 5], [0, 0, 1, 0, 4, 3, 6]], [[0, 0, 2, 1, 5, 3, 8, 0], [1, 0, 0, 2, 3, 6, 4, 0]],
];
// GOLDEN de R; los cinco primeros, sin empates, coinciden con cor.test(exact = TRUE)
const SMALL_GOLDEN = [1, 0.016666666666666666, 0.083333333333333329, 0.058333333333333334, 0.02549052028218695,
  0.20000000000000001, 0.047619047619047616, 0.04776785714285714];
ok = verify({
  name: 'Spearman p exacto con 9 muestras o menos',
  js: SMALL.map(([x, y]) => spearman(x, y).p), golden: SMALL_GOLDEN, tol: 1e-12,
  rScript: () => {
    const f = tmp('corr-exacto.json', JSON.stringify(SMALL));
    return `perms <- function(n) if (n == 1) matrix(1L) else { p <- perms(n - 1); do.call(rbind, lapply(seq_len(n), function(i) cbind(i, p + (p >= i)))) }
d <- jsonlite::fromJSON("${f}", simplifyVector = FALSE)
o <- vapply(d, function(e) { x <- as.numeric(unlist(e[[1]])); y <- as.numeric(unlist(e[[2]]))
  if (!anyDuplicated(x) && !anyDuplicated(y)) return(cor.test(x, y, method = "spearman", exact = TRUE)$p.value)
  rx <- rank(x); ry <- rank(y); m <- sum(rx) * sum(ry) / length(x)
  mean(abs(matrix(rx[perms(length(x))], ncol = length(x)) %*% ry - m) >= abs(sum(rx * ry) - m) - 1e-7) }, 0)
cat(jsonlite::toJSON(o, digits = 17))`;
  },
}) && ok;

const nOk = pearson(X1, Y1).n === 10 && spearman(X1, Y1).n === 10;
console.log('  n devuelto correcto:', nOk ? 'OK' : 'FALLA');

done('correlation', ok && nOk);
