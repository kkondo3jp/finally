#!/usr/bin/env bash
# Build (if needed) and run the FinAlly container. Safe to run repeatedly.
#
# Usage: ./scripts/start_mac.sh [--build] [--open]
#   --build   force a rebuild of the image even if it already exists
#   --open    open the app in your default browser once it is up

set -euo pipefail

IMAGE_NAME="finally"
CONTAINER_NAME="finally"
VOLUME_NAME="finally-data"
PORT=8000
URL="http://localhost:${PORT}"

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${PROJECT_ROOT}/.env"

FORCE_BUILD=false
OPEN_BROWSER=false
while [ $# -gt 0 ]; do
  case "$1" in
    --build) FORCE_BUILD=true ;;
    --open) OPEN_BROWSER=true ;;
    -h|--help)
      echo "Usage: ./scripts/start_mac.sh [--build] [--open]"
      echo "  --build   force a rebuild of the image even if it already exists"
      echo "  --open    open the app in your default browser once it is up"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: docker is not installed or not on PATH." >&2
  echo "Install Docker Desktop: https://docs.docker.com/get-docker/" >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Error: the Docker daemon is not running. Start Docker Desktop and try again." >&2
  exit 1
fi

if [ ! -f "${ENV_FILE}" ]; then
  echo "No .env found — creating one from .env.example."
  cp "${PROJECT_ROOT}/.env.example" "${ENV_FILE}"
  echo "Edit ${ENV_FILE} and add your OPENROUTER_API_KEY to enable the AI chat panel."
fi

if [ "${FORCE_BUILD}" = true ] || ! docker image inspect "${IMAGE_NAME}" >/dev/null 2>&1; then
  echo "Building ${IMAGE_NAME} image..."
  docker build -t "${IMAGE_NAME}" "${PROJECT_ROOT}"
fi

# Idempotent: drop any container from a previous run before starting a new one.
# The named volume is untouched, so the database survives.
if docker container inspect "${CONTAINER_NAME}" >/dev/null 2>&1; then
  echo "Removing existing '${CONTAINER_NAME}' container (data volume is preserved)..."
  docker rm -f "${CONTAINER_NAME}" >/dev/null
fi

echo "Starting ${CONTAINER_NAME}..."
docker run -d \
  --name "${CONTAINER_NAME}" \
  -v "${VOLUME_NAME}:/app/db" \
  -p "${PORT}:8000" \
  --env-file "${ENV_FILE}" \
  "${IMAGE_NAME}" >/dev/null

echo "Waiting for the app to become healthy..."
for _ in $(seq 1 60); do
  if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
    echo
    echo "FinAlly is running at ${URL}"
    if [ "${OPEN_BROWSER}" = true ]; then
      if command -v open >/dev/null 2>&1; then
        open "${URL}"
      elif command -v xdg-open >/dev/null 2>&1; then
        xdg-open "${URL}"
      fi
    fi
    echo "Logs:  docker logs -f ${CONTAINER_NAME}"
    echo "Stop:  ./scripts/stop_mac.sh"
    exit 0
  fi
  sleep 1
done

echo "The container started but did not report healthy within 60s." >&2
echo "Check the logs with: docker logs ${CONTAINER_NAME}" >&2
exit 1
