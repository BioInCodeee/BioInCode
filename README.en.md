# BioInCode

[![verify](https://github.com/BioInCodeee/BioInCode/actions/workflows/verify.yml/badge.svg)](https://github.com/BioInCodeee/BioInCode/actions/workflows/verify.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Español](README.md)

Microbiome analysis in the browser, no programming needed. It opens QIIME 2
results (`.qza`, `.qzv`, `.biom`, `.tsv`) and FASTQ files, runs the statistics
and draws the figures.

**Your data never leaves your computer.** There is no server: files are read and
analyzed inside the page. Nothing to install and no sign-up.

### [Open BioInCode](https://bioincodeee.github.io/BioInCode/)

Every module has an example button, so you can try it without your own data.
The interface is available in Spanish, English, Italian, German and Chinese.

![BioInCode home page](docs/img/portada.webp)

The screenshots show the Spanish interface.

| Composition per sample | Differential abundance |
|---|---|
| ![Stacked bars of genera per sample](docs/img/barplots.webp) | ![Volcano plot of a contrast computed with LinDA](docs/img/volcano.webp) |

## What it can do

### Microbial communities

| Module | Input | Output |
|---|---|---|
| **Load data** | `.qza`, `.qzv`, `.biom`, `.tsv`, `.csv`, `.tsv.gz`, `.fastq[.gz]` | Recognizes the type of each file, sends it to its module and shows the provenance of `.qza` files |
| **Quality control (FASTQ)** | `.fastq`, `.fq`, with or without `.gz` | FastQC-style report and a comparison table across samples |
| **Controls and cleaning** | count table with extraction or PCR blanks, or with DNA concentration | Taxa that look like contaminants according to decontam, a clean table without them or chloroplasts and mitochondria, and a list to filter in QIIME 2 |
| **Taxonomic barplots** | `table.qza` and `taxonomy.qza` (levels are computed by summing ASVs per rank), or the `.qzv` from `qiime taxa barplot`, or an abundance table per taxon | Stacked bars, bubbles, alluvial and sunburst plots, and candidate taxa per group (Kruskal-Wallis, LinDA, Random Forest and IndVal) |
| **Alpha diversity** | diversity vector or count table, and metadata | Boxplot per group with the appropriate test, indices computed from counts, rarefaction curves and, with several samples per pile, plant or animal, the test on the mean of each one |
| **Beta diversity** | counts table, distance matrix or PCoA | Bray-Curtis, Jaccard and Aitchison from the counts, heatmap with UPGMA, PCoA, PERMANOVA, PERMDISP, RDA, CCA and dbRDA |
| **Differential abundance** | counts and metadata, or a DESeq2 or ANCOM-BC table | LinDA calculation (covariates, blocks, technical replicates and a shuffled-labels test), volcano plot, lollipop plot and comparison between tables |
| **Venn, UpSet and core** | count table and metadata | Shared and exclusive taxa: Venn up to 4 groups, UpSet for 5 or more. Core microbiome by prevalence and relative abundance |
| **Temporal trends** | metadata with a time column, and diversity or abundance (abundance comes from the count table and the taxonomy) | Change over time per group |
| **Heat tree** | `table.qza` and `taxonomy.qza`, or an abundance table with taxonomy | Taxonomic tree with abundance shown in the color and size of each node |
| **Correlogram** | any loaded numeric variable | Pearson or Spearman matrix and co-occurrence network |
| **Functional indices** | KO table from PICRUSt2 | Score per functional module and comparison between groups |
| **Functional inference** | `table.qza` and `taxonomy.qza`, or a taxonomic abundance table | Traits and functions expected from the identified genus |

### Laboratory and sequences

| Module | Input | Output |
|---|---|---|
| **Microbial counts** | plate counts (CFU/mL) or MPN/mL with replicates in rows, or a photo of the plate | Mean log10 per group with error bars, and colony counting |
| **qPCR, plate map, experiment planner, antagonism and halos, and calculator** | data typed or pasted into the page | Calculations and laboratory worksheets |
| **Primers** | primer sequences | Tm, %GC, dimers and coverage |
| **Sanger sequencing** | `.ab1` chromatograms | Quality trimming and forward/reverse consensus |
| **Phylogenetic tree** | FASTA sequences | Neighbor-Joining tree, exportable to Newick |

Figures can be adjusted on the page (text, colors, size) and downloaded as SVG,
PDF, PNG or TIFF. The analysis can be saved to a session file and summarized in a
report with the SHA-256 fingerprint of every file used.

## Are the calculations reliable?

The statistics are written in JavaScript. Level A and B methods are compared with
their R package in the [repository tests](tests/README.md) (in Spanish), and the
app tells you on screen when a result is level B or C:

| Level | Meaning | Examples |
|---|---|---|
| **A** | Gives the same number as R | Shannon, Simpson, Pearson, Spearman, PERMANOVA pseudo-F |
| **B** | Same method, checked against R; permutation p-values vary by chance | LinDA, PERMANOVA, PERMDISP, RDA, CCA, dbRDA, UPGMA |
| **C** | Inspired by another tool, not a reproduction of it | LEfSe-style panel, Random Forest importance |

For alpha diversity, PERMANOVA, RDA/CCA/dbRDA, correlogram, tree, volcano plot, LinDA and IndVal
you can **download the R script** that repeats the analysis with the same data.

## Limits

- **It does not process reads.** It starts where QIIME 2 or DADA2 end.
- **PERMANOVA** accepts covariates and blocks (several samples from the same pile,
  plant or animal), but no interactions between variables. PERMDISP does not take
  blocks into account.
- **RDA and dbRDA** come with a permutation test, with an optional block; CCA does not.
  dbRDA draws the same model as PERMANOVA, so it adds no evidence. When some variables
  are constant within blocks and others change, no p-value is computed.
- **The co-occurrence network is exploratory.** It uses the CLR scale and corrects the
  p-value for the number of pairs, but it does not separate the effect of groups or
  time, and it corrects less well below 30 taxa. The matrix uses percentages, uncorrected.
- **Controls and cleaning** suggests and you decide. With few blanks it detects little,
  and it does not correct barplots, alpha or beta already computed in QIIME 2.
- **UniFrac** is drawn if you load the QIIME 2 matrix, but it is not computed here.
- BIOM tables can have up to 10 million cells (taxa × samples).
  For FASTQ, a subsample of 200,000 reads is analyzed, adjustable.

For what is missing here, other tools exist:
[QIIME 2](https://qiime2.org) and [RAPID](https://doi.org/10.1093/bioinformatics/btag688)
start from the reads, and
[SimpleMicrobiome](https://doi.org/10.71150/jm.2606011) builds networks with
methods for compositional data. Kan et al. (2026) compare
[eight web applications](https://doi.org/10.3389/fmicb.2025.1711000) of this kind.

## Privacy

No analytics, no cookies and no requests to third parties: the page only
downloads its own code, its fonts and the example data, and a
Content-Security-Policy enforces this in the browser. Only the links you click
lead outside. One of them sends data: the BLAST in the Sanger sequencing module
sends the selected sequence to NCBI, and warns you first. More in the
[privacy page](https://bioincodeee.github.io/BioInCode/privacidad.html).

It works offline after the first visit and can be installed as an
app from the footer.

## Running it locally

```bash
git clone https://github.com/BioInCodeee/BioInCode.git
cd BioInCode
python3 -m http.server 8000
# open http://localhost:8000
```

There is nothing to install or build. It has to be served over HTTP: if you open
`index.html` with a double click, the browser blocks the modules.

## Example data

[`datos-ejemplo/`](datos-ejemplo/README.md) (in Spanish) contains an excerpt of a real
16S microbiome study (42 samples, 14 groups) with the group, sample and
variable names replaced by generic ones. It also shows what shape each file
should have. [`recursos/`](recursos/README.md) (in Spanish) provides templates of QIIME 2
and R scripts.

## Cite, report a bug and contribute

- **Cite:** GitHub's "Cite this repository" button, or [`CITATION.cff`](CITATION.cff).
  Also cite the method you use; for differential abundance computed here,
  Zhou, H., He, K., Chen, J., & Zhang, X. (2022). LinDA: linear models for
  differential abundance analysis of microbiome compositional data. *Genome
  Biology, 23*, 95. <https://doi.org/10.1186/s13059-022-02655-5>
- **Bugs and suggestions:** [open an issue](https://github.com/BioInCodeee/BioInCode/issues)
  or write to bioincode.info@gmail.com. Do not attach unpublished data: the
  first rows with invented names are enough.
- **Code:** structure, tests and technical notes in
  [`docs/DESARROLLO.md`](docs/DESARROLLO.md) (in Spanish).

## License

[MIT](LICENSE). It includes [jsfive](js/vendor/jsfive/README.md) to read HDF5 and the
fonts in [`fonts/`](fonts).
