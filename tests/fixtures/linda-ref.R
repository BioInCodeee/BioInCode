# Genera tests/fixtures/linda-ref.json: lo que devuelve el paquete LinDA de R
# (Zhou et al. 2022, https://github.com/zhouhj1994/LinDA, versión 0.2.0) con los
# conteos de datos-ejemplo/. La app no usa este paquete: solo se compara.
#
#   R_LIBS=<biblioteca con LinDA y jsonlite> Rscript tests/fixtures/linda-ref.R
#
# Se guarda uno de cada 5 taxones para que el archivo sea pequeño.
suppressWarnings(suppressPackageStartupMessages(library(LinDA)))
cnt <- read.csv("datos-ejemplo/venn/genero_conteos_absolutos.csv", check.names = FALSE, row.names = 1)
meta <- read.delim("datos-ejemplo/metadatos/sample-metadata.tsv", check.names = FALSE, stringsAsFactors = FALSE)
meta <- meta[meta[[1]] != "#q2:types", ]
rownames(meta) <- meta[[1]]
Y <- round(as.matrix(cnt)); meta <- meta[colnames(Y), ]
meta$dias <- as.numeric(meta$tiempo_dias)

caso <- function(nombre, muestras, grupos, ref, covar = NULL, bloque = NULL, sesgo_profundidad = NULL) {
  y <- Y[, muestras]
  if (!is.null(sesgo_profundidad)) { # fuerza la vía de imputación
    b <- meta[muestras, "grupo"] == sesgo_profundidad
    y[, b] <- floor(y[, b] / 6)
  }
  z <- data.frame(g = factor(meta[muestras, "grupo"], levels = c(ref, setdiff(grupos, ref))), row.names = muestras)
  f <- "~ g"
  if (!is.null(covar)) { z$x <- covar; f <- paste(f, "+ x") }
  if (!is.null(bloque)) { z$b <- factor(bloque); f <- paste(f, "+ b") }
  msg <- capture.output(r <- suppressWarnings(linda(y, z, f, prev.cut = 0.1)))
  k <- length(grupos) - 1
  L <- matrix(0, k, nrow(r$wald$beta)); for (i in 1:k) L[i, i + 1] <- 1
  w <- suppressWarnings(linda.wald.test(r, L, "LM"))
  i <- seq(1, nrow(r$output[[1]]), by = 5)
  list(nombre = nombre, muestras = muestras, ref = ref, niveles = levels(z$g), covar = covar, bloque = bloque,
    dividir6 = sesgo_profundidad, imputa = any(grepl("Imputation", msg)), taxones = rownames(r$output[[1]])[i],
    total = nrow(r$output[[1]]), sesgo = unname(r$bias[1:k]), gl = r$output[[1]]$df[1],
    lfc = lapply(r$output[1:k], function(o) o$log2FoldChange[i]), ee = lapply(r$output[1:k], function(o) o$lfcSE[i]),
    p = lapply(r$output[1:k], function(o) o$pvalue[i]), q = lapply(r$output[1:k], function(o) o$padj[i]),
    F = w$Fstat[i], pF = w$pvalue[i])
}
de <- function(g) rownames(meta)[meta$grupo %in% g]
set.seed(1)
m2 <- de(c("Control", "Grupo B", "Grupo D", "Grupo N")); g4 <- c("Control", "Grupo B", "Grupo D", "Grupo N")
casos <- list(
  caso("dos grupos con pseudoconteo", de(c("Grupo I", "Grupo J")), c("Grupo I", "Grupo J"), "Grupo J"),
  caso("dos grupos", de(c("Grupo D", "Grupo N")), c("Grupo D", "Grupo N"), "Grupo N"),
  caso("dos grupos con imputación", de(c("Grupo D", "Grupo N")), c("Grupo D", "Grupo N"), "Grupo N", sesgo_profundidad = "Grupo D"),
  caso("cuatro grupos", m2, g4, "Grupo N"),
  caso("covariable numérica", m2, g4, "Control", covar = round(rnorm(length(m2), 7, 1), 2)),
  caso("bloque", m2, g4, "Grupo N", bloque = sub(".*-", "R", m2)),
  caso("todos los grupos", rownames(meta), unique(meta$grupo), "Control")
)
for (k in casos) cat(k$nombre, "| imputa:", k$imputa, "| taxones:", k$total, "| gl:", k$gl, "| sesgo:", signif(k$sesgo, 4), "\n")
writeLines(jsonlite::toJSON(casos, digits = NA, auto_unbox = TRUE, null = "null"), "tests/fixtures/linda-ref.json")
