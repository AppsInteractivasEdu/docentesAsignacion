# APLICATIVO 2.0 — Asignación Docente · Licenciaturas

Herramienta de apoyo del Departamento de Pedagogía y Didáctica para proponer, revisar y aprobar la asignación docente de los componentes Pedagógico, Didáctica de las Disciplinas y Práctica Pedagógica Investigativa (PPI). Esta versión incorpora la **Fase 7** (continuidad 2026-II → 2027-I) y un rediseño visual.

## Cómo abrirla
- **Windows:** doble clic en `Abrir_aplicacion_Windows.bat`. Usa Python si está instalado; si no, usa `servidor.ps1` (PowerShell, sin instalar nada). Abre `http://localhost:8765`.
- **Directo:** abrir `index.html` en Chrome o Edge (funciona sin internet; la tipografía Inter/Plus Jakarta Sans requiere conexión la primera vez y, si no hay, se usa una fuente del sistema).
- La primera vez se crea el usuario Administrador. Los datos (usuarios, decisiones) se guardan **en el navegador y por dirección**: `file://` y `localhost:8765` son almacenes distintos. Use siempre la misma forma de abrirla o restaure un respaldo `.json`.

## Asignación 2027-I (oferta de grupos definida por los directores de programa)
En la pestaña **Asignación docente** hay un selector **Vista**: «Planes de estudio» (todas las asignaturas de los planes, como siempre) y **«Asignación 2027-I»**.
- Esta vista muestra **únicamente** lo que cada director de programa definió en el aplicativo de Perfiles Docentes (panel «Oferta de grupos 2027-I»): **un curso por cada grupo ofertado**. Las asignaturas marcadas «SIN OFERTAR» (y las que aún no se han definido) no aparecen.
- Solo permite los filtros de **programa** y **componente**.
- Cada grupo se trata como una asignatura aparte: perfil requerido, antecedente 2026-II, propuesta de docente, alternativas, aprobación y decisiones manuales. Se **prefiere proponer docentes distintos** en cada grupo de una misma asignatura; el mismo docente solo se repite si no hay otro candidato y le caben las horas (tope de carga). Las decisiones manuales de un grupo se conservan si el director cambia después el número de grupos; la homologación de perfil de una asignatura vale para todos sus grupos.
- Se actualiza **en tiempo real**: lee la colección `ofertas2027I` de Firestore (`js/oferta.js`: SDK de Firebase con `onSnapshot`). **La colección es privada**: cada director solo ve la de su programa y solo la cuenta del Director de Departamento (`adminpedagogia@unimagdalena.app`) ve todas, por lo que esta vista pide iniciar sesión con esa cuenta una sola vez por equipo (botón «🔑 Iniciar sesión» junto al selector; la sesión queda guardada y la contraseña no se almacena aquí). Requiere internet; sin sesión la vista no muestra grupos. Guarda una copia local para abrir sin conexión. El indicador junto al selector muestra el estado de la sincronización, y «Avance por programa» cuántas asignaturas ya definió cada director.
- Los Excel que se descargan estando en esta vista llevan las columnas **Grupo** y **Acuerdo académico**, y el nombre del archivo empieza por `Oferta_2027-I_`.
- El resto de las pestañas siguen trabajando con los planes de estudio.

## Regenerar los datos base (`data/datos_base.js`)
Ese archivo (no editar a mano) se genera con:
```
cd scripts
npm install        # solo la primera vez
node generar.js    # lee la carpeta padre del proyecto (o la que se le pase como argumento)
```
Lee de la carpeta indicada: `*plan*.xlsx` (plan de estudios), el archivo de formación académica (`*formaci*.xlsx`) y el de experiencia (`*experiencia*.xlsx`) de los profesores.

