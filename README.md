# BioInCode

[![verify](https://github.com/BioInCodeee/BioInCode/actions/workflows/verify.yml/badge.svg)](https://github.com/BioInCodeee/BioInCode/actions/workflows/verify.yml)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE)

[English](README.en.md)

Análisis de microbioma en el navegador, sin programar. Abre los resultados de
QIIME 2 (`.qza`, `.qzv`, `.biom`, `.tsv`) y archivos FASTQ, calcula la
estadística y dibuja las figuras.

**Tus datos no salen de tu ordenador.** No hay servidor: los archivos se leen y
se analizan dentro de la página. Tampoco hay que instalar nada ni registrarse.

### [Abrir BioInCode](https://bioincodeee.github.io/BioInCode/)

Cada módulo tiene un botón de ejemplo, así que se puede probar sin datos propios.
La interfaz está en español, inglés, italiano, alemán y chino.

![Portada de BioInCode](docs/img/portada.webp)

| Composición por muestra | Abundancia diferencial |
|---|---|
| ![Barras apiladas de géneros por muestra](docs/img/barplots.webp) | ![Volcano de un contraste calculado con LinDA](docs/img/volcano.webp) |

## Qué puede hacer

### Comunidades microbianas

| Módulo | Qué necesita | Qué produce |
|---|---|---|
| **Carga de datos** | `.qza`, `.qzv`, `.biom`, `.tsv`, `.csv`, `.tsv.gz`, `.fastq[.gz]` | Reconoce el tipo de cada archivo, lo lleva a su módulo y enseña la procedencia de los `.qza` |
| **Control de calidad (FASTQ)** | `.fastq`, `.fq`, con o sin `.gz` | Informe estilo FastQC y tabla comparativa entre muestras |
| **Controles y limpieza** | tabla de conteos con blancos de extracción o de PCR, o con la concentración de ADN | Taxones que parecen contaminantes según decontam, tabla limpia sin ellos y sin cloroplastos ni mitocondrias, y lista para filtrar en QIIME 2 |
| **Barplots taxonómicos** | `table.qza` y `taxonomy.qza` (los niveles se calculan sumando los ASV por rango), o el `.qzv` de `qiime taxa barplot`, o una tabla de abundancia por taxón | Barras apiladas, burbujas, aluvial y sunburst, y taxa candidatos por grupo (Kruskal-Wallis, LinDA, Random Forest e IndVal) |
| **Diversidad alfa** | vector de diversidad o tabla de conteos, y metadatos | Boxplot por grupo con el test que corresponda, índices calculados desde conteos, curvas de rarefacción y, con varias muestras por pila, planta o animal, el test sobre la media de cada una |
| **Diversidad beta** | tabla de conteos, matriz de distancias o PCoA | Bray-Curtis, Jaccard y Aitchison desde los conteos, mapa de calor con UPGMA, PCoA, PERMANOVA, PERMDISP, RDA, CCA y dbRDA |
| **Abundancia diferencial** | conteos y metadatos, o una tabla de DESeq2 o ANCOM-BC | Cálculo con LinDA (covariables, bloques, réplicas técnicas y prueba de etiquetas barajadas), volcano, lollipop y comparación entre tablas |
| **Venn, UpSet y núcleo** | tabla de conteos y metadatos | Taxones compartidos y exclusivos: Venn hasta 4 grupos, UpSet con 5 o más. Microbioma núcleo por prevalencia y abundancia relativa |
| **Análisis temporal** | metadatos con una columna de tiempo, y diversidad o abundancia (la abundancia sale de la tabla de conteos y la taxonomía) | Evolución por grupo |
| **Árbol de calor** | `table.qza` y `taxonomy.qza`, o una tabla de abundancia con taxonomía | Árbol taxonómico con la abundancia en el color y el tamaño de cada nodo |
| **Correlograma** | cualquier variable numérica cargada | Matriz de Pearson o Spearman y red de co-ocurrencia |
| **Índices funcionales** | tabla de KOs de PICRUSt2 | Puntuación por módulo funcional y comparación entre grupos |
| **Inferencia de rasgos** | `table.qza` y `taxonomy.qza`, o una tabla de abundancia taxonómica | Rasgos y funciones esperables según el género identificado |

### Laboratorio y secuencias

| Módulo | Qué necesita | Qué produce |
|---|---|---|
| **Recuentos microbianos** | placa (UFC/mL) o NMP/mL con réplicas en filas, o una foto de la placa | Media en log10 por grupo con barras de error, y conteo de colonias |
| **qPCR, mapa de placa, diseño experimental, antagonismo y calculadora** | datos que se escriben o pegan en la página | Cuentas y hojas de trabajo de laboratorio |
| **Primers** | secuencias de primers | Tm, %GC, dímeros y cobertura |
| **Sanger** | cromatogramas `.ab1` | Recorte por calidad y consenso forward/reverse |
| **Árbol filogenético** | secuencias en FASTA | Árbol Neighbor-Joining, exportable a Newick |

Las figuras se retocan en la propia página (textos, colores, tamaño) y se
descargan en SVG, PDF, PNG o TIFF. El análisis se puede guardar en un archivo de
sesión y resumir en un informe con la huella SHA-256 de cada archivo usado.

## ¿Son fiables los cálculos?

La estadística está escrita en JavaScript. Los métodos de los niveles A y B se
comparan con su paquete de R en las [pruebas del repositorio](tests/README.md), y
la app avisa en pantalla cuando un resultado es de nivel B o C:

| Nivel | Qué significa | Ejemplos |
|---|---|---|
| **A** | Da el mismo número que R | Shannon, Simpson, Pearson, Spearman, pseudo-F de PERMANOVA |
| **B** | Mismo método, comprobado contra R; los p por permutación varían con el azar | LinDA, PERMANOVA, PERMDISP, RDA, CCA, dbRDA, UPGMA |
| **C** | Inspirado en otra herramienta, sin reproducirla | Panel tipo LEfSe, importancia por Random Forest |

En alfa, PERMANOVA, RDA/CCA/dbRDA, correlograma, árbol, volcano, LinDA e IndVal se puede
**descargar el script de R** que repite el análisis con los mismos datos.

## Límites

- **No procesa lecturas.** Empieza donde acaban QIIME 2 o DADA2.
- **PERMANOVA** admite covariables y bloques (varias muestras de la misma pila,
  planta o animal), pero no interacciones entre variables. PERMDISP no tiene en
  cuenta los bloques.
- **RDA y dbRDA** llevan test de permutaciones, con bloque opcional; la CCA no. La
  dbRDA dibuja el mismo modelo que la PERMANOVA, así que no suma evidencia. Con
  variables constantes en unos bloques y cambiantes en otras no se calcula el valor p.
- **La red de co-ocurrencia es exploratoria.** Usa la escala CLR y corrige el valor p
  por el número de parejas, pero no separa el efecto de los grupos o del tiempo, y
  con menos de 30 taxones corrige peor. La matriz va en porcentajes y sin corregir.
- **Controles y limpieza** propone y tú decides. Con pocos blancos detecta poco, y no
  corrige los barplots, la alfa o la beta que ya traigas calculados de QIIME 2.
- **UniFrac** se dibuja si cargas la matriz de QIIME 2, pero no se calcula aquí.
- Las tablas BIOM pueden tener hasta 10 millones de celdas (taxones × muestras).
  Del FASTQ se analiza una submuestra de 200 000 lecturas, ajustable.

Para lo que falta aquí hay otras herramientas:
[QIIME 2](https://qiime2.org) y [RAPID](https://doi.org/10.1093/bioinformatics/btag688)
parten de las lecturas, y
[SimpleMicrobiome](https://doi.org/10.71150/jm.2606011) construye redes con
métodos para datos composicionales. Kan et al. (2026) comparan
[ocho aplicaciones web](https://doi.org/10.3389/fmicb.2025.1711000) de este tipo.

## Privacidad

Sin analítica, sin cookies y sin peticiones a terceros: la página solo descarga
su propio código, sus fuentes y los datos de ejemplo, y una
Content-Security-Policy lo impone en el navegador. Hacia fuera solo salen los
enlaces que pulsas. Uno de ellos envía datos: el BLAST del módulo Sanger manda a
NCBI la secuencia elegida, y lo avisa antes. Más en
[privacidad](https://bioincodeee.github.io/BioInCode/privacidad.html).

Funciona sin conexión después de la primera visita y se puede instalar como
aplicación desde el pie de página.

## Usarlo en local

```bash
git clone https://github.com/BioInCodeee/BioInCode.git
cd BioInCode
python3 -m http.server 8000
# abre http://localhost:8000
```

No hay nada que instalar ni compilar. Hace falta servirlo por HTTP: al abrir
`index.html` con doble clic, el navegador bloquea los módulos.

## Datos de ejemplo

[`datos-ejemplo/`](datos-ejemplo/README.md) contiene un recorte de un estudio real
de microbioma 16S (42 muestras, 14 grupos) con los nombres de grupos, muestras y
variables cambiados por otros genéricos. Sirve también para ver qué forma debe
tener cada archivo. [`recursos/`](recursos/README.md) trae plantillas de scripts
de QIIME 2 y R.

## Citar, avisar de un error y colaborar

- **Citar:** botón «Cite this repository» de GitHub, o [`CITATION.cff`](CITATION.cff).
  Cita también el método que uses; para la abundancia diferencial calculada aquí,
  Zhou, H., He, K., Chen, J., y Zhang, X. (2022). LinDA: linear models for
  differential abundance analysis of microbiome compositional data. *Genome
  Biology, 23*, 95. <https://doi.org/10.1186/s13059-022-02655-5>
- **Errores y propuestas:** [abre un issue](https://github.com/BioInCodeee/BioInCode/issues)
  o escribe a bioincode.info@gmail.com. No adjuntes datos sin publicar: basta con
  las primeras filas y nombres inventados.
- **Código:** estructura, pruebas y notas técnicas en
  [`docs/DESARROLLO.md`](docs/DESARROLLO.md).

## Licencia

[MIT](LICENSE). Incluye [jsfive](js/vendor/jsfive/README.md) para leer HDF5 y las
fuentes de [`fonts/`](fonts).
