#!/usr/bin/env bash
# Levanta un servidor de identidad SAML (Keycloak) y un Moodle de prueba, como los de una universidad,
# y deja en .upm/env la configuración para usarlos. Necesita "docker compose up -d mongo".
set -euo pipefail

KEYCLOAK=quay.io/keycloak/keycloak:26.8
MOODLE=MOODLE_405_STABLE # versión con soporte prolongado
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.upm"
NET=certify-upm

command -v jq >/dev/null || { echo "Falta jq (macOS: brew install jq)."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker no está en marcha."; exit 1; }

if [ -f "$DATA/env" ]; then
  docker start upm-keycloak upm-moodle-db upm-moodle >/dev/null
  echo "Servidores de prueba en marcha, con sus datos anteriores."
  exit 0
fi
docker rm -fv upm-keycloak upm-moodle-db upm-moodle >/dev/null 2>&1 || true # restos de un arranque a medias
docker network inspect $NET >/dev/null 2>&1 || docker network create $NET >/dev/null
mkdir -p "$DATA"
PASSWORD="$(openssl rand -hex 12)"

wait_for() { # dirección, segundos
  for _ in $(seq "$2"); do curl -sf -o /dev/null "$1" && return; sleep 1; done
  echo "No responde: $1"; exit 1
}

echo "Servidor de identidad..."
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj "/CN=upmCertificados" -keyout "$DATA/sp.key" -out "$DATA/sp.crt" 2>/dev/null
chmod 600 "$DATA/sp.key"
jq --arg cert "$(grep -v CERTIFICATE "$DATA/sp.crt" | tr -d '\n')" --arg password "$PASSWORD" '
  .clients[0].attributes |= with_entries(if .value == "CERTIFICADO" then .value = $cert else . end)
  | .users |= map({ username, email, firstName, lastName, enabled: true, emailVerified: true,
      attributes: { eppn: ["\(.username)@upm.example"], affiliation },
      credentials: [{ type: "password", value: $password, temporary: false }] })
  | .components = { "org.keycloak.userprofile.UserProfileProvider": [{ providerId: "declarative-user-profile",
      config: { "kc.user.profile.config": [({ unmanagedAttributePolicy: "ENABLED", attributes: (["username", "email", "firstName", "lastName"]
        | map({ name: ., permissions: { view: ["admin", "user"], edit: ["admin"] } })) } | tojson)] } }] }
' "$ROOT/scripts/upm-keycloak.json" > "$DATA/realm.json"
docker run -d --name upm-keycloak --network $NET -p 127.0.0.1:3006:8080 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD="$PASSWORD" \
  -v "$DATA/realm.json:/opt/keycloak/data/import/realm.json:ro" $KEYCLOAK start-dev --import-realm >/dev/null

echo "Moodle (la primera vez tarda unos minutos)..."
[ -d "$DATA/moodle/.git" ] || git clone -q --depth 1 -b $MOODLE https://github.com/moodle/moodle.git "$DATA/moodle"
docker run -d --name upm-moodle-db --network $NET -e MARIADB_DATABASE=moodle -e MARIADB_USER=moodle \
  -e MARIADB_PASSWORD="$PASSWORD" -e MARIADB_RANDOM_ROOT_PASSWORD=1 mariadb:11 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci >/dev/null
docker run -d --name upm-moodle --network $NET -p 127.0.0.1:3007:80 -v "$DATA/moodle:/var/www/html" \
  -v "$ROOT/scripts/upm-moodle.php:/upm-moodle.php:ro" moodlehq/moodle-php-apache:8.3 >/dev/null
for _ in $(seq 60); do docker exec upm-moodle-db healthcheck.sh --connect --innodb_initialized >/dev/null 2>&1 && break; sleep 1; done
rm -f "$DATA/moodle/config.php"
docker exec upm-moodle php /var/www/html/admin/cli/install.php --non-interactive --agree-license --lang=en \
  --wwwroot=http://localhost:3007 --dataroot=/var/www/moodledata --dbtype=mariadb --dbhost=upm-moodle-db --dbname=moodle \
  --dbuser=moodle --dbpass="$PASSWORD" --fullname="Moodle de prueba" --shortname=moodle --adminpass="$PASSWORD" \
  --adminemail=admin@example.com > "$DATA/moodle.log" 2>&1 || { tail -20 "$DATA/moodle.log"; exit 1; }
docker exec upm-moodle chown -R www-data /var/www/moodledata
docker exec upm-moodle chmod 644 /var/www/html/config.php
TOKEN="$(docker exec upm-moodle php /upm-moodle.php | tail -1)"
docker exec upm-moodle php /var/www/html/admin/cli/cron.php --keep-alive=0 > /dev/null # calcula quién ha terminado

wait_for http://localhost:3006/realms/upm/protocol/saml/descriptor 90
curl -sf http://localhost:3006/realms/upm/protocol/saml/descriptor > "$DATA/idp.xml"
(umask 077; cat > "$DATA/env" <<ENV
PORT=3003
PUBLIC_URL=http://localhost:3003
MONGODB_URI=mongodb://localhost:27017/certify_upm
AUTH_MODE=saml
SAML_IDP_METADATA_FILE=.upm/idp.xml
SAML_KEY_FILE=.upm/sp.key
SAML_CERT_FILE=.upm/sp.crt
MOODLE_URL=http://localhost:3007
MOODLE_TOKEN=$TOKEN
UPM_TEST_PASSWORD=$PASSWORD
ENV
)
echo "Listo. La contraseña de las cuentas de prueba está en .upm/env (UPM_TEST_PASSWORD)."
