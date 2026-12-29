# Una tabla de conteos para todos los módulos

Fecha: 29 dic 2026. Estado: aprobado y hecho (niveles y beta). La lectura de BIOM (`.biom` y `table.qza`) se construye aparte y no depende de este diseño.

## Para qué

Quien sale de DADA2 tiene tres archivos: `table.qza`, `taxonomy.qza` y los metadatos. Con ellos la app dibuja hoy el Venn, la alfa y la abundancia diferencial, pero Barplots, el árbol de calor y la beta siguen vacíos hasta que el usuario vuelve a QIIME2 a exportar `taxa-bar-plots.qzv` y una matriz de distancias. Con esos tres archivos deberían funcionar todos.

## Qué hará

1. **Colapsar a cada rango** (filo a especie) sumando los ASV con la misma taxonomía. Los no asignados se agrupan en el último rango conocido, con el mismo criterio que `qiime taxa collapse` («g__» vacío cuenta como sin asignar en ese rango).
2. **Barplots, árbol de calor, correlograma, temporal, inferencia y taxa candidatos** usan esos niveles cuando no hay un barplot cargado. LinDA queda disponible también en taxa candidatos, porque ya hay conteos.
3. **Beta desde conteos:** Bray-Curtis, Jaccard y Aitchison, con su PCoA. Alimentan el mapa de calor, PERMANOVA, PERMDISP y la ordenación que ya existen.
4. **Lo que el usuario sube manda siempre.** Si hay un barplot o una matriz cargados, se usan esos. Cada figura dice si sus datos se subieron o se calcularon, y con qué opciones.

## Decisiones de método que necesitan tu visto bueno

| Decisión | Propuesta | Por qué |
|---|---|---|
| Profundidad en Bray-Curtis y Jaccard | Rarefacción a la profundidad que elija el usuario, con semilla fija, y opción de proporciones | Es lo que hace `core-metrics`. Sin igualar la profundidad, Jaccard depende de cuánto se secuenció cada muestra |
| Profundidad por defecto | La de la muestra con menos lecturas; si con eso se pierde más del 90 % de las lecturas, se avisa y se enseña cuántas muestras quedarían a cada profundidad | Quitar muestras en silencio cambia el diseño |
| Ceros en Aitchison | Pseudoconteo de 0,5 sobre taxones con prevalencia ≥ 10 % | El mismo criterio que LinDA; con miles de ASV raros el pseudoconteo domina la distancia |
| Rango para la beta | ASV si están; se puede cambiar a género | Es el uso habitual |

## Qué no hará

- UniFrac: necesita un árbol enraizado con los ASV. Se sigue cargando la matriz de QIIME2.
- Filtrar cloroplastos, mitocondrias o contaminantes: va en el módulo «Controles y limpieza» (propuesta C). Aquí solo se avisa si los hay y qué porcentaje de lecturas suponen.
- Guardar las tablas derivadas en la sesión: se recalculan al abrirla.

## Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **Derivar al leer (elegido):** una función `js/lib/community.js` da niveles y distancias, con memoria por archivo | Una sola fuente, nada se queda viejo al cambiar un archivo | Hay que cambiar unas 10 lecturas de `state.taxaBarplot` |
| Rellenar los huecos `taxaBarplot` y `betaDiversity` al cargar | Los módulos no cambian | Copias que se desfasan si se cambia la taxonomía o la profundidad; no se distinguen de lo subido |
| Pedir los archivos exportados, como ahora | Nada que hacer | Es el problema que se quiere quitar |

## Cómo se comprueba

- Colapso: contra `qiime taxa collapse` con una tabla sintética (los 7 rangos, taxones sin asignar, rangos vacíos).
- Bray-Curtis y Jaccard: contra `vegan::vegdist` (1e-12). Aitchison: contra la distancia euclídea del CLR en R. PCoA: contra `ape::pcoa` (autovalores).
- Rarefacción: totales exactos por muestra y media de 1.000 repeticiones contra la esperanza hipergeométrica.
- Navegador: con tabla, taxonomía y metadatos, los módulos de la lista dibujan y dicen «calculado»; al subir un barplot, lo sustituye.
