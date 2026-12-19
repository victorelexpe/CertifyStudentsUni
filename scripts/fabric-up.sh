#!/usr/bin/env bash
# Levanta la red de pruebas oficial de Hyperledger Fabric y despliega el contrato.
# Si la red ya existe, la reanuda y, si el contrato ha cambiado de versión, lo actualiza sin perder datos.
set -euo pipefail

FABRIC_VERSION=2.5.17
CA_VERSION=1.5.17
SAMPLES_COMMIT=5789681b4f4d24e58fa40f19a69f5496892374b6
CHANNEL=certificados
CHAINCODE=certificados

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SAMPLES="$ROOT/.fabric/fabric-samples"
READY="$ROOT/.fabric/ready"
export COMPOSE_PROJECT_NAME=certify-fabric

command -v jq >/dev/null || { echo "Falta jq (macOS: brew install jq)."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker no está en marcha."; exit 1; }

VERSION="$(jq -r .version "$ROOT/chaincode/package.json")"
# Instala el contrato en las dos organizaciones; "ready" guarda la versión desplegada.
deploy() {
  cd "$SAMPLES/test-network"
  ./network.sh deployCC -c "$CHANNEL" -ccn "$CHAINCODE" -ccp "$ROOT/chaincode" -ccl javascript -ccv "$VERSION"
  echo "$VERSION" > "$READY"
}

# Si la red ya se creó, se reanuda con sus datos en lugar de crear otra.
CONTAINERS="$(docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")"
if [ -f "$READY" ] && [ -n "$CONTAINERS" ]; then
  docker start $CONTAINERS >/dev/null
  if [ "$(cat "$READY")" != "$VERSION" ]; then
    echo "Actualizando el contrato a la versión $VERSION..."
    sleep 5 # los nodos tardan unos segundos en aceptar conexiones
    deploy
  fi
  echo "Red Fabric en marcha, con sus datos anteriores."
  exit 0
fi
# Restos de un arranque a medias.
if [ -d "$SAMPLES/test-network/organizations/peerOrganizations" ]; then
  bash "$ROOT/scripts/fabric-down.sh"
fi

if [ ! -d "$SAMPLES/.git" ]; then
  mkdir -p "$SAMPLES"
  git -C "$SAMPLES" init -q
  git -C "$SAMPLES" remote add origin https://github.com/hyperledger/fabric-samples.git
fi
if [ "$(git -C "$SAMPLES" rev-parse -q --verify HEAD || true)" != "$SAMPLES_COMMIT" ]; then
  git -C "$SAMPLES" fetch -q --depth 1 origin "$SAMPLES_COMMIT"
  git -C "$SAMPLES" checkout -q "$SAMPLES_COMMIT"
fi

if [ ! -x "$SAMPLES/bin/peer" ]; then
  OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
  ARCH="$(uname -m | sed -e 's/x86_64/amd64/' -e 's/aarch64/arm64/')"
  URL="https://github.com/hyperledger/fabric/releases/download/v$FABRIC_VERSION/hyperledger-fabric-$OS-$ARCH-$FABRIC_VERSION.tar.gz"
  echo "Descargando Fabric $FABRIC_VERSION..."
  curl -fsSL "$URL" -o "$ROOT/.fabric/fabric.tar.gz"
  tar -xzf "$ROOT/.fabric/fabric.tar.gz" -C "$SAMPLES"
  rm "$ROOT/.fabric/fabric.tar.gz"
fi

for image in peer orderer ccenv baseos; do
  docker image inspect "hyperledger/fabric-$image:2.5" >/dev/null 2>&1 && continue
  docker pull -q "hyperledger/fabric-$image:$FABRIC_VERSION"
  docker tag "hyperledger/fabric-$image:$FABRIC_VERSION" "hyperledger/fabric-$image:2.5"
  docker tag "hyperledger/fabric-$image:$FABRIC_VERSION" "hyperledger/fabric-$image:latest"
done
docker image inspect hyperledger/fabric-nodeenv:2.5 >/dev/null 2>&1 || docker pull -q hyperledger/fabric-nodeenv:2.5

cd "$SAMPLES/test-network"
./network.sh up createChannel -c "$CHANNEL" -i "$FABRIC_VERSION" -cai "$CA_VERSION"
deploy

echo
echo "Fabric listo. En .env:"
echo "  LEDGER_MODE=fabric"
echo "  FABRIC_CRYPTO_PATH=.fabric/fabric-samples/test-network/organizations/peerOrganizations/org1.example.com"
echo "  FABRIC_RECTORATE_CRYPTO_PATH=.fabric/fabric-samples/test-network/organizations/peerOrganizations/org2.example.com"
