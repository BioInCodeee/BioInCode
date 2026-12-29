// Qué PERMANOVA ejecutó el usuario en la sesión (columna, covariables, bloque y
// esquema de permutación), para que la frase de Métodos del informe lo cuente.
// Vive en memoria, como reportLog.js.

let used = null;

export function setPermanovaUsed(info) { used = info; }
export function getPermanovaUsed() { return used; }
