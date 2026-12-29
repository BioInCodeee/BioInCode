# Regenera tests/fixtures/decontam-ref.json con decontam (R). Uso: Rscript tests/fixtures/decontam-ref.R
suppressMessages(library(decontam))
prev <- function(a, b, c, d) {
  neg <- c(rep(TRUE, a + b), rep(FALSE, c + d))
  freq <- c(rep(1, a), rep(0, b), rep(1, c), rep(0, d))
  suppressWarnings(decontam:::isContaminantPrevalence(freq, neg))
}
cs <- list(c(6,0,0,24),c(6,0,1,23),c(6,0,3,21),c(6,0,10,14),c(3,3,2,22),c(20,0,5,75),c(30,10,10,150),c(40,10,30,120),
  c(25,25,10,40),c(50,50,20,200),c(2,0,0,10),c(1,0,1,9),c(5,0,12,30),c(10,0,60,200),c(80,20,5,95),c(6,0,24,0),c(3,3,12,12),
  c(0,6,1,23),c(0,6,10,14),c(1,5,0,24),c(4,2,10,14),c(15,5,10,60),c(9,1,50,50),c(100,20,10,300),c(60,0,40,200),c(0,0,5,5),c(3,0,0,10))
prevalencia <- lapply(cs, function(x) list(tabla = x, p = prev(x[1], x[2], x[3], x[4])))
set.seed(11)
frecuencia <- lapply(1:6, function(k) {
  n <- c(8, 12, 20, 30, 50, 15)[k]
  conc <- round(exp(rnorm(n, 2, 0.8)), 3)
  f <- exp(-log(conc) * c(1, 0.8, 0.3, 0, 1, 0.5)[k] + rnorm(n, 0, 0.5)) / 100
  if (k == 6) f[3] <- 0
  list(freq = f, conc = conc, p = suppressWarnings(decontam:::isContaminantFrequency(f, conc)))
})
cat(jsonlite::toJSON(list(prevalencia = prevalencia, frecuencia = frecuencia), digits = NA, auto_unbox = TRUE, na = "string"),
    file = "tests/fixtures/decontam-ref.json")
