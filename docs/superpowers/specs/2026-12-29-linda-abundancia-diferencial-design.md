# Abundancia diferencial desde los conteos, con LinDA

Fecha: 29 dic 2026. Estado: pendiente de aprobación.

## Para qué

Quien usa BioInCode sin saber R tiene que poder responder «qué taxones cambian entre mis grupos» a partir de sus conteos, con un método publicado y sin que el azar le llene la tabla de falsos. Hoy el módulo de abundancia diferencial solo dibuja tablas calculadas fuera, y la aproximación propia de ANCOM-BC se retiró el 29 dic 2026 (110 géneros falsos de media con las etiquetas del ejemplo barajadas, 14 grupos).

## Qué hará

1. **Calcular desde los conteos** en `#/diferencial`. El usuario elige tabla de conteos, columna de grupo, grupo de referencia, covariables y bloque. El resultado entra en el volcano, lollipop, mapa de calor y comparación que ya existen.
2. **LinDA** (Zhou et al., arXiv 2104.00242): CLR en log2, mínimos cuadrados por taxón, sesgo restado con la moda de los coeficientes, t con n−p grados de libertad y BH. Ceros según el artículo: pseudoconteo 0,5, o imputación proporcional a la profundidad si esta se asocia al grupo (p ≤ 0,1).
3. **Más de dos grupos:** cada grupo contra la referencia, y además un contraste F global por taxón. Nunca se elige el grupo mirando los datos. BH se aplica a todos los contrastes que se muestran juntos.
4. **Diseño:** covariables y bloque como efectos fijos. Las réplicas técnicas se suman por unidad biológica antes de ajustar, si el usuario indica la columna de la unidad.
5. **Prueba de etiquetas barajadas:** 200 repeticiones, dentro de cada bloque si lo hay. La pantalla dice cuántos taxones salen con las etiquetas reales y cuántos de media con las barajadas.
6. **Avisos:** profundidad media entre grupos con razón mayor de 1,35; menos de 3 unidades por grupo; menos de 50 taxones; grupo y bloque o covariable confundidos (en este caso no se ajusta y se explica por qué).
7. **Panel de taxa candidatos:** LinDA (F global) ocupa el sitio de ANCOM-BC en el selector y en el consenso.
8. **Script de R** equivalente con el paquete LinDA, en los cinco idiomas, incluida la variante con efecto aleatorio.

## Qué no hará

- Modelos mixtos en el navegador. Para medidas repetidas o submuestras anidadas se ofrecen la suma por unidad y el script de R.
- Reimplementar DESeq2 o ANCOM-BC2.
- Prometer que LinDA acierta siempre: el aviso de equivalencia y la prueba de barajado quedan a la vista.

## Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **LinDA en JavaScript (elegido)** | Publicado, admite covariables, se comprueba contra R, milisegundos por ajuste | Con efectos fuertes puede inflar el FDR |
| R completo en el navegador | Resultado idéntico al paquete | Descarga grande y muchas dependencias que compilar |
| Kruskal-Wallis sobre CLR | Muy simple | Sin covariables ni bloques, sin corrección del sesgo |

## Lo medido con el prototipo

Datos de ejemplo, 242 géneros con prevalencia ≥ 10 %, F global, 200 barajados:

| Diseño | Etiquetas reales | Barajadas, media | Barajados con algún falso |
|---|---|---|---|
| 14 grupos, n=3 | 185 | 1,5 | 29 % |
| 6 grupos | 176 | 1,0 | 25 % |

El 25-29 % supera el 5 % nominal. Sin la corrección del sesgo baja al 10-17 %, así que parte procede del error al estimar la moda, que la t no incluye. Quitarla dejaría de ser LinDA y perdería el control cuando cambian muchos taxones, por eso se mantiene y se enseña el barajado.

## Cómo se comprueba

- Contra el paquete LinDA de R (biblioteca aparte, solo para generar valores de referencia): dos grupos, varios grupos, covariable, bloque y las dos vías de ceros. Tolerancia 1e-6 en coeficientes sin corregir y errores estándar; la de la corrección del sesgo se fija al medir la diferencia y se documenta.
- Prueba permanente de barajado: falla si la media de falsos con 14 grupos pasa de 5. El método retirado daba 110.
- Navegador: cálculo desde conteos, cada aviso, volcano resultante y exportación.
- El paquete de R es GPL-2: se implementa desde el artículo, sin copiar su código.

## Decisiones tomadas por Claude, corregibles

- Prevalencia mínima por defecto 10 %, visible y editable.
- El cálculo va en un worker para no bloquear la página.
- La referencia por defecto es el grupo cuyo nombre parece un control; si no hay ninguno, el primero por orden alfabético.
- `js/lib/ancomBC.js`, su prueba y sus textos se borran al entrar LinDA.
