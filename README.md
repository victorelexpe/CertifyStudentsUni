# upmCertificados

Plataforma para emitir certificados de cursos universitarios y comprobar que son auténticos. La huella de cada certificado se guarda en una blockchain permisionada (Hyperledger Fabric), de modo que cualquier cambio posterior se detecta.

Nació en 2021, durante las primeras prácticas de Victor Elexpe, y se renovó por completo en 2026. La versión original se conserva en la etiqueta [`v0-2021`](https://github.com/victorelexpe/CertifyStudentsUni/tree/v0-2021). No es un servicio oficial de la Universidad Politécnica de Madrid.

![Portada](docs/portada.png)

**¿Vas a usarla?** La [guía de uso](#guía-de-uso) explica paso a paso qué hace cada persona. Este documento es para quien quiera probarla, instalarla o entender cómo está hecha.

## Probarlo

Solo hace falta [Node.js](https://nodejs.org) 22.22.2 o posterior. La primera vez necesita conexión para descargar MongoDB.

```bash
git clone --depth 1 https://github.com/victorelexpe/CertifyStudentsUni.git
cd CertifyStudentsUni
npm ci
npm run demo
```

Abre <http://localhost:3001> y entra como **Carmen Ruiz**. En «Seguridad en sistemas y redes» hay dos alumnos listos para certificar: pulsa «Revisar y emitir», comprueba cómo quedará cada certificado y emítelos. Después entra como **luis.martin** para descargar su certificado y comprobarlo. Como **ana.garcia**, crea un enlace en «Certificados» → «Compartir certificados» y ábrelo como lo vería una empresa. Con **Elena Vega**, responsable de la escuela, se ven todos sus cursos, profesorado y certificados. En «Visualización de datos» tiene por aprobar un cambio en los datos académicos, y en «Programas» puede proponer el certificado de Ana, que **Isabel Montes** aprueba desde el rectorado. Ella tiene además por firmar el certificado de una microcredencial, y **Andrés Molina** decide en la Comisión sobre otra nueva.

La demo usa cuentas ficticias y un registro local en lugar de la blockchain, y pierde los datos al cerrarse.

| Escuela, vista del responsable | Curso, vista del profesor |
|---|---|
| ![Escuela](docs/escuela.png) | ![Curso](docs/profesor.png) |
| **Comprobación pública** | **Certificado en PDF** |
| ![Comprobación](docs/verificacion.png) | ![Certificado](docs/certificado.png) |

## Guía de uso

El manual está en la propia web, en `/guide`, en español e inglés y sin necesidad de cuenta. Se abre desde «Guía», en la cabecera, y tiene un apartado para quien comprueba un certificado, otro para el alumnado, el profesorado, la escuela, la Comisión y el rectorado, y preguntas frecuentes.

![Guía de uso](docs/guia.png)

Los textos están en [`src/guide.ts`](src/guide.ts). Los nombres de los botones se toman de la interfaz, y un test avisa si alguno deja de existir.

## Cómo funciona

```mermaid
flowchart LR
  U[Alumnado y profesorado] --> A[Aplicación<br>Next.js y TypeScript]
  V[Cualquier persona<br>con el QR] --> A
  A -->|inicio de sesión SAML u OAuth2| K[Universidad<br>o FIWARE Keyrock]
  A -.->|lee alumnos y avance| L[Moodle]
  A -->|cursos y certificados| M[(MongoDB)]
  A -->|huella y estado| F[Hyperledger Fabric]
```

1. El responsable de cada escuela da de alta a su profesorado y sus carreras.
2. El profesor crea un curso, importa la lista de alumnos y lleva el progreso de la clase en un cuaderno.
3. Si el curso lleva datos académicos (horas, créditos, nivel…), el responsable los aprueba antes de que salgan en los certificados.
4. Cuando un alumno termina, el profesor ve cómo quedará su certificado, revisa el nombre y emite. La aplicación guarda una copia de los datos del certificado y registra su huella SHA-256 en Fabric.
5. El alumno descarga un PDF con un código QR y, si quiere, una credencial digital firmada. También puede reunir los certificados que elija en un enlace.
6. Al verificarlo, la huella se calcula de nuevo y se compara con la de Fabric. El resultado puede ser válido, revocado, pendiente, no aprobado, no fiable, en revisión o no encontrado.

### Escuelas y carreras

- **Cada curso pertenece a una escuela**, que aparece en el certificado, en su huella y en las credenciales digitales. El emisor sigue siendo la universidad.
- **El responsable** ve todos los cursos, certificados e historial de su escuela, añade o quita profesorado, aprueba los datos académicos y puede pasar un curso a otro profesor. No cambia el progreso ni emite ni revoca en cursos de otros.
- **El profesorado** solo ve sus cursos, y puede estar en varias escuelas. Si se le quita de una, pierde el acceso al momento; los certificados que emitió siguen siendo válidos.
- **Las carreras** ordenan el catálogo: cada alumno ve primero los cursos de la suya, pero puede matricularse en cualquiera. Un curso puede ser de varias carreras de su escuela.

Las escuelas y sus responsables solo se dan de alta desde el servidor:

```bash
npm run escuela -- ETSIINF "E.T.S. de Ingenieros Informáticos" "Nombre Apellidos" correo@example.com "Grado en Ingeniería Informática"
```

El responsable y el profesorado necesitan además el rol `Professor` en Keyrock, y entrar con el mismo correo con el que se les dio de alta. Los certificados anteriores a las escuelas se siguen comprobando igual.

### Certificados de programa

Un programa reúne varios cursos de una escuela, obligatorios y optativos («estos dos y uno de estos tres»). Puede ser un curso académico completo o una especialización. El alumno ve su avance y, cuando lo completa, el responsable propone un certificado que enumera los cursos y el rectorado lo aprueba.

```mermaid
flowchart LR
  P[Escuela<br>propone] -->|firma de Org1| F[Hyperledger Fabric]
  R[Rectorado<br>aprueba o rechaza] -->|firma de Org2| F
  F --> V[Certificado válido]
```

- **Doble firma.** Escuela y rectorado son organizaciones distintas en Fabric y cada una firma con su clave. El contrato impide que una misma organización proponga y apruebe, y la plataforma impide que lo haga una misma persona. Sin la segunda firma, la comprobación pública nunca da el certificado por bueno.
- **El rectorado firma lo que ve**: solo puede aprobar si los datos conservan la huella propuesta y todos los cursos siguen en vigor. Si rechaza, indica el motivo y la escuela puede proponer otro.
- **También por grupos.** Las propuestas iguales de un curso o programa se revisan juntas: el rectorado comprueba los datos comunes y los nombres, desmarca las dudosas y firma las demás. Cada certificado lleva su propia firma, y si una falla las otras siguen.
- **Solo cuentan los cursos con certificado en vigor**, y antes de proponer se comprueba cada uno contra el registro.
- **Su huella incluye las de todos sus cursos**: no se puede añadir, quitar ni cambiar ninguno sin que se note.
- **Si después se revoca un curso**, la comprobación pública del programa pasa a «pendiente de revisión» y el responsable recibe el aviso en su lista. Revocarlo es decisión suya y no necesita al rectorado.

Las personas del rectorado se dan de alta desde el servidor, y necesitan también el rol `Professor` en Keyrock:

```bash
npm run rectorado -- "Nombre Apellidos" correo@example.com
npm run rectorado -- --comision "Nombre Apellidos" correo@example.com   # Comisión de Títulos Propios
npm run rectorado -- --quitar correo@example.com
```

Es un reconocimiento propio, no un certificado académico oficial: no lleva notas, y los créditos que muestra describen la carga de trabajo, no son de un título.

### Microcredenciales

Al crear un curso, el profesor elige si es un curso normal o una microcredencial. Una microcredencial tiene menos de 15 ECTS, todos los datos académicos y más controles:

```mermaid
flowchart LR
  P[Profesorado<br>la propone] --> S[Escuela<br>la avala] --> C[Comisión de Títulos Propios<br>la aprueba tres años]
  C --> A[Se publica y<br>admite alumnos] --> E[Profesorado<br>propone cada certificado] --> R[Rectorado<br>lo firma]
```

- **No se publica antes de aprobarse**: no sale en el catálogo, no admite alumnos, tampoco importados, y no se puede añadir a un programa.
- **Los certificados llevan lo que aprobó la Comisión.** Un cambio en los datos necesita otra vez el aval y la aprobación; mientras tanto se usa la versión anterior. El nombre y la descripción no cambian desde el aval.
- **Caduca a los tres años.** La escuela puede pedir la renovación durante el último. Si caduca, no entran alumnos nuevos, pero los matriculados pueden terminar y recibir su certificado.
- **Nadie decide sobre lo suyo**: la Comisión no puede aprobar una microcredencial que imparte o ha avalado la misma persona.
- **Doble firma**, como en los programas: sin la del rectorado, la comprobación pública nunca da el certificado por bueno. La fecha de aprobación de la Comisión forma parte de la huella.

Las reglas siguen un resumen de la normativa de formación permanente de la UPM de julio de 2024, pendiente de contrastar con el texto original.

### Entrar con la cuenta de la universidad

Con `AUTH_MODE=saml`, la aplicación usa el inicio de sesión de la propia universidad mediante SAML 2.0, el estándar de las federaciones académicas. La contraseña solo la ve la universidad, que decide si pide un segundo factor.

- **Qué recibe:** `eduPersonPrincipalName`, `mail`, `eduPersonAffiliation` y, si se envían, `givenName` y `sn` (o `displayName`). El identificador se guarda como huella.
- **Rol:** quien es `student` entra como alumno; quien es `faculty`, `staff` o `employee`, como profesor. Quien es ambas cosas entra como profesor solo si una escuela o el rectorado lo dio de alta.
- **Nombre:** el que envía la universidad queda confirmado para los certificados.
- **Seguridad:** solo se aceptan respuestas firmadas, dirigidas a esta aplicación, vigentes, de un solo uso y recogidas por el navegador que empezó a entrar.

Para conectarla, el servicio informático entrega los metadatos de su servidor (`SAML_IDP_METADATA_FILE`) y da de alta los de la aplicación, que se publican en `/auth/saml/metadata`. Si exige peticiones firmadas o envía los datos cifrados, hace falta una clave propia:

```bash
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj "/CN=upmCertificados" -keyout .keys/saml.key -out .keys/saml.crt
```

Para cifrar la clave solo se admite `rsa-oaep-mgf1p`, que los metadatos anuncian. Keycloak usa otro algoritmo si no se le indica.

Cada modo de acceso identifica a las personas a su manera: al pasar de Keyrock a SAML, las cuentas empiezan de cero.

### Traer alumnos y avance de Moodle

Si se configuran `MOODLE_URL` y `MOODLE_TOKEN`, el profesor elige uno de sus cursos de Moodle y ve qué cambiaría antes de aplicarlo: matrículas, nombres y avance.

- **Solo lee.** En Moodle no se cambia nada.
- **Cada profesor ve solo lo suyo.** Antes de mostrar un curso se comprueba que su correo es el de un profesor de ese curso en Moodle.
- **Terminar en Moodle es terminar aquí.** El avance parcial se calcula en proporción. Nunca baja el que ya había ni cambia el de quien ya tiene certificado. Moodle puede tardar unos minutos en dar un curso por terminado.
- **El profesor sigue revisando y emitiendo.** Traer datos no emite ningún certificado.

El curso de Moodle debe tener activada la finalización del curso. Quien administre Moodle crea un servicio web con `core_user_get_users_by_field`, `core_enrol_get_users_courses`, `core_enrol_get_enrolled_users` y `core_completion_get_course_completion_status`, y una cuenta con los permisos de lectura que enumera [`scripts/upm-moodle.php`](scripts/upm-moodle.php).

### Avisos por correo

Si se configuran `SMTP_URL` y `MAIL_FROM`, la plataforma avisa de lo que espera a cada persona:

| Quién | Cuándo |
|---|---|
| Alumnado | Su certificado está listo, o se ha corregido |
| Profesorado | Le aprueban o devuelven los datos de un curso o una microcredencial, o el rectorado rechaza un certificado que propuso |
| Responsables de escuela | La Comisión decide sobre una microcredencial, o el rectorado rechaza un certificado que propusieron |
| Responsables, Comisión y rectorado | Un resumen de lo pendiente, los días laborables desde las ocho: solo si hay algo nuevo, o cada semana mientras siga pendiente |

- **Sin datos de más.** No llevan certificados adjuntos ni nombres de alumnos, solo un enlace. El logotipo va dentro del propio correo, así que nada avisa de cuándo se abre. El motivo de una devolución se incluye tal como se escribió.
- **Nunca frenan una decisión.** Los avisos esperan en una cola. Si el servidor de correo falla, se reintentan hasta diez veces.
- **No dejan copia.** Se borran al enviarse. Los registros de error no guardan direcciones.
- **Se pueden desactivar** en «Avisos por correo», al pie de la web.

Fuera del propio equipo, la conexión con el servidor de correo tiene que ir cifrada. La demo no envía nada: cada cuenta ve en esa misma página lo que habría recibido. Para probar el envío real, `docker compose up -d mailpit` levanta un buzón local en <http://localhost:8025>, con `SMTP_URL=smtp://localhost:1025`.

### El nombre del alumno

Lo confirma la universidad, no el alumno: llega con su cuenta, en la lista que importa un profesor o queda confirmado cuando el profesor lo revisa y emite. Hasta entonces el alumno puede escribirlo. Después solo puede pedir una corrección, que acepta o rechaza cualquier profesor de sus cursos. Los certificados ya emitidos conservan el nombre que tenían.

### Datos académicos

Al crear un curso se puede indicar la carga de trabajo en horas y créditos ECTS, el nivel del Marco Europeo de Cualificaciones, la modalidad, la forma de evaluación y los resultados de aprendizaje. Son datos que la [Recomendación del Consejo de la UE sobre microcredenciales](https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX:32022H0627(02)) pide para que otra institución pueda valorar lo aprendido. La plataforma comprueba que cada crédito equivalga a entre 25 y 30 horas, como fija el Real Decreto 1125/2003.

Salen en el PDF, en la página pública y en las dos credenciales digitales, con los vocabularios oficiales de la UE. Forman parte de la huella, así que no se pueden cambiar después. Un programa suma las horas y los créditos de sus cursos si la escuela los ha aprobado en todos. Los certificados anteriores no cambian.

El profesor los propone y el responsable de la escuela los aprueba o los devuelve con un motivo:

- **Hasta que se aprueban**, el profesor puede emitir certificados, pero salen sin esos datos.
- **Si el profesor los cambia después**, vuelven a revisión. Mientras tanto se usa la última versión aprobada.
- **Nadie aprueba los datos de un curso que imparte**: lo hace otro responsable de la escuela.
- **El certificado dice cuándo los aprobó la escuela**, y la huella incluye esa fecha. En los emitidos antes de existir esta revisión pone que los declara el profesor.

La revisión cubre solo los datos académicos, no el nombre ni la descripción del curso. Los cursos que ya tenían datos necesitan una primera aprobación.

### Compartir certificados

El alumno elige qué certificados enseña, para quién y durante cuánto tiempo (7, 30 o 90 días), y obtiene un enlace y un QR. Quien lo abre no necesita cuenta: ve cada certificado comprobado en ese momento contra el registro, así que una revocación aparece al instante. El alumno sabe cuántas veces se ha abierto y puede anularlo.

La página no incluye los códigos de los certificados ni menciona los que no se comparten. Anular el enlace no borra lo que alguien ya haya visto o capturado.

### Comprobar el PDF

Además del QR y el código, se puede soltar el PDF en la web. Cada descarga lleva una firma de todo el archivo, así que cualquier cambio se detecta, aunque el código siga siendo válido. El archivo no se guarda. La firma solo la comprueba esta plataforma: no es una firma PAdES y Adobe Reader no la muestra. Los PDF descargados antes de existir esta firma, o guardados con otro programa, no se pueden confirmar como originales; basta con descargarlos otra vez.

### El sol de la huella

El escudo de la UPM lleva un sol, y una huella SHA-256 tiene 64 cifras hexadecimales. Cada certificado tiene su propio sol de 64 rayos, cuya longitud marca cada cifra. El mismo sol aparece en el PDF y en la página de verificación; si cambia un solo dato, cambia el dibujo. Es una ayuda visual: la comprobación real compara las huellas completas. El código está en [`src/sol.ts`](src/sol.ts).

### Credenciales digitales

- **Open Badges 3.0**, para el alumno. Es una credencial verificable del W3C firmada como JWT (RS256). Quien la reciba puede comprobar la firma con la clave pública, y saber si está revocada con una lista de estado ([Bitstring Status List](https://www.w3.org/TR/vc-bitstring-status-list/)) que no revela a quién pertenece cada credencial.
- **Europass**, para el profesorado. Es un archivo con el [Modelo Europeo de Aprendizaje](https://github.com/european-commission-empl/European-Learning-Model) (ELM 3). Se descarga **sin sellar**: solo es una credencial europea oficial cuando la institución le pone su [sello electrónico eIDAS](https://europass.europa.eu/en/how-issue-european-digital-credentials-learning), que emite un prestador de confianza. Requiere indicar `ISSUER_LEGAL_ID`.

La clave de firma se crea al arrancar por primera vez en `.keys/credenciales.pem`. Firma también los PDF. Haz copia de seguridad: si se pierde, las credenciales y los archivos ya descargados dejan de poder comprobarse.

### Importar alumnos

Acepta CSV de Moodle o Excel, con coma, punto y coma o tabulador, y hasta 500 alumnos por lista. Antes de guardar muestra qué pasará con cada fila. Quien ya tiene cuenta queda matriculado; el resto se matricula solo la primera vez que entra con ese correo. El nombre de la lista queda confirmado, salvo que el alumno ya tuviera otro confirmado antes.

### Historial e idiomas

Cada curso guarda quién hizo qué y cuándo. No copia los datos del alumno, así que borrar la cuenta también los borra de ahí. El historial está en MongoDB; la prueba de que un certificado se emitió o revocó es la de Fabric.

La web, los avisos y el PDF están en español e inglés. Se elige el idioma del navegador y se puede cambiar en la cabecera. Las traducciones están en [`src/i18n/en.ts`](src/i18n/en.ts), y un test avisa si falta alguna.

### Accesibilidad

La web se ha diseñado para cumplir WCAG 2.1 AA, el nivel que el Real Decreto 1112/2018 exige a las universidades públicas. Todas las pantallas se han revisado con axe-core en ordenador y móvil, y además con teclado, a 320 px de ancho, con más espaciado de texto y en alto contraste. Los certificados son PDF etiquetados que pasan la validación PDF/UA-1 de veraPDF.

Es una autoevaluación: falta probarla con personas que usen lectores de pantalla. El detalle está en `/accessibility`. `npm test` vuelve a pasar axe-core por las páginas principales, salvo el contraste y los tamaños, que necesitan un navegador.

### Decisiones de diseño

- **Sin datos personales en la cadena.** Lo que se escribe en una blockchain no se puede borrar, así que solo se guardan el identificador, la huella, el estado, las fechas y la organización emisora. La huella incluye un valor aleatorio para que no se pueda adivinar el nombre probando combinaciones.
- **El contrato no permite modificar ni borrar.** Solo emitir, proponer, aprobar, rechazar, consultar y revocar, y únicamente revoca la organización que emitió.
- **Fabric manda.** Si MongoDB y Fabric no coinciden, el certificado se muestra como no fiable.
- **Fallos recuperables.** Si Fabric no responde al emitir, el certificado queda pendiente y el profesor puede reintentarlo sin crear duplicados.
- **La web funciona sin JavaScript.** Las páginas se generan en el servidor y los formularios se envían igual; con JavaScript no hace falta recargar y los errores conservan lo escrito.
- **Corrección de errores.** Un certificado no se edita: se sustituye. El profesor ve qué cambia, el antiguo se revoca y se emite otro. Quien compruebe el antiguo, también con un QR impreso, ve un enlace al que está en vigor.

## Ponerla en producción

La [guía de instalación](despliegue/LEEME.md) explica cómo instalarla en un servidor con Docker: un asistente pregunta lo necesario, genera las contraseñas y la deja funcionando con HTTPS. Incluye comandos para revisar la instalación, hacer copias, recuperarlas y actualizar. Se puede empezar un piloto sin blockchain.

Lo que sigue es para desarrollar y probar todas las piezas en un mismo equipo.

## Instalación completa para desarrollo

Requisitos: Node.js 22.22.2 o posterior, Docker, `git`, `curl` y `jq`.

```bash
npm ci
cp .env.example .env         # rellena las contraseñas KEYROCK_*
docker compose up -d         # MongoDB, Keyrock y buzón de pruebas
npm run keyrock:setup        # crea la aplicación, los roles y tres cuentas de prueba
                             # copia en .env las dos líneas que muestra
npm run fabric:up            # red Fabric de pruebas y contrato
npm run escuela -- ETSIINF "E.T.S. de Ingenieros Informáticos" "Profesora de prueba" profesora@example.com
npm run rectorado -- "Rectorado de prueba" rectorado@example.com
npm run build
npm start
```

Para desarrollar, `npm run dev` aplica los cambios al guardar.

Keyrock tarda unos segundos en arrancar la primera vez. Las cuentas son `profesora@example.com`, `rectorado@example.com` y `alumno@example.com`, con la contraseña de `KEYROCK_TEST_PASSWORD`.

Para pararlo conservando los datos: `docker compose stop` y `npm run fabric:stop`. Para reanudarlo: `docker compose up -d` y `npm run fabric:up`.

Si cambia la versión de `chaincode/package.json`, `npm run fabric:up` actualiza el contrato sin perder los registros. Las instalaciones anteriores a la doble firma deben añadir `FABRIC_RECTORATE_CRYPTO_PATH` a su `.env` (está en `.env.example`).

`npm run fabric:down` elimina la red y **borra sus registros**, así que los certificados anteriores dejarán de ser verificables.

### Probar con un servidor de identidad y un Moodle

`npm run upm:up` levanta en Docker un Keycloak y un Moodle de prueba con cuentas ficticias, y guarda la configuración en `.upm/env`. Usa Fabric y MongoDB como la instalación completa, pero con otra base de datos.

```bash
npm run upm:up               # la primera vez tarda unos minutos
npm run upm:escuela -- ETSIINF "E.T.S. de Ingenieros Informáticos" "Carmen Ruiz" profesora@example.com
npm run upm:start            # http://localhost:3003
```

Las cuentas son `profesora`, `ana` y `luis`, con la contraseña `UPM_TEST_PASSWORD` de `.upm/env`. Para pararlo, `npm run upm:stop`.

## Tests

```bash
npm test                     # compila la aplicación y la prueba
npm --prefix chaincode ci
npm run test:chaincode       # contrato
npm run test:fabric          # contra la red real; requiere fabric:up
npm run lint
npm run typecheck
bash scripts/probar-instalacion.sh   # instala la imagen desde cero; antes, docker build -t certificados:local .
```

## Estructura

| Ruta | Contenido |
|---|---|
| `src/app` | Páginas públicas, de alumnado, de profesorado, de escuela, de la Comisión, de rectorado y acceso, con sus acciones |
| `src/components` | Piezas comunes de la interfaz |
| `src/access.ts` | Permisos: los comprueba cada página y cada acción |
| `src/services` | Certificados, credenciales digitales, listas de alumnos, PDF, acceso (SAML y Keyrock), Moodle, avisos por correo y registro (Fabric o local) |
| `src/guide.ts` | Textos de la guía de uso |
| `src/i18n` | Idiomas |
| `src/models` | Modelos de MongoDB |
| `chaincode` | Contrato inteligente |
| `despliegue` | Instalación en producción: servicios, comandos y guía |
| `scripts` | Asistente y revisión de la instalación, demo, alta de escuelas, del rectorado y de la Comisión, configuración de Keyrock, red de Fabric y servidores de prueba |

## Límites conocidos

- El acceso SAML y la conexión con Moodle se han probado con servidores propios, no con los de la UPM. Falta confirmar qué atributos envía y qué permisos concede.
- «Salir» cierra la sesión de la aplicación, no la de la universidad. En un ordenador compartido hay que cerrar también el navegador.
- Los alumnos de Moodle se traen cuando el profesor lo pide; no hay sincronización automática. Se relacionan por el correo, que debe ser el mismo en ambos sitios.
- Los avisos por correo se han probado con un buzón local, no con el servidor de la UPM. No avisan de las revocaciones, las peticiones de cambio de nombre ni la caducidad de una microcredencial.
- El enlace de un certificado corregido a su sustituto lo guarda la plataforma, no la blockchain. Antes de mostrarlo se comprueba que el nuevo es auténtico. Los enlaces que el alumno había compartido no pasan al nuevo: tiene que crear otro.
- Al corregir un certificado de programa o de microcredencial, el alumno no tiene ninguno en vigor hasta que firma el rectorado.
- La red de Fabric es la de pruebas oficial: dos organizaciones en un mismo equipo. En producción, cada institución tendría sus propios nodos y claves.
- Aquí un mismo servidor guarda las claves de la escuela y del rectorado. La doble firma protege de errores y abusos de las personas, pero no de quien controle ese servidor: para eso, el rectorado tendría que firmar desde uno propio.
- La fecha de emisión de un certificado de programa o de microcredencial es la de la propuesta, porque forma parte de la huella que firman ambos. La de aprobación se muestra en la página pública.
- Las escuelas comparten una sola organización en Fabric: la separación entre ellas la aplica la plataforma, no la blockchain.
- El nombre confirmado es el que da por bueno un profesor: la plataforma no lo contrasta con el DNI ni con la secretaría.
- Al borrar la cuenta, el alumno elige entre borrar también sus certificados, y entonces en Fabric solo queda la huella, o conservarlos. Si los conserva, se guardan con su nombre y el identificador de su cuenta de acceso, el profesor los puede revocar y el alumno los recupera si vuelve a entrar.
- En un curso normal, la aprobación de los datos académicos es un control interno de la escuela.
- Las reglas de las microcredenciales salen de un resumen de la normativa de la UPM, no del texto original, y los tres cursos de vigencia se cuentan como tres años desde la aprobación. La plataforma registra el aval y la aprobación, pero no comprueba la memoria académica y económica, el profesorado ni el sistema de calidad. Una microcredencial solo es oficial si la UPM la aprueba y la inscribe en su registro.
- La Comisión aprueba dentro de la plataforma: su decisión no se firma en Fabric, aunque su fecha queda en la huella de cada certificado.
- Una credencial digital de programa solo indica si se ha revocado el propio programa. Si se revoca uno de sus cursos, el aviso está en la página pública.
- La instalación de producción se ha probado en un solo servidor, no en los de la UPM. La conexión desde ella a una red de Fabric con varios servidores no se ha probado.
- Las copias de la instalación incluyen la base de datos y las claves, pero no los registros de Fabric.
- El QR y las credenciales usan `PUBLIC_URL`: con `localhost` solo se comprueban en el mismo equipo.
- Una credencial digital ya descargada sigue siendo válida aunque el alumno borre su cuenta, porque no depende de la base de datos.

## Imagen

Los colores, las tipografías (Libre Franklin y EB Garamond, con licencia OFL) y los logotipos proceden del [Manual de Identidad Gráfica de la UPM](https://www.upm.es/gsfs/SFS21934) de noviembre de 2024. La marca pertenece a la Universidad Politécnica de Madrid, y su uso fuera de este proyecto académico requiere su autorización.

Como indica el manual, Libre Franklin es la tipografía principal y se usa en toda la interfaz. EB Garamond, la secundaria, queda solo para el certificado.

## Créditos

La versión original (2021) partía de [oauth2-example-client](https://github.com/ging/oauth2-example-client), de Álvaro Alonso y Javier Cerviño (GING, UPM). Usa [FIWARE Keyrock](https://github.com/ging/fiware-idm) e [Hyperledger Fabric](https://github.com/hyperledger/fabric).
