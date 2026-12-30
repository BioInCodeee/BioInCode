# dbRDA y test de la RDA: plan de implementación

> **Para quien ejecute:** usar superpowers:executing-plans (o subagent-driven-development). Casillas `- [ ]`.

**Goal:** dbRDA en la pestaña restringida de beta y test de permutaciones (global y marginal, con bloques) para RDA y dbRDA.

**Architecture:** el test es una función nueva en `permanovaModel.js` sobre una matriz de distancias (la RDA le pasa las euclídeas de su Y). La ordenación dbRDA va en `constrainedOrdination.js` y devuelve la misma forma que `rda()`.

**Tech Stack:** módulos ES sin build, tests propios (`tests/run.mjs`), vegan 2.7.1 como GOLDEN.

**Spec:** `docs/superpowers/specs/2026-12-30-dbrda-test-rda-design.md`

## Global Constraints

- Copia de trabajo `/home/pc/orch/qiimelab-dbrda`, rama `dbrda`. Sin dependencias ni peticiones externas.
- `export PATH=$HOME/.local/share/bioincode-dev/lib/python3.12/site-packages/nodejs_wheel/bin:/usr/bin:$PATH`; R con `R_LIBS=$HOME/.local/share/bioincode-dev/rlib`; navegador con `QL_TEST_PORT=8987`.
- Textos como claves i18n en es, en, it, de, zh. Sin guiones largos. Nombres de archivo del usuario con `escapeHtml`, `rStr()`, `rComment()`.
- Errores de bibliotecas como claves (`libErr.*`, `permErr.*`).
- CCA no cambia de comportamiento. Correos y datos personales fuera del repo.

## Review Focus

1. Variable numérica constante, o categórica con un solo nivel en las muestras usadas: mensaje, no NaN.
2. Variables colineales (una columna duplicada con otro nombre): `permErr.aliased` con el nombre.
3. Muestras de la matriz sin metadatos o con la celda vacía: se excluyen y se dice cuántas.
4. Matriz subida con celdas vacías o NaN: no se calcula dbRDA, con aviso.
5. Más de 300 muestras y 999 permutaciones: el cálculo va al worker y un cambio de opción descarta el resultado viejo.

---

### Task 1: `constraintTest`

**Files:** Modify `js/lib/permanovaModel.js`, `js/lib/heavyStats.js`, `js/workers/statsWorker.js`; Create `tests/stats/constraintTest.mjs`; Modify `tests/run.mjs` (`kind: 'R'`).

**Interfaces (produce):**
```js
constraintTest(D, { vars: [{name, type:'num'|'cat', values}], block: values|null, blockName }, { permutations=999, seed=0x5152 })
// -> { n, scheme:'free'|'within'|'between'|'mixed', nBlocks, permutations, arrangements, pMin,
//      terms:[{name, df, SS, F, p}], model:{df, SS, F, p, R2, adjR2}, residual:{df, SS}, total:{df, SS}, noTest: null|'permErr.mixedBlock' }
// o { error, term? }
constraintTestAsync(D, spec, opt) // heavyStats, mismo umbral que permanovaModelAsync
```
Reglas: `scheme` sale de las variables (ninguna varía dentro de bloques: `between`; todas: `within`). Con `within` el bloque está en el modelo y `model.SS` = SS(completo) - SS(bloque). `mixed`: F calculados, p = null. `adjR2 = 1-(1-R2)(n-1)/(n-df-1)` sin bloque; con bloque, null. En `between`, `nBlocks - 1 - df < 1` da `permErr.noResidual`; en el test global se reparten entre bloques las filas completas de variables, en el marginal solo la de ese término (como `permanovaModel`). `permanovaModel()` no cambia de salida.

- [ ] Test: GOLDEN contra `dbrda` + `anova(by="margin")`, `anova()` global y `RsquareAdj`, con los datos `D1`, `num`, `cat`, `blk` de `tests/stats/permanovaModel.mjs` (2 numéricas + 1 categórica sin bloque; variables que varían dentro con `Condition(b)`); tol 1e-9 en SS, F, R2, adjR2.
- [ ] Test: identidad con la RDA: sobre distancias euclídeas de una Y 20×6, `model.F` igual a `anova(rda(Y ~ ., X))` de vegan (tol 1e-9).
- [ ] Test de barajado: sin efecto, 400 simulaciones, p global y marginal < 0,05 en 0,02 a 0,08: (a) 30 muestras libres; (b) 8 pilas × 4 con variable constante por pila y efecto aleatorio de pila, con bloque; (c) lo mismo con variable que varía dentro.
- [ ] Test de errores: Review Focus 1 y 2; `mixed` da `noTest` y `model.p === null`.
- [ ] `node tests/stats/constraintTest.mjs` falla por función inexistente.
- [ ] Implementar reutilizando `gower`, `extend`, `quad`, `mulberry`, `shuffle`, `variesWithin`.
- [ ] `node tests/stats/constraintTest.mjs && node tests/stats/permanovaModel.mjs` pasan.
- [ ] Commit `Test de permutaciones para ordenación restringida, con bloques`.

### Task 2: ordenación `dbrda`

**Files:** Modify `js/lib/constrainedOrdination.js`; Create `tests/stats/dbrda.mjs`; Modify `tests/run.mjs`.

