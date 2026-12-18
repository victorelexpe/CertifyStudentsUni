#!/usr/bin/env bash
# Detiene la red de pruebas. Borra también todo lo registrado en ella.
set -euo pipefail
cd "$(dirname "$0")/../.fabric/fabric-samples/test-network"
./network.sh down
