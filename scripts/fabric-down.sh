#!/usr/bin/env bash
# Elimina la red de pruebas y todo lo registrado en ella. Para pausarla: npm run fabric:stop
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export COMPOSE_PROJECT_NAME=certify-fabric

rm -f "$ROOT/.fabric/ready"
cd "$ROOT/.fabric/fabric-samples/test-network"
./network.sh down
# network.sh no siempre borra los volúmenes, y un libro antiguo impide crear la red de nuevo.
docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" | while read -r volume; do
  docker volume rm "$volume"
done
