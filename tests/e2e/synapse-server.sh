#!/bin/sh
# Starts a disposable Synapse server (Docker) for the end-to-end tests, then prints the variables to export.
# Usage: npm run e2e:server        (stop: docker rm -f pticha-synapse-e2e)
set -e
IMAGE="matrixdotorg/synapse:v1.166.0@sha256:2cdc84f1de4687af89e4b7b1fe7b5f93e0ee7913243b63f79b05319cb6a8f525"
DIR="${TMPDIR:-/tmp}/pticha-synapse-e2e"
NAME=pticha-synapse-e2e
docker rm -f "$NAME" >/dev/null 2>&1 || true
rm -rf "$DIR" && mkdir -p "$DIR"
docker run --rm -v "$DIR:/data" -e SYNAPSE_SERVER_NAME=localhost -e SYNAPSE_REPORT_STATS=no "$IMAGE" generate >/dev/null
# Relaxed rate limits for the tests
docker run --rm -v "$DIR:/data" --entrypoint sh "$IMAGE" -c 'cat >> /data/homeserver.yaml' < "$(dirname "$0")/synapse-tests.yaml"
docker run -d --name "$NAME" -v "$DIR:/data" -p 127.0.0.1:8008:8008 "$IMAGE" >/dev/null
printf "Starting Synapse"
i=0; until curl -fs http://127.0.0.1:8008/health >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 90 ] && { echo " failed"; docker logs "$NAME"; exit 1; }; printf "."; sleep 1; done
SECRET=$(docker exec "$NAME" sh -c "grep -o 'registration_shared_secret: \".*\"' /data/homeserver.yaml | cut -d'\"' -f2")
echo " ready."
echo
echo "export PTICHA_E2E_HS=http://127.0.0.1:8008"
echo "export PTICHA_E2E_SECRET='$SECRET'"
