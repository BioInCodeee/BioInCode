# LinDA en BioInCode: plan de implementación

> Ejecución: en esta sesión, tarea a tarea (`superpowers:executing-plans`).

**Objetivo:** calcular abundancia diferencial desde los conteos con LinDA, en el navegador, con diseño, avisos y prueba de etiquetas barajadas.

**Arquitectura:** núcleo puro `js/lib/linda.js` (números) + `js/lib/lindaData.js` (del estado de la app a la matriz de diseño y los avisos) + worker + panel `js/modules/diffCompute.js` dentro de `#/diferencial`. El resultado entra en el hueco `differentialAbundance`, que ya alimenta volcano, lollipop y comparación.

**Diseño:** `docs/superpowers/specs/2026-12-29-linda-abundancia-diferencial-design.md`

## Restricciones globales

- JavaScript vanilla, módulos ES, sin dependencias ni peticiones externas.
- Textos nuevos solo en `js/i18n/es.js`; en, it, de y zh los traducen subagentes. Sin guion largo (U+2014) ni señales de IA.
- Nombres que vienen del archivo: `escapeHtml` en HTML, `rStr`/`rComment` en R, `toDelimitedText`/`neutralizeFormula` en CSV.
- El paquete LinDA es GPL-2: se usa para generar valores de referencia, no se copia.
- Valores: pseudoconteo 0,5; corte de asociación con la profundidad 0,1; prevalencia 10 %; 200 barajados; aviso de profundidad > 1,35; aviso con < 3 unidades por grupo y con < 50 taxones.

## Foco de revisión

1. IDs `S1` y `S10`: el emparejado por prefijo no puede dar a una muestra el grupo de otra. (Tarea 2)
2. Tabla de porcentajes en vez de conteos: se rechaza con explicación, no se calcula. (Tarea 2)
3. Grupo y bloque confundidos: mensaje con los nombres de las columnas, no «matriz singular». (Tarea 2)
4. Con 3 frente a 3 muestras, el barajado puede repetir el reparto real: esos repartos se descartan. (Tarea 1)
5. El usuario cambia una opción con un cálculo en marcha: el resultado viejo no pisa al nuevo. (Tarea 4)

## Tarea 1: núcleo estadístico

**Archivos:** crear `js/lib/linda.js`, `tests/stats/linda.mjs`, `tests/fixtures/linda-ref.R`, `tests/fixtures/linda-ref.json`; registrar en `tests/run.mjs`.

**Produce:**
- `lindaFit({ Y, X, zeroMode = 'auto', pseudo = 0.5, corrCut = 0.1 })` → `{ n, p, df, zeroMode: 'none'|'pseudo'|'impute', bias: number[], coef(k) → { lfc, se, stat, p }, globalF(cols) → { F, p, df1, df2 } }`. `Y` = taxones × muestras; `X` = muestras × p con intercepto en la columna 0; log2.
- `lindaShuffle({ Y, groups, levels, ref, extra, blocks, B = 200, seed = 42, alpha = 0.05 }, onProgress)` → `{ B, distinct, counts: number[], mean, anyPct }`.
- `groupDesign(groups, levels, ref, extra)` → `{ X, groupCols }`.
- `countSignificant(fit, groupCols, alpha)` → taxones con algún contraste q < alpha, BH conjunto.

- [ ] Referencia de R: 2 grupos con pseudoconteo, 2 grupos con imputación, 4 grupos, covariable numérica, bloque.
- [ ] Prueba: coeficientes sin corregir, errores estándar, sesgo, p, F global contra R (1e-6; la del sesgo se fija tras medir); barajado del ejemplo con 14 grupos: media ≤ 5; el reparto real nunca aparece entre los barajados; matriz singular lanza `libErr.singularMatrix`.
- [ ] Implementar hasta pasar. Commit.

## Tarea 2: del estado a la matriz

**Archivos:** crear `js/lib/lindaData.js`, `tests/linda-data.mjs`; modificar `js/lib/sampleMatch.js`.

**Produce:**
- `countTables(state)` → `[{ id, kind: 'counts'|'level', level, taxa, samples, Y, isCounts }]`.
- `buildLindaInput({ table, meta, groupCol, ref, covariates, blockCol, unitCol, minPrev })` → `{ ok: false, error, params }` o `{ ok: true, Y, taxa, units, groups, levels, ref, extra, extraNames, blocks, notes: [{ key, params }] }`.
- `guessReference(levels)` → nombre que parece control (`control|ctrl|basal|testigo|blank|placebo|inicial|t0`) o el primero.

- [ ] Pruebas: los cinco puntos del foco que le tocan, suma por unidad, unidad con dos grupos (error), prevalencia, taxones a cero, cada aviso y su ausencia.
- [ ] Implementar. Commit.

## Tarea 3: worker y cliente

**Archivos:** modificar `js/workers/statsWorker.js`; crear `js/lib/lindaClient.js`.

**Produce:** `runLinda(input, { onProgress })` → `{ promise, cancel }`; la promesa da `{ zeroMode, contrasts: [{ level, lfc, se, stat, p, q }], global: { F, p, q } | null, shuffle }`. Si no hay worker, calcula en el hilo principal.

- [ ] Prueba en navegador dentro de la Tarea 4. Commit con ella.

## Tarea 4: pantalla

**Archivos:** crear `js/modules/diffCompute.js`, `tests/linda-ui.mjs`; modificar `js/modules/differentialAbundance.js` (tercera pestaña y botón en el estado vacío), `js/lib/methodEquivalence.js`, `js/lib/methodsText.js`, `js/i18n/es.js`, `js/modules/glosario.js`.

- [ ] Prueba: con el ejemplo, calcular `grupo`; tabla de contrastes; barajado visible; «Ver en el volcano» llena el hueco y dibuja; añadir a comparar; cambiar de opción a mitad de cálculo; avisos de n < 3 y profundidad; nombres hostiles escapados.
- [ ] Implementar. Commit.

## Tarea 5: panel de taxa candidatos

**Archivos:** modificar `js/modules/taxaBarplot.js`; borrar `js/lib/ancomBC.js`, `tests/stats/ancombc.mjs` y sus textos.

- [ ] LinDA (F global) en el selector y en el consenso cuando la tabla son conteos; si no lo son, deshabilitado con el motivo. El aviso de retirada se queda y apunta al módulo nuevo.
- [ ] Prueba con conteos y con porcentajes. Commit.

## Tarea 6: script de R

**Archivos:** crear `js/lib/lindaRScript.js`; ampliar `tests/rscript-langs.mjs`.

**Produce:** `lindaScript(o)` → `{ filename, text, dataFiles }`, con la variante de efecto aleatorio comentada.

- [ ] Prueba: el script corre en R y da los mismos log2FC y p que la app. Commit.

## Tarea 7: traducciones, documentación y publicación

- [ ] Un subagente por idioma. README, `tests/README.md`, `CLAUDE.md`.
- [ ] Suite completa, revisión final del cambio entero, push, comprobar CI y la web.
