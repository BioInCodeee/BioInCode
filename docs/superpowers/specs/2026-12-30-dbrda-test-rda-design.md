# dbRDA y test de permutaciones para la RDA (bloque E)

Aprobado por el dueño el 30 dic 2026. Siguiente tarea acordada, fuera de esta: heatmap de taxones por muestra.

## Para qué

La pestaña de ordenación restringida dibuja la RDA sin ningún test y no ofrece dbRDA. La dbRDA es el
dibujo del modelo de la PERMANOVA (mismo pseudo-F), así que no es evidencia independiente: la página y
Métodos lo dicen.

Comprobado con `varespec`, Bray-Curtis, vegan 2.7.1: F y p marginales de `dbrda` idénticos a los de
`adonis2(by = "margin")`.

## Qué entra

- Tercer método en la pestaña: dbRDA sobre la matriz de distancias que se está viendo (subida o
  calculada). Sin controles de top-N, Hellinger ni especies.
- Test para RDA y dbRDA: F y p del modelo completo, F y p marginales de cada variable, R² y R² ajustado
  (`1 - (1 - R²)(n - 1) / (n - q - 1)`, q = columnas del modelo), p mínimo alcanzable.
  En la RDA el test usa las distancias euclídeas de la misma Y que se dibuja (con o sin Hellinger).
- Columna de bloque opcional (pila).
  - Variables constantes dentro de cada bloque: se reparten bloques enteros.
  - Variables que cambian dentro de los bloques: el bloque entra en el modelo y se permuta dentro.
  - Mezcla de ambas con bloque: no hay test y la página explica por qué.
- Gráfico de la dbRDA: flechas para numéricas, centroides para categóricas. Con un solo eje restringido,
  el eje 2 es el primero no restringido, rotulado como tal. Solo ejes con autovalor positivo.
  % de cada eje sobre la variación total (traza de la matriz de Gower).
- Aviso si hay varias muestras por unidad y no se ha elegido bloque (`repeatedUnits.js`). Sin test si las
  variables no dejan grados de libertad entre las unidades independientes.
- Script de R con `vegan::dbrda` / `vegan::rda` y los mismos datos.
- Textos en es, en, it, de y zh.

## Qué no entra

CCA sin cambios (su test es ponderado, otra tarea). Especies en la dbRDA, selección de variables,
corrección de autovalores negativos, RDA parcial.

## Alternativas descartadas

- Gráfico dentro del panel PERMANOVA: obliga a un grupo categórico.
- `capscale` con Lingoes: el F dejaría de coincidir con la PERMANOVA de la app.

## Comprobación

- Contra vegan: autovalores, coordenadas (salvo signo), R², R² ajustado, F global y marginales.
- Simulación sin efecto: tasa de p < 0,05 cercana a 0,05, con una muestra por pila y con varias.

## Lo que la página no permite afirmar

Causalidad; separar una variable del tiempo o de la pila si van ligadas; que un p pequeño sea diferencia
de composición media y no de dispersión (ver PERMDISP); validez del p si las variables se eligieron tras
ver el gráfico.
