# upmCertificados

Plataforma para emitir certificados de cursos universitarios y comprobar que son auténticos. La huella de cada certificado se guarda en una blockchain permisionada (Hyperledger Fabric), de modo que cualquier cambio posterior se detecta.

Nació en 2021, durante las primeras prácticas de Victor Elexpe, y se renovó por completo en 2026. La versión original se conserva en la etiqueta [`v0-2021`](https://github.com/victorelexpe/CertifyStudentsUni/tree/v0-2021). No es un servicio oficial de la Universidad Politécnica de Madrid.

![Página de verificación](docs/verificacion.png)

## Probarlo

Solo hace falta [Node.js](https://nodejs.org) 22.22.2 o posterior. La primera vez necesita conexión para descargar MongoDB.

```bash
git clone --depth 1 https://github.com/victorelexpe/CertifyStudentsUni.git
cd CertifyStudentsUni
npm ci
npm run demo
```

Abre <http://localhost:3001>, entra como **Carmen Ruiz** y marca la última tarea de Ana García: se emitirá su certificado. Después entra como **ana.garcia** para descargarlo y verificarlo.

La demo usa cuentas ficticias y un registro local en lugar de la blockchain, y pierde los datos al cerrarse.

| Vista del profesor | Certificado en PDF |
|---|---|
| ![Curso](docs/profesor.png) | ![Certificado](docs/certificado.png) |

## Cómo funciona

```mermaid
flowchart LR
  U[Alumnado y profesorado] --> A[Aplicación<br>Node.js y Express]
  V[Cualquier persona<br>con el QR] --> A
  A -->|inicio de sesión OAuth2| K[FIWARE Keyrock]
  A -->|cursos y certificados| M[(MongoDB)]
  A -->|huella y estado| F[Hyperledger Fabric]
```

1. El profesor crea un curso y marca las tareas que completa cada alumno.
2. Con la última tarea, la aplicación guarda una copia de los datos del certificado y registra su huella SHA-256 en Fabric.
3. El alumno descarga un PDF con un código QR.
4. Al verificarlo, la huella se calcula de nuevo y se compara con la de Fabric. El resultado puede ser válido, revocado, pendiente, no fiable o no encontrado.

### Decisiones de diseño

- **Sin datos personales en la cadena.** Lo que se escribe en una blockchain no se puede borrar, así que solo se guardan el identificador, la huella, el estado, las fechas y la organización emisora. La huella incluye un valor aleatorio para que no se pueda adivinar el nombre probando combinaciones.
- **El contrato no permite modificar ni borrar.** Solo emitir, consultar y revocar, y únicamente revoca la organización que emitió.
- **Fabric manda.** Si MongoDB y Fabric no coinciden, el certificado se muestra como no fiable.
- **Fallos recuperables.** Si Fabric no responde al emitir, el certificado queda pendiente y el profesor puede reintentarlo sin crear duplicados.
- **Corrección de errores.** Un certificado con el nombre mal escrito se revoca, el alumno corrige su nombre y el profesor emite otro.

## Instalación completa

Requisitos: Node.js 22.22.2 o posterior, Docker, `git`, `curl` y `jq`.

```bash
npm ci
cp .env.example .env         # rellena SESSION_SECRET y las contraseñas KEYROCK_*
docker compose up -d         # MongoDB y Keyrock
npm run keyrock:setup        # crea la aplicación, los roles y dos cuentas de prueba
                             # copia en .env las dos líneas que muestra
npm run fabric:up            # red Fabric de pruebas y contrato
npm start
```

Keyrock tarda unos segundos en arrancar la primera vez. Las cuentas son `profesora@example.com` y `alumno@example.com`, con la contraseña de `KEYROCK_TEST_PASSWORD`.

Para pararlo: `docker compose stop` y `npm run fabric:down`. Este último **borra los registros de la red de pruebas**, así que los certificados anteriores dejarán de ser verificables.

## Tests

```bash
npm test                     # aplicación
npm --prefix chaincode ci
npm run test:chaincode       # contrato
npm run test:fabric          # contra la red real; requiere fabric:up
npm run lint
```

## Estructura

| Ruta | Contenido |
|---|---|
| `src/routes` | Páginas públicas, de alumnado, de profesorado y acceso |
| `src/services` | Certificados, PDF, Keyrock y registro (Fabric o local) |
| `src/models` | Modelos de MongoDB |
| `chaincode` | Contrato inteligente |
| `scripts` | Demo, configuración de Keyrock y red de Fabric |

## Límites conocidos

- La red de Fabric es la de pruebas oficial: dos organizaciones en un mismo equipo. En producción, cada institución tendría sus propios nodos y claves.
- El nombre del certificado lo escribe el alumno; el profesor debe revisarlo antes de marcar la última tarea.
- Al borrar una cuenta se eliminan sus datos y sus certificados dejan de poder verificarse. En Fabric solo queda la huella.
- El QR usa `PUBLIC_URL`: con `localhost` solo funciona en el mismo equipo.

## Créditos

La versión original (2021) partía de [oauth2-example-client](https://github.com/ging/oauth2-example-client), de Álvaro Alonso y Javier Cerviño (GING, UPM). Usa [FIWARE Keyrock](https://github.com/ging/fiware-idm) e [Hyperledger Fabric](https://github.com/hyperledger/fabric).