**Interfaces (produce):**
```js
dbrda(D, X, varNames, sampleIds)
// -> { method:'dbrda', nAxes, axisKinds:['dbRDA'|'MDS', ...], eig, totalInertia, constrainedInertia,
//      proportionConstrained, proportionExplained, sampleIds, siteScores, biplotScores, varNames, speciesScores: [] }
```
`totalInertia` = traza de G. Ejes restringidos: autovalores positivos de HGH (H proyecta sobre X centrada); coordenadas `G u / sqrt(λ)`. Con un solo eje restringido se añade el primero de (I-H)G(I-H), `axisKinds[1] = 'MDS'`, fuera de `constrainedInertia`. `biplotScores` como en `rda()`.

- [ ] Test contra vegan, `varespec` Bray-Curtis ~ N+P+K: `eig` (tol 1e-8), |cor| de cada eje con `modelo$CCA$wa` > 1-1e-8, `proportionConstrained` = 0,1959131 (tol 1e-6).
- [ ] Test con una variable de 2 niveles: `nAxes === 2`, `axisKinds` = `['dbRDA','MDS']`, eje 2 con |cor| > 1-1e-8 contra `CA$u[,1]`.
- [ ] Test: matriz con NaN lanza `libErr.incompleteMatrix`.
- [ ] Ver fallar, implementar (con `jacobiEigenSymmetric` y `checkDims`), ver pasar. Con n = 300 debe tardar menos de 5 s; medirlo y anotar el dato en el commit.
- [ ] Commit `Ordenación dbRDA comprobada contra vegan`.

### Task 3: interfaz

**Files:** Modify `js/modules/betaDiversity.js` (`renderConstrained`), `js/lib/i18n.js`, `js/lib/methodEquivalence.js`, `js/modules/glosario.js`; Create `tests/constrained-test-ui.mjs`; Modify `tests/run.mjs`.

**Interfaces:** consume `constraintTestAsync`, `dbrda`, `repeatedUnitColumn(meta, col, sampleIds)`. Atributos para tests: `[data-constr-test]` (tabla), `[data-constr-unit-hint]`, `select[data-constr-block]`.

Decisiones:
- Tercera opción `dbrda` en el selector. La pestaña está disponible con metadatos y (abundancias o distancias); sin abundancias solo se ofrece dbRDA. Métrica: la misma variable `metric` que PCoA, con selector si hay varias.
- En dbRDA se ocultan top-N, Hellinger y especies. Ejes rotulados según `axisKinds`. Categóricas como centroides (media de `siteScores` por nivel) en vez de flechas, también en la tabla de variables.
- Panel de test (RDA y dbRDA): selector de bloque, permutaciones (las de PERMANOVA), tabla modelo + variables con gl, F, p; R², R² ajustado, p mínimo. Con `dbrda`, frase fija: es el dibujo del modelo de la PERMANOVA y no es evidencia independiente. La Y de la RDA pasa a distancias euclídeas en el módulo.
- Aviso de unidad repetida: sin bloque, primera variable categórica para la que `repeatedUnitColumn` devuelva columna; si todas son numéricas, se busca con cada una como `groupCol` hasta la primera respuesta.
- Ayuda bajo el panel: causalidad, variables ligadas a tiempo o pila, dispersión (PERMDISP), variables elegidas tras ver el gráfico.
- `methodEquivalence.js`: `dbrda: { level: 'B', tool: 'vegan::dbrda', where: 'R' }`. Glosario: entrada `dbrda`.

- [ ] Test E2E con datos de ejemplo: en dbRDA hay `[data-constr-test]` con fila de modelo y p entre 0 y 1, no hay control top-N; con matriz subida sin abundancias la pestaña aparece; al elegir bloque cambia el p mínimo; sin errores de consola.
- [ ] Ver fallar, implementar, ver pasar con `QL_TEST_PORT=8987`; repetir `tests/chart-consistency.mjs`, `tests/glosario-links.mjs`, `tests/hardcoded-text.mjs`, `tests/i18n-parity.mjs`.
- [ ] Captura de la vista dbRDA y revisarla (rótulos que se solapen).
- [ ] Commit `Beta: dbRDA y test de permutaciones en la ordenación restringida`.

### Task 4: script de R, Métodos, README y publicación

**Files:** Modify `js/lib/rScriptBuilders.js` (`constrainedScript`), `js/lib/methodsText.js`, `js/modules/betaDiversity.js`, `js/lib/i18n.js`, `README.md`, `README.en.md`, `tests/rscript-langs.mjs`; Create `js/lib/constrainedUsed.js`.

**Interfaces:** `setConstrainedUsed(info)` / `getConstrainedUsed()` como `indvalUsed.js`, con `info = {method, metric, vars, block, scheme, permutations, n}`. `constrainedScript(o)` acepta `method:'dbrda'` con `o.D`, y `o.block`, `o.permutations` para RDA y dbRDA.

- El script usa `how(nperm=...)`: `blocks` si `within`, `plots = Plots(bloque, type="free")` con `within="none"` si `between` (si las pilas tienen distinto tamaño, comentario de que vegan no lo admite y se omite el test). `anova(modelo, permutations=h)` y `by="margin"`. CCA sin test.
- Métodos: una frase `methods.*` con método, métrica, variables, bloque, esquema y permutaciones.

- [ ] Test: caso `dbrda` en `rscript-langs.mjs` (código idéntico en los 5 idiomas) y ejecución con `Rscript` del script generado para `dbrda` y `rda`, comparando `model.F` impreso con el de JS (tol 1e-6).
- [ ] Ver fallar, implementar, ver pasar.
- [ ] README (es y en): qué hace y sus límites.
- [ ] `node tests/run.mjs` completo.
- [ ] Revisión: diff a `gemini-ask` pidiendo solo fallos con entrada concreta; comprobar cada uno.
- [ ] Commit, fusionar en `main` y `git push` en segundo plano; comprobar `verify`.
