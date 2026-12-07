# Rediseño completo de BioInCode — diseño

Fecha: 7 dic 2026. Estado: aprobado por el dueño el 7 dic 2026 (con los ajustes de abajo). Fase A en curso.

## Intención y por qué

El dueño del proyecto (biología, no desarrolla) percibe la app como poco profesional frente a otras aplicaciones actuales. Lo que sigue viendo «igual» tras la Fase 1 de pintura (tema claro, Inter, sin mascota):

- la navegación lateral izquierda con ~20 entradas,
- los «cuadros» donde se escribe/elige (campos de formulario con caja),
- una portada con mucho texto y sin un logo profesional,
- ninguna animación.

Objetivo: que BioInCode parezca un producto actual y cuidado desde la primera pantalla, y que a quien no programa le guíe en vez de abrumarle. La dirección elegida por el dueño es la propuesta **C («Guiado»)** de `DESIGN-IS-2026-12-07/propuestas/c-guiado.html`, más una **barra buscadora arriba y una hamburguesa** que despliega las secciones (como la barra de pestañas de la propuesta A), tal y como se ve en `d-guiado-menu.html`.

## Objetivos

- Sustituir la barra lateral por una barra superior: hamburguesa + logo + buscador (Ctrl K) + «Informe». La hamburguesa despliega las secciones como píldoras y, al elegir una, sus análisis justo debajo del buscador.
- Portada guiada en 4 pasos (Carga · Revisa · Analiza · Comparte) con titular corto, acción principal clara y rejilla de «¿Qué quieres saber?».
- Logo nuevo: doble hélice sobre cuadrado redondeado con degradado teal→índigo (`DESIGN-IS-2026-12-07/propuestas/_logo.txt`).
- Campos de formulario sin «caja» pesada (estilo suave: relleno ligero, borde que aparece al enfocar, etiqueta clara).
- Animación suave y con sentido (entradas, hover, menú, contadores), desactivada con `prefers-reduced-motion`.
- Figuras legibles (texto ≥ 11 px, leyendas sin recorte, paleta coherente).

## No objetivos

- No cambiar el cálculo, los parsers, la estadística, el modelo de datos (`state.js`), la sesión exportable ni el i18n (se añaden claves, no se rehace).
- No cambiar la **semántica** de los colores de datos (`--cat-*`, `--enriched/--depleted`, estados), validados para daltonismo.
- No renombrar el repo ni su URL (eso lo decide el dueño en GitHub).
- No añadir dependencias, build ni peticiones externas.

## Anti-objetivos (fracaso aunque «funcione»)

- Que el rediseño sea solo pintura: si la navegación o las páginas internas siguen pareciendo la versión anterior, no se cumple el encargo.
- Que la animación estorbe o no respete «reducir movimiento».
- Que se rompa el uso por teclado/lector de pantalla o el móvil.
- Que se pierdan sesiones guardadas o ajustes del usuario.

## Restricciones

- JS vanilla, módulos ES, sin build, cero dependencias; CSP `connect-src 'self'` (cualquier script en línea necesita su hash en la CSP de `index.html`).
- 5 idiomas (es/en/it/de/zh): todo texto nuevo es clave i18n con paridad (`tests/i18n-parity.mjs`).
- Los tests (127) dependen de selectores actuales: `#sidebar`, `.ql-nav-item`, `.ql-nav-group-label`, `.ql-brand`, etc. Se conservan donde sea posible; donde no, se actualizan con el cambio.
- Contraste ≥ 4,5:1 en texto; foco visible; móvil (≤ 860 px) con el mismo menú en panel completo.
- Sin Node en la máquina de desarrollo del dueño; las pruebas se ejecutan con el Node del entorno temporal (`/tmp/pwenv/.../nodejs_wheel/bin`).

## Enfoques considerados

