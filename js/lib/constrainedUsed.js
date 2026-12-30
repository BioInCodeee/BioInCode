// Último test de RDA o dbRDA de la sesión, para la frase de Métodos del
// informe. Vive en memoria, como permanovaUsed.js; `metadata` sirve para no
// citar un análisis hecho con otros datos.

let used = null;

export function setConstrainedUsed(info) { used = info; }
export function getConstrainedUsed() { return used; }
