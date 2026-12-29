// Columna de unidad con la que se hizo el último test de diversidad alfa (null:
// una fila por muestra), para la frase de Métodos del informe. Vive en memoria,
// como permanovaUsed.js.

let used = null;

export function setAlphaUnitUsed(col) { used = col; }
export function getAlphaUnitUsed() { return used; }
