#!/usr/bin/env bash
# Pausa la red de pruebas sin perder sus datos. Se reanuda con npm run fabric:up
set -euo pipefail
docker ps -q --filter "label=com.docker.compose.project=certify-fabric" | while read -r container; do
  docker stop "$container" >/dev/null
done
echo "Red Fabric detenida. Sus datos se conservan."
