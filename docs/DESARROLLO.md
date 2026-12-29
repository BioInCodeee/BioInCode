# Notas para quien desarrolla

Convenciones de trabajo y reglas de arquitectura: `CLAUDE.md`. Pruebas: `tests/README.md`.

## Estructura

```
BioInCode/
├── index.html
├── favicon.svg               # logotipo (dendrograma sobre baldosa de marca)
├── icon-maskable.svg         # icono adaptable para la PWA (fondo a sangre)
├── manifest.json             # manifiesto de la PWA
├── sw.js                     # service worker (caché en tiempo de ejecución)
├── .nojekyll                 # desactiva el procesado Jekyll de GitHub Pages
├── datos-ejemplo/            # recorte real anonimizado + su README
├── recursos/                 # plantillas de scripts (pipeline QIIME2 + R) + su README
├── tests/                    # batería de verificación (node tests/run.mjs)
├── .github/workflows/        # verify.yml: CI en cada push/PR a main
├── css/                      # tokens.css (paleta), base.css, components.css
└── js/
    ├── app.js                 # router por hash + carga perezosa de módulos
    ├── state.js               # almacén compartido (slots: metadata, taxonomy…)
    ├── lib/
    │   ├── csv.js               # parser TSV/CSV
    │   ├── minizip.js           # lector ZIP (.qza/.qzv) + gunzip
    │   ├── biom.js              # tablas BIOM 2.1 (HDF5) y 1.0 (JSON)
    │   ├── linda.js             # abundancia diferencial (LinDA)
    │   ├── indval.js            # especies indicadoras (IndVal.g)
    │   ├── core.js              # microbioma núcleo
    │   ├── fastq.js             # lector y analizador FASTQ en streaming
    │   ├── ingest.js            # detección de tipo de archivo
    │   ├── route.js             # "resultado de ingest → slot del estado"
    │   ├── stats.js             # Kruskal-Wallis, chi², beta incompleta,
    │   │                        #   Pearson/Spearman + p-valor, UPGMA
    │   ├── i18n.js              # traducciones (es/en/it/de/zh) + t()
    │   ├── pwa.js               # registro del SW + aviso de versión / offline / instalar
    │   ├── heavyStats.js        # UPGMA / rarefacción en worker si el tamaño lo justifica
    │   ├── chartEditor.js       # personalizar/arrastrar textos + exportar SVG/PNG
    │   ├── groupBoxplot.js      # boxplot por grupo + Kruskal-Wallis (alfa y funcional)
    │   ├── motif.js             # motivo SVG del hero (dendrograma + puntos)
    │   ├── countStats.js        # recuento microbiano: media/SD/SE en log10 por grupo
    │   └── exampleData.js       # cargadores de ejemplo (sintéticos y reales)
    ├── vendor/jsfive/           # lector de HDF5 de terceros (no se edita)
    ├── workers/
    │   ├── biomWorker.js        # lectura de BIOM, con tiempo límite
    │   ├── lindaWorker.js       # LinDA y etiquetas barajadas
    │   ├── fastqWorker.js       # análisis FASTQ fuera del hilo de la UI
    │   └── statsWorker.js       # UPGMA + curvas de rarefacción fuera del hilo de la UI
    └── modules/                 # un archivo por página
```

Añadir un módulo: crear el archivo en `js/modules/`, una entrada en
`moduleLoaders` de `js/app.js` y otra en `ROUTES` de `js/modules/shell.js`.

## Verificación

```bash
node tests/run.mjs            # todo, entre 15 y 40 minutos según el equipo
node tests/run.mjs --rapido   # sin navegador, menos de 1 minuto
```

Node sin dependencias de `npm`. Las pruebas de navegador usan Chrome headless.
Las de estadística comparan con R si está instalado y, si no, con los valores de
R guardados en la propia prueba. El workflow `verify` pasa la batería completa en
cada push y pull request a `main`, en Ubuntu y sin R.

## PWA

`manifest.json` + `sw.js` en la raíz. El service worker cachea en tiempo de
ejecución (network-first para el HTML, cache-first con revalidación para el
resto del mismo origen), sin lista de precache, porque no hay build step.
La app se puede instalar (botón en el pie, en navegadores que lo soportan) y
abre sin conexión con los datos que ya se cargaran. Cuando hay una versión
nueva aparece un aviso discreto para recargar.

## Notas de desarrollo

- **`js/lib/minizip.js`**: lector de ZIP propio, sin JSZip. Verificado contra un ZIP construido con Node (`zlib.deflateRawSync` / `inflateRawSync`).
  Si un `.qza` no se lee, comprueba con `unzip -l` que no sea ZIP64.
- **`js/lib/stats.js`**: el p-valor de chi-cuadrado (gamma incompleta,
  Lanczos) se verificó contra valores críticos de tabla; el UPGMA, con un caso
  pequeño de distancias conocidas. La **beta incompleta regularizada**
  (fracción continua de Lentz, para el p-valor de correlación) se verificó
  contra `pbeta()` de R en casos analíticos y contra `cor.test` (Anscombe I)
  a 1e-9; Spearman contra la fórmula exacta `1 − 6·Σd²/(n(n²−1))`.
  Los **índices de diversidad alfa**: Shannon, Simpson (1−D), Pielou (J'),
  Chao1 corregido por sesgo por muestra, y los estimadores de riqueza por
  incidencia por grupo (Chao2, jackknife 1º/2º orden, bootstrap, con sus
  errores estándar): se verificaron número a número contra
  `vegan::diversity()`, `vegan::estimateR()` y `vegan::specpool()` (error
  relativo < 1e-12 sobre la tabla de conteos de ejemplo y un caso pequeño
  con singletons/doubletons). Las **curvas de rarefacción** (`rarefactionCurve`,
  esperanza analítica de riqueza de Hurlbert 1971 con `logGamma` para los
  combinatorios, sin remuestreo) se verificaron contra `vegan::rarefy()` en 5
  muestras × ~60 profundidades de la tabla de conteos de ejemplo (error
  relativo máximo 2·10⁻¹⁰).
- **`js/lib/fastq.js`**: un solo recorrido en streaming acumula todas las
  métricas; los percentiles de calidad por posición salen de un histograma
  `[posición][Phred]`, sin guardar las lecturas. **No sustituye a
  DADA2/QIIME2**: son estadísticas descriptivas sobre el FASTQ tal cual.
- **Rendimiento con datasets grandes**, medido antes de tocar nada
  (`tests/perf-stress.mjs`, dataset sintético de 260 muestras × 2800 taxones).
  Bloqueaban el hilo principal: las **curvas de rarefacción** de todas las
  muestras (~530 ms) y el **UPGMA** del mapa de calor beta (O(n³): ~170 ms a
  520 muestras). Ambos se movieron a `js/workers/statsWorker.js` vía
  `js/lib/heavyStats.js`, que solo usa el worker por encima de un umbral de
  tamaño (por debajo calcula en el hilo principal, sin el coste de arrancarlo).
  Con el worker el hueco máximo entre frames baja a ~17-20 ms. **No** se
  tocaron: el correlograma (acotado por diseño a ≤ ~40 variables, ~35 ms), la
  matriz Bray-Curtis (solo para el ejemplo sintético de 20 muestras) y el
  render de la tabla de abundancia diferencial (~150 ms para 4200 filas: es
  trabajo de DOM que un worker no puede hacer; el arreglo sería virtualizar la
  tabla).
