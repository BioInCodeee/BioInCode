# Genera tests/fixtures/biom/: tablas BIOM pequeñas e inventadas, y ref.json con
# lo que leen de ellas el paquete `biom` de Python y h5py (lo compara tests/biom.mjs).
#
#   python -I tests/fixtures/biom-fixtures.py     (hace falta biom >= 2.1 y h5py)
#
# Los `mal-*.biom` están estropeados a propósito, y se escriben con h5py porque
# el paquete `biom` no deja guardar una tabla incoherente.
import json
from datetime import datetime
from pathlib import Path

import h5py
import numpy as np
from biom import Table
from biom.util import biom_open

OUT = Path(__file__).resolve().parent / "biom"
OUT.mkdir(exist_ok=True)
FECHA = datetime(2026, 1, 1)
AUTOR = "tests/fixtures/biom-fixtures.py"
TEXTO = h5py.string_dtype("utf-8")


def guarda(tabla, nombre):
    with biom_open(str(OUT / nombre), "w") as f:
        tabla.to_hdf5(f, AUTOR, creation_date=FECHA)


def lee(nombre):
    """Lo que ve el paquete biom: es la referencia, no lo que se quiso escribir."""
    with biom_open(str(OUT / nombre)) as f:
        return Table.from_hdf5(f)


def a_mano(nombre, obs, sam, data, indices, indptr, forma=None, tipo_ids=TEXTO):
    """BIOM 2.1 con lo mínimo, sin pasar por el paquete biom."""
    with h5py.File(OUT / nombre, "w") as f:
        f.attrs["shape"] = np.array(forma or (len(obs), len(sam)))
        f.create_dataset("observation/ids", data=np.array(obs, dtype=object).astype(tipo_ids))
        f.create_dataset("sample/ids", data=np.array(sam, dtype=object).astype(tipo_ids))
        f.create_dataset("observation/matrix/data", data=np.array(data, dtype="f8"))
        f.create_dataset("observation/matrix/indices", data=np.array(indices, dtype="i4"))
        f.create_dataset("observation/matrix/indptr", data=np.array(indptr, dtype="i4"))


# --- tablas buenas ---
conteos = np.array([[0, 12, 3, 0], [7, 0, 0, 1], [150, 2048, 0, 9], [0, 0, 5, 0], [1, 1, 1, 1], [0, 0, 0, 70000]])
otus = [f"otu{i}" for i in range(1, 7)]
muestras = ["M1", "M 2", "constructor", "10"]
linajes = [
    ["d__Bacteria", "p__Firmicutes", "c__Bacilli"],
    ["d__Bacteria", "p__Proteobacteria"],
    ["d__Bacteria"],
    ["d__Archaea", "p__Halobacterota", "c__Methanosarcinia", "o__Ejemplo", "f__Ejemplo", "g__Ñandú"],
    ["Unassigned"],
    ["d__Bacteria", "", ""],
]
con_taxonomia = Table(conteos, otus, muestras, [{"taxonomy": x} for x in linajes])
guarda(con_taxonomia, "conteos.biom")
guarda(Table(conteos / conteos.sum(axis=0), otus, muestras), "relativa.biom")
a_mano("ids-utf8.biom", ["bacteria ñ", "b"], ["Año 1", "样品2"], [5, 6], [1, 0], [0, 1, 2])
# texto de longitud fija, relleno con ceros: así lo guardan los programas de R
a_mano("ids-fijos.biom", ["a", "bbb"], ["S1", "S22"], [5, 6], [1, 0], [0, 1, 2], tipo_ids="S5")

disperso = json.loads(con_taxonomia.to_json(AUTOR, creation_date=FECHA))
(OUT / "conteos-v1.biom").write_text(json.dumps(disperso, ensure_ascii=False), "utf-8")
denso = dict(disperso, matrix_type="dense", data=conteos.tolist())
(OUT / "conteos-v1-densa.biom").write_text(json.dumps(denso, ensure_ascii=False), "utf-8")

