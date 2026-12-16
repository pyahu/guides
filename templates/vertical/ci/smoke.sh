#!/usr/bin/env bash
# Starts the [[name]] image the way its pod runs: read-only root, a writable /tmp and a user that is not root.
[[#postgres]]
# PostgreSQL runs next to it with the two roles of production.
[[/postgres]]
[[#oidc]]
# A mock identity provider issues the platform's tokens.
[[/oidc]]
# It checks what production needs (CI pipelines guide, step 5). CI runs it for this vertical's image, with IMAGE
# and the other images set by the workflow.
set -euo pipefail
: "${IMAGE:?}"[[#postgres]] "${POSTGRES_IMAGE:?}"[[/postgres]][[#oidc]] "${OIDC_IMAGE:?}"[[/oidc]][[#grpc]] "${GRPCURL_IMAGE:?}"[[/grpc]]
cleanup() {
  local code=$? container
  set +e
  if [ "$code" -ne 0 ]; then
    for container in app[[#postgres]] db[[/postgres]][[#oidc]] oidc[[/oidc]]; do
      docker logs "$container" 2>&1 | tail -40
    done
  fi
  docker rm -f app[[#postgres]] db[[/postgres]][[#oidc]] oidc[[/oidc]] > /dev/null 2>&1
  docker network rm smoke > /dev/null 2>&1
  exit "$code"
}
trap cleanup EXIT
ready() { for _ in $(seq 1 90); do curl -sf "$1" > /dev/null && return 0; sleep 1; done; return 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
docker network create smoke > /dev/null
[[#postgres]]

# PostgreSQL with the two roles of db/roles.sql, created the way an admin would (database guide, step 4).
docker run -d --name db --network smoke -e POSTGRES_PASSWORD=admin -e POSTGRES_DB=[[dbName]] "$POSTGRES_IMAGE"
for _ in $(seq 1 60); do
  docker exec db psql -h 127.0.0.1 -U postgres -d [[dbName]] -c 'SELECT 1' > /dev/null 2>&1 && break
  sleep 1
done
docker exec -i db psql -h 127.0.0.1 -U postgres -d [[dbName]] -v ON_ERROR_STOP=1 \
  -v migrator_password=migrator -v app_password=app < "$(dirname "$0")/../db/roles.sql"
[[/postgres]]
[[#oidc]]

# A mock identity provider whose tokens carry the platform's audience, as production's do.
docker run -d --name oidc --network smoke -p 8090:8080 -e JSON_CONFIG='{"tokenCallbacks": [{"issuerId":
  "default", "tokenExpiry": 3600, "requestMappings": [{"requestParam": "client_id", "match": "*", "claims":
  {"sub": "ci-user", "email": "ci@localhost", "aud": ["[[audience]]"][[#webService]],
   "urn:zitadel:iam:org:project:[[audience]]:roles": {"[[name]].operator": {"org": "example.org"}}[[/webService]]}}]}]}' "$OIDC_IMAGE"
ready localhost:8090/default/.well-known/openid-configuration
[[/oidc]]

docker run -d --name app --network smoke -p 8080:8080 --read-only --tmpfs /tmp --user 10001:10001 \
  -e MANAGEMENT_OTLP_METRICS_EXPORT_ENABLED=false \
[[#postgres]]
  -e SPRING_DATASOURCE_URL=jdbc:postgresql://db:5432/[[dbName]] \
  -e SPRING_DATASOURCE_USERNAME=[[dbName]]_app -e SPRING_DATASOURCE_PASSWORD=app \
[[/postgres]]
[[#oidc]]
[[#webService]]
  -e OIDC_ORGANIZATION_ID=org -e OIDC_USERINFO_URI=http://oidc:8080/default/userinfo \
[[/webService]]
  -e OIDC_ISSUER_URI=http://oidc:8080/default \
[[/oidc]]
  "$IMAGE"
ready localhost:8080/livez
[[#postgres]]

# Not ready while a changeset is missing. The migration, run the way the Job runs it, makes it ready (database
# guide, steps 5 and 6).
test "$(status localhost:8080/readyz)" = 503
docker run --rm --network smoke --read-only --tmpfs /tmp --user 10001:10001 \
  -e MANAGEMENT_OTLP_METRICS_EXPORT_ENABLED=false \
  -e SPRING_DATASOURCE_URL=jdbc:postgresql://db:5432/[[dbName]] \
  -e SPRING_DATASOURCE_USERNAME=[[dbName]]_migrator -e SPRING_DATASOURCE_PASSWORD=migrator \
  "$IMAGE" --spring.liquibase.enabled=true --spring.main.web-application-type=none[[#grpc]] --spring.grpc.server.enabled=false[[/grpc]]
[[/postgres]]
ready localhost:8080/readyz
[[#oidc]]

# Only a token issued for the platform gets in (security guide, steps 1 and 3). The Host header gives the token
# the issuer the service knows.
[[#rest]]
test "$(status localhost:8080/ping)" = 401
[[/rest]]
token=$(curl -sf -H 'Host: oidc:8080' localhost:8090/default/token \
  -d grant_type=client_credentials -d client_id=ci -d client_secret=ci -d scope=[[audience]] \
  | tr -d '\n' | sed -E 's/.*"access_token" *: *"([^"]+)".*/\1/')
[[/oidc]]
[[#rest]]
[[#oidc]]
auth=(-H "Authorization: Bearer $token")
[[/oidc]]
[[^oidc]]
auth=()
[[/oidc]]
curl -sf ${auth[@]+"${auth[@]}"} localhost:8080/ping | grep -q '"message":"pong"'
[[#postgres]]

# Each ping is counted by the runtime role, in the schema the migration created.
first=$(curl -sf ${auth[@]+"${auth[@]}"} localhost:8080/ping | sed -E 's/.*"count":([0-9]+).*/\1/')
second=$(curl -sf ${auth[@]+"${auth[@]}"} localhost:8080/ping | sed -E 's/.*"count":([0-9]+).*/\1/')
test "$second" -eq $((first + 1))
[[/postgres]]
[[/rest]]
[[#grpc]]

# The gRPC API on port 9090, called with the contract's .proto files: reflection is off, as in production (gRPC
# services guide, steps 4 and 8).
proto=$(cd "$(dirname "$0")/../../api/src/main/proto" && pwd)
grpc() {
  docker run --rm --network smoke -v "$proto:/proto:ro" "$GRPCURL_IMAGE" -plaintext -import-path /proto \
    -proto [[protoFile]] "$@" app:9090 [[packageName]].v1.PingService/Ping
}
[[#oidc]]
{ grpc 2>&1 || true; } | grep -q 'Code: Unauthenticated'
grpc -H "authorization: Bearer $token" | grep -q '"message": "pong"'
[[/oidc]]
[[^oidc]]
grpc | grep -q '"message": "pong"'
[[/oidc]]
[[/grpc]]
