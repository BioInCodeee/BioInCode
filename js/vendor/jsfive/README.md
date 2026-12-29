# jsfive 0.4.2

Lector de HDF5 en JavaScript. BioInCode lo usa solo para leer tablas BIOM 2.1 (`js/lib/biom.js`).

- Origen: https://github.com/usnistgov/jsfive, paquete `jsfive` 0.4.2 de npm.
- `index.js` es `dist/esm/index.mjs` del paquete, sin ningún cambio. Solo se ha renombrado para que cualquier servidor lo sirva como JavaScript.
- sha256 de `index.js`: `f62905261e96f018d2ef572dc8f8076ca9a454307b985cdb8e56f190a18d4741`
- Licencia: dominio público (`LICENSE.txt`). Se basa en pyfive, de Jonathan J. Helmus, con licencia BSD de 3 cláusulas (`LICENSE-pyfive.txt`).
- Dentro va empaquetada pako 2.1.0 (https://github.com/nodeca/pako), con licencia MIT (`LICENSE-pako.txt`) y Zlib.

No se edita a mano. Para actualizarlo se sustituye el archivo entero, se cambian aquí la versión y el sha256, y se pasa `node tests/biom.mjs`.