**Los perfiles docentes por asignatura (pregrado, posgrado, experiencia, competencias, idoneidad) ya NO se leen de los `.docx` "Perfil docente *.docx".** Se leen en vivo desde `perfilesPublicos`, una colección pública de solo lectura en el Firestore del aplicativo [perfiles-docentes](https://appsinteractivasedu.github.io/PerfilesdeProgramas/) (ver `scripts/perfiles_firebase.js`). Así siempre se usa el último texto aprobado por el Director de Departamento en ese aplicativo, sin pasos manuales ni archivos Word que mantener sincronizados. Requiere conexión a internet al generar; no necesita credenciales (la colección es de lectura pública).

**Asignaturas de otros componentes que el Departamento sí asigna:** Didáctica de la Lengua Materna (Lic. en Educación Infantil) figura en el plan como «Saberes Específicos y Disciplinares» y se trata como Didáctica de las Disciplinas (`EXCEPCIONES_COMPONENTE` en `js/engine.js`).

## Archivos nuevos o modificados en la Fase 7
| Archivo | Cambio |
|---|---|
| `js/engine.js` | Reglas de continuidad, progresión cíclica de PPI, pregrado en PPI, carga institucional total, nuevos estados |
| `js/fase7.js` | Indicadores y alertas de continuidad (integrados en «Asignación docente») |
| `js/reportes.js` | Hojas «COMPARATIVO 2026-II vs 2027-I», «NO ASIGNADOS 2026-II», «AUTORIZACIONES PPI» |
| `js/app.js`, `index.html`, `css/app.css` | Carga de archivos de la Fase 7, nuevas vistas y rediseño |

## Formato del archivo «Asignación Docente 2026-2.xlsx»
Hoja preferida **CONSOLIDADO** (si no existe, se leen todas). Columnas requeridas: `PROGRAMA`, `NUMERO` (identificación, se cruza con la base de profesores), `DOCENTE`, `ASIGNATURA`. Se usan además `PERIODO`, `GRUPO` y `COD. MAT`.

**Actualización de la base de profesores en los navegadores:** el navegador guarda su propia copia de los datos. Al ingresar, si la base de profesores guardada es una versión anterior de la publicada (copia de una base de GitHub, no un archivo cargado por el usuario), se reemplaza automáticamente por la publicada y se avisa con un mensaje. Las decisiones, el historial y los usuarios no se tocan. Si el usuario cargó su propio archivo de formación o experiencia, no se modifica. Al publicar una base nueva, no hace falta hacer nada más; solo si una base publicada antes de esta función no está en la lista `BASES_PROF_ANTERIORES` de `js/app.js` habría que añadirla.

## Archivo opcional de carga institucional 2027-I
Primera hoja con una columna de identificación (`IDENTIFICACIÓN`, `CEDULA`, `NUMERO` o `DOCUMENTO`) o de nombre (`NOMBRE`/`DOCENTE`) y una columna `HORAS` con las horas ya comprometidas en otras unidades académicas.

## Reglas aplicadas (Fase 7)
- Continuidad: se propone al profesor de 2026-II solo si acredita el perfil vigente (requisitos verificables acreditados) y le queda carga.
- Progresión PPI: nivel n → n+1; PPI VI / Práctica Profesional → PPI I. **En PPI no existe "continuidad" (repetir el mismo nivel): el docente siempre avanza al siguiente nivel.** El docente que venía en el nivel anterior **se propone siempre**, sin exigir ningún requisito del perfil (pregrado, posgrado, experiencia, hoja de vida) — esa validación la hace el Director manualmente al revisar la propuesta ya hecha. El único límite que sigue aplicando es el tope de horas: si no cabe, no se propone automáticamente; el Director puede igual asignarlo a mano con «Seleccionar por progresión» (avisado del exceso de carga), y esa decisión queda registrada con motivo en la trazabilidad. Cuando varios docentes del nivel anterior podrían progresar pero la asignatura solo tiene un cupo, el primero que cabe en horas se propone automáticamente y **los demás no desaparecen**: quedan listados con el mismo botón «Seleccionar por progresión» para que el Director elija manualmente si prefiere a otro.
- PPI en ciclo de dos semestres (Lic. en Literatura y Lengua Castellana, presencial): cada docente permanece dos semestres con su grupo (I→II, III→IV, V→VI). En 2027-I solo van PPI II, IV y VI (Práctica Profesional equivale a VI): las I, III y V no reciben propuesta. En la Asignación 2027-I, cada grupo se propone al docente que acompañó ese mismo número de grupo en 2026-II, y un docente acompaña un solo grupo. Los programas con esta regla están en `PPI_CICLO_DOS_SEMESTRES` (`js/engine.js`).
- Pregrado primero (componentes Pedagógico y Didáctica de las Disciplinas, y PPI fuera de una cadena de progresión): solo se proponen y sugieren docentes con pregrado afín. Sin pregrado afín se evalúa el posgrado, pero no se asigna: queda «Pendiente de autorización del Director» y el Director decide manualmente.
- Variedad de sugeridos: la lista «Sugerido 1–5» respeta primero el nivel de cumplimiento; dentro de cada nivel solo compiten los candidatos a menos de 20 puntos del mejor (`DIVERSIDAD_MARGEN`) y entre ellos se prefiere a quien menos veces se ha sugerido (`DIVERSIDAD_PESO`, sin tope). Las asignaturas con menos candidatos idóneos eligen primero. No cambia al docente propuesto, solo las listas de sugeridos.
- Antecedente del componente Pedagógico (Plan anterior): estas asignaturas son transversales y en el histórico 2026-II suelen quedar registradas bajo «Facultad Ciencias de la Educación», no bajo cada licenciatura. Por eso, además de buscar en el propio programa, la continuidad también revisa esas filas de Facultad (con las mismas reglas de afinidad de perfil que cualquier continuidad — PPI no se ve afectado por esto, conserva su propia restricción de progresión por nivel).
- Continuidad: el docente de 2026-II continúa solo si su pregrado es afín y cumple el resto del perfil; si no, se sugieren otros docentes.
- Carga total máxima de 8 h = horas de esta propuesta + horas comprometidas en otras unidades.
- Práctica final (PPI VI / Práctica Profesional) en la Asignación 2027-I: si un grupo se reparte entre varios docentes distintos, los créditos se dividen en partes iguales entre ellos. En las demás asignaturas cada docente carga la totalidad. Si la parte de cada uno supera el tope (p. ej. 18 créditos entre 2 = 9 h), no se propone automáticamente, se marca «supera tope» y el Director de Departamento puede asignarla manualmente.
- Equivalencia para la continuidad (`EQUIV_HISTORICO` en `js/engine.js`): en el plan de transición «Diseño Curricular y Evaluación del Aprendizaje» cuenta como la «Evaluación del Aprendizaje» dictada en 2026-II, de modo que quien la dictó (p. ej. Alexander Luis Ortiz Ocaña, Educación Campesina y Rural) se propone por continuidad. Para añadir otra equivalencia basta agregar una fila a esa lista.
- Validación de una progresión de PPI que el sistema propone aunque el docente «No cumple» el perfil: el panel de detalle muestra el botón **«✓ Aprobar por progresión»** (pide motivo, queda registrado y deja la asignación «aprobada»). «Aprobar asignación» solo aparece cuando el docente cumple al menos parcialmente el perfil.
- Prácticas cuya carga propia supera el tope (p. ej. PPI V de Educación Infantil plan anterior, 10 h, y Práctica Profesional, 15 h): se **conserva la progresión** y se propone al docente del nivel anterior ignorando el tope de 8 h, porque el Departamento designa para ellas docentes que sí pueden recibir más carga. La fila queda marcada «supera tope», lleva la observación «SUPERA EL TOPE…» y la carga total proyectada del docente; ese docente aparece en el aviso de sobrecarga pero no cuenta como falla en el control de calidad. Solo aplica a PPI/Práctica Profesional (`topePPI` en `js/engine.js`); el resto de asignaturas que superen el tope siguen sin propuesta automática.
- Homologaciones de perfil por defecto (`HOMOLOGACIONES_BASE` en `js/engine.js`): asignaturas que no tienen perfil propio usan el de otra denominación equivalente, decidido por el Departamento. Viven en el código, así que se ven igual en cualquier computador y navegador (no dependen de lo guardado en el navegador). Hoy: «Historia de la Educación y Praxis Pedagógica» (plan de transición, 9 licenciaturas) → «Historia de la Educación y la Pedagogía»; Educación Infantil plan anterior → «Historia de la Educación y la Praxis Pedagógica»; Artes «Didáctica de las Artes Plásticas y Visuales» → «Didáctica de las Artes Plásticas»; Química «Didáctica de la Química I» → «Didáctica de la Química II (Plan de Transición)» (aprobada por el Departamento); Literatura y Lengua Castellana (Distancia), que no tiene documento de perfiles propio y usa los de la presencial: Historia de la Educación y Praxis Pedagógica, y PPI II, IV y VI. Una homologación manual hecha en la aplicación prevalece sobre estas. Para agregar otra, añadir una fila a esa lista.
- Todas las asignaciones son propuestas sujetas a revisión y aprobación académica.