1. **Todo de golpe** (navegación, portada, formularios, figuras a la vez). Rápido, pero sin puntos de revisión y con todos los tests rotos hasta el final. Descartado.
2. **Por fases, de fuera hacia dentro.** Cada fase termina con capturas y con tests en verde. **Elegido por el dueño.**
3. **Solo la cáscara** (barra superior y portada). Las páginas internas seguirían pareciendo antiguas: contradice el encargo. Descartado.

## Fases

**Fase A — Marco.** Nuevo `shell.js`/CSS: barra superior (hamburguesa, logo, buscador, Informe, idioma/tema en un menú), panel de secciones, panel de análisis por sección, atenuado del fondo, versión móvil. Logo nuevo en barra, favicon, iconos PWA y manifest. Buscador con Ctrl K: lista filtrable de análisis y glosario. La navegación se genera de las mismas `ROUTES`/`GROUPS`; los ajustes de la barra lateral (idioma, tema, densidad, nombre) pasan a un menú de ajustes. Tests de navegación/diseño adaptados.

**Fase B — Portada.** Los 4 pasos como estado de la sesión (el paso actual sale de los datos cargados), titular nuevo, acción principal, rejilla de análisis con miniaturas coloreadas, animaciones de entrada.

**Fase C — Formularios y paneles de módulo.** Estilo nuevo de campos, selectores, deslizadores, botones segmentados y paneles «Controles»; cabecera de módulo coherente con el marco.

**Fase D — Figuras.** Leyendas sin recorte, texto mínimo 11 px, rejilla ligera, etiquetado directo donde quepa, tipografía de figura alineada con la interfaz; misma semántica de color.

Después de cada fase: `node tests/run.mjs` completo en verde (salvo `stats/confidenceellipse`, que ya fallaba antes y depende del entorno), capturas escritorio/móvil y commit en la rama de trabajo.

## Decisiones tomadas por el dueño

- Camino por fases (2); propuesta C con hamburguesa y buscador arriba; secciones de la propuesta A bajo el buscador.
- Quiere un rediseño completo y profesional, no solo cambios de color; animación bienvenida.

## Ajustes del dueño al aprobar

- Tema claro por defecto; el oscuro disponible pero NO el principal.
- Animación muy sutil, «algo que no maree»: solo transiciones cortas (≤ 180 ms) de opacidad/posición, nada continuo ni con bucle.
- El titular de portada («Analiza tu microbioma sin saber programar») le gusta y es lo principal de la portada.

- **Traducciones aplazadas (7 dic 2026):** durante el rediseño los textos nuevos se escriben SOLO en español (`js/i18n/es.js`); en/it/de/zh caen al español por el fallback. Las traducciones se harán después, en una pasada aparte. Consecuencia: `tests/i18n-parity.mjs` informará de claves sin traducir hasta entonces; es esperado y no bloquea. (Las 4 claves del buscador de la Fase A ya llevan traducción en los 5 idiomas; no se retiran.)

## Decisiones mías (a validar)

- Tema claro por defecto, oscuro opcional (ya hecho en la Fase 1 de pintura).
- Animación muy sutil (ver arriba), apagada con `prefers-reduced-motion`.
- Titular de portada «Analiza tu microbioma sin saber programar» (clave i18n nueva).
- El acento de marca pasa del teal a la pareja teal→índigo del logo para el logo y detalles; los botones primarios son tinta oscura (casi negro). Los colores de datos no cambian. Esto exige revisar el test de distancia de color marca/datos (`tests/design-v2.mjs`).
- La mascota y el motivo decorativo del encabezado ya están retirados.
- Rama de trabajo: `renombrar-bioincode` ya existe en local con el commit del cambio de nombre; el rediseño va en ramas por fase encima de ella. El push depende de que el dueño autentique git en esta máquina.

## Qué queda al constructor

Estructura exacta del menú en móvil, orden de las secciones dentro de la hamburguesa (se parte de `GROUPS`), micro-animaciones concretas, tamaños y radios definitivos, y el detalle de cada estado vacío/de error.