# bastante grande para que HDF5 la parta en varios trozos comprimidos
i, j = np.indices((1500, 20))
guarda(Table(np.where((7 * i + 13 * j) % 5 == 0, (i * j) % 997 + 1, 0),
             [f"asv{k}" for k in range(1500)], [f"S{k}" for k in range(20)]), "trozos.biom")

ref = {}
for nombre in ("conteos.biom", "relativa.biom", "trozos.biom"):
    t = lee(nombre)
    md = t.metadata(axis="observation")
    ref[nombre] = {
        "obs": list(t.ids("observation")), "muestras": list(t.ids()),
        "suma": t.sum("sample").tolist(), "sumaObs": t.sum("observation").tolist(), "nnz": int(t.nnz),
        "taxonomia": [m["taxonomy"] for m in md] if md else None,
    }
    if nombre != "trozos.biom":
        ref[nombre]["valores"] = t.matrix_data.toarray().tolist()
for nombre in ("ids-utf8.biom", "ids-fijos.biom"):  # el paquete biom no lee ids con tildes: h5py
    with h5py.File(OUT / nombre) as f:
        ref[nombre] = {eje: [x.decode("utf8") for x in f[ruta]] for eje, ruta in (("obs", "observation/ids"), ("muestras", "sample/ids"))}
(OUT / "ref.json").write_text(json.dumps(ref, ensure_ascii=False, indent=1) + "\n", "utf-8")

# --- tablas malas: 3 taxones × 2 muestras, con un solo defecto cada una ---
O, S, D, I, P = ["a", "b", "c"], ["S1", "S2"], [1, 2, 3, 4], [0, 1, 0, 1], [0, 2, 3, 4]
a_mano("mal-indptr-corto.biom", O, S, D, I, [0, 2, 4])
a_mano("mal-indptr-baja.biom", O, S, D, I, [0, 3, 2, 4])
a_mano("mal-indptr-final.biom", O, S, D, I, [0, 2, 3, 3])
a_mano("mal-indices-fuera.biom", O, S, D, [0, 1, 0, 2], P)
a_mano("mal-indices-negativos.biom", O, S, D, [0, 1, 0, -1], P)
a_mano("mal-indices-faltan.biom", O, S, D, I[:3], P)
a_mano("mal-forma.biom", O, S, D, I, P, forma=(3, 5))
a_mano("mal-repetida.biom", O, ["S1", "S1"], D, I, P)
a_mano("mal-repetido-taxon.biom", ["a", "b", "a"], S, D, I, P)
a_mano("mal-proto.biom", O, ["S1", "__proto__"], D, I, P)
a_mano("mal-id-vacio.biom", O, ["S1", ""], D, I, P)
a_mano("mal-nan.biom", O, S, [1, 2, np.nan, 4], I, P)
a_mano("mal-negativo.biom", O, S, [1, 2, -3, 4], I, P)
a_mano("mal-ceros.biom", O, S, [0, 0, 0, 0], I, P)
guarda(Table([], [], []), "mal-vacia.biom")
a_mano("mal-taxonomia.biom", O, S, D, I, P)
with h5py.File(OUT / "mal-taxonomia.biom", "a") as f:
    f.create_dataset("observation/metadata/taxonomy", data=np.array([["d__Bacteria"]], dtype=object).astype(TEXTO))
# dice tener 200.000 × 1.000 y no guarda ninguna celda: ocupa 5 KB
with h5py.File(OUT / "mal-enorme.biom", "w") as f:
    f.attrs["shape"] = np.array((200_000, 1_000))
    f.create_dataset("observation/ids", (200_000,), dtype=TEXTO)
    f.create_dataset("sample/ids", (1_000,), dtype=TEXTO)
with h5py.File(OUT / "mal-otro-hdf5.biom", "w") as f:
    f["temperatura"] = [20.5, 21.0]
