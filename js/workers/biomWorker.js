// Web Worker (módulo ES) que lee una tabla BIOM. Vive aparte para poder pararlo
// si un archivo manipulado no termina nunca (ver readBiom en js/lib/biom.js).

import { parseBiom } from '../lib/biom.js';

self.onmessage = async (e) => {
  const table = await parseBiom(e.data);
  self.postMessage(table, table.error ? [] : [table.row.buffer, table.col.buffer, table.values.buffer]);
};
