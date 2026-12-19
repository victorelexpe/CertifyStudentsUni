#!/usr/bin/env bash
# Instala desde cero la imagen certificados:local en una carpeta temporal, hace una copia, la recupera y prueba
# que una actualización que no arranca vuelve atrás. Al terminar borra solo lo que ha creado.
set -euo pipefail
export COMPOSE_PROJECT_NAME=certificados-prueba PUERTO_APP=3091 PUERTO_HTTP=8091 PUERTO_HTTPS=8491
carpeta=$(mktemp -d)
cd "$carpeta"
limpiar() { docker compose down -v >/dev/null 2>&1 || true; docker rmi certificados:prueba-rota >/dev/null 2>&1 || true; rm -rf "$carpeta"; }
trap limpiar EXIT
mal() { echo "MAL: $*" >&2; docker compose logs --tail 30 app >&2 || true; exit 1; }
salud() { curl -fsk https://localhost:8491/health | grep -q '"status":"ok"' || mal "no responde por HTTPS"; }
escuelas() {
  docker compose exec -T app node -e "const m=require('mongoose');m.connect(process.env.MONGODB_URI).then(async()=>{
    console.log(await m.connection.db.collection('schools').countDocuments());process.exit()})" </dev/null
}

docker run --rm certificados:local tar -C despliegue -cf - . | tar -xf -
# Respuestas del asistente, en orden. Keyrock no existe: la revisión final lo dirá, y es lo esperado.
printf '%s\n' localhost 1 1 '' '' 2 https://keyrock.invalid cliente secreta 1 '' '' \
  PRUEBA 'Escuela de prueba' 'Elena Vega' elena@example.com 'Isabel Montes' isabel@example.com | ./certificados instalar || true
salud
[ "$(escuelas)" = 1 ] || mal "no se ha creado la escuela"
./certificados copia
docker compose exec -T app rm /datos/credenciales.pem </dev/null
./certificados escuela OTRA 'Otra escuela' 'Elena Vega' elena@example.com
[ "$(escuelas)" = 2 ] || mal "no se ha creado la segunda escuela"
echo SI | ./certificados recuperar copias/*.tar
salud
[ "$(escuelas)" = 1 ] || mal "la copia no se ha recuperado"
printf 'FROM certificados:local\nCMD ["node","-e","process.exit(1)"]\n' | docker build -q -t certificados:prueba-rota - >/dev/null
if ./certificados actualizar prueba-rota; then mal "ha dado por buena una versión que no arranca"; fi
salud
grep -q "^IMAGEN='certificados:local'" .env || mal "no ha vuelto a la versión anterior"
echo "La instalación funciona."
