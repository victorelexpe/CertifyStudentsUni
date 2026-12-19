# Instalar en un servidor

Para quien administra el servidor. La guía para usar la plataforma está en la propia web, en «Guía».

## Qué hace falta

- Un servidor Linux con [Docker](https://docs.docker.com/engine/install/) y Docker Compose 2.20 o posterior. La MongoDB incluida necesita un procesador con AVX, como casi todos los actuales.
- Un dominio que apunte al servidor, con los puertos 80 y 443 abiertos para conseguir el certificado HTTPS. No hace falta abrirlos si ya tenéis un certificado o un servidor web.
- Los metadatos SAML del servicio de identidad de la universidad, para entrar con sus cuentas. O una aplicación en Keyrock.

## Instalar

**1. Descarga los archivos**, que van dentro de la imagen:

```bash
mkdir certificados && cd certificados
docker run --rm ghcr.io/victorelexpe/certifystudentsuni:VERSION tar -C despliegue -cf - . | tar -xf -
```

Las versiones publicadas están en [GitHub](https://github.com/victorelexpe/CertifyStudentsUni/pkgs/container/certifystudentsuni). Si no hay ninguna, o prefieres construirla tú, ejecuta `docker build -t certificados:local .` en el repositorio y usa `certificados:local` en la orden anterior.

**2. Responde al asistente:**

```bash
./certificados instalar
```

Pregunta el dominio, quién pone el HTTPS, qué base de datos se usa, cómo se entra, dónde se registran las huellas y quién es responsable de la primera escuela. Genera las contraseñas, lo arranca todo y lo revisa.

**3. Da de alta la plataforma en la universidad.** Envía al servicio informático la dirección `https://TU-DOMINIO/auth/saml/metadata`. Tienen que enviarnos el identificador, el correo y si la persona es alumna o trabaja allí. El nombre es opcional.

Si al asistente le falta algún archivo, lo dice. Se copia en `config/` y se sigue con `./certificados arrancar`:

| Archivo | Cuándo |
|---|---|
| `config/idp-metadata.xml` | Se entra con SAML y no se ha indicado una dirección |
| `config/https.crt` y `config/https.key` | El certificado HTTPS lo dais vosotros |
| `config/fabric/escuela` y `config/fabric/rectorado` | Se registra en Fabric. Cada carpeta, con la estructura que crea `cryptogen` (`peers` y `users`) |

## Con blockchain o sin ella

- **Sin blockchain**, las huellas se guardan en la base de datos. Todo funciona igual y es lo más sencillo para un piloto, pero quien controle el servidor podría alterar un registro. Los certificados emitidos así **no pasan solos a Fabric** si después se cambia: decídelo antes de emitir certificados definitivos.
- **Con Fabric**, hace falta una red que ya esté en marcha, con el contrato de la carpeta `chaincode` del repositorio. Esta instalación se conecta a ella, no la crea.

## Día a día

| Orden | Qué hace |
|---|---|
| `./certificados revisar` | Comprueba la base de datos, el acceso, el registro, el correo, Moodle y el HTTPS. Explica cómo arreglar lo que falle |
| `./certificados estado` | Dice qué está en marcha |
| `./certificados registros` | Muestra los mensajes de la aplicación |
| `./certificados escuela` | Añade una escuela y su responsable |
| `./certificados rectorado` | Añade a quien firma en el rectorado. Con `--comision`, a alguien de la Comisión |
| `./certificados parar` y `arrancar` | Detiene y reanuda. Los datos se conservan |

Para cambiar la configuración (correo, Moodle, acceso), edita `app.env` y ejecuta `./certificados arrancar`. Las variables están explicadas en [`.env.example`](https://github.com/victorelexpe/CertifyStudentsUni/blob/main/.env.example). Deja los valores entre comillas simples.

**Vigilancia.** `https://TU-DOMINIO/health` responde 200 si funciona y 503 si la base de datos no responde. Si solo falla el registro responde 200 con `"status":"degraded"`: se puede entrar, pero no emitir ni comprobar.

## Copias de seguridad

```bash
./certificados copia
```

Guarda en `copias/` un archivo con la base de datos, la configuración y **la clave que firma las credenciales**. Si esa clave se pierde, los PDF y las credenciales ya entregados dejan de poder comprobarse. Cada copia contiene contraseñas y datos personales: guárdala cifrada y fuera de este servidor.

Las copias no se borran solas. Para hacer una cada noche, con `crontab -e`:

```
0 3 * * * cd /ruta/certificados && ./certificados copia >> copias/registro.txt 2>&1
```

Si la base de datos es vuestra, la copia solo lleva las claves y la configuración. Si se usa Fabric, sus registros tienen su propia copia.

**Recuperar.** `./certificados recuperar copias/ARCHIVO.tar` pide confirmación y guarda antes lo que hay. En un servidor nuevo, repite el paso 1 y recupera la copia sin ejecutar el asistente.

## Actualizar

```bash
./certificados actualizar VERSION
```

Hace una copia, cambia de versión y espera a que funcione. Si no arranca, vuelve a la anterior. No toca `.env`, `app.env` ni `config/`.

## Adaptarla a vuestros servidores

- **Servidor web propio.** Elígelo en el asistente y reenvía el dominio a `127.0.0.1:3001`, con las cabeceras `Host`, `X-Forwarded-Proto` y `X-Forwarded-For`. Si está en otro equipo, publica el puerto en la red interna con `compose.override.yml`:

  ```yaml
  services:
    app:
      ports: ["10.0.0.5:3001:3001"]
  ```

- **MongoDB propia.** Elígela en el asistente. Basta un usuario con permiso de lectura y escritura en su base de datos.
- **Otros puertos.** `PUERTO_HTTP=8080 PUERTO_HTTPS=8443 ./certificados instalar`. El certificado automático necesita que desde fuera se llegue por el 80 o el 443.
- **Otros cambios**, siempre en `compose.override.yml`: `compose.yml` y `Caddyfile` se sustituyen al actualizar.

Solo funciona con una copia de la aplicación a la vez, en un servidor.
