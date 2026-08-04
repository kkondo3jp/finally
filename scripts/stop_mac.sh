#!/usr/bin/env bash
# Stop and remove the FinAlly container. The data volume is NOT removed,
# so your portfolio and trade history survive. Safe to run repeatedly.
#
# Usage: ./scripts/stop_mac.sh

set -euo pipefail

CONTAINER_NAME="finally"
VOLUME_NAME="finally-data"

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: docker is not installed or not on PATH." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Error: the Docker daemon is not running." >&2
  exit 1
fi

if docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
  echo "Stopping ${CONTAINER_NAME}..."
  docker stop "${CONTAINER_NAME}" >/dev/null 2>&1 || true
  docker rm "${CONTAINER_NAME}" >/dev/null
  echo "Stopped and removed '${CONTAINER_NAME}'."
else
  echo "No '${CONTAINER_NAME}' container is running — nothing to do."
fi

echo "The '${VOLUME_NAME}' volume was kept. To wipe your data: docker volume rm ${VOLUME_NAME}"
