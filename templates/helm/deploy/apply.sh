#!/usr/bin/env bash
# Apply the namespace, then install the chart: Helm runs the migration first and changes nothing else when it fails
# (database guide, step 6). Arguments after the phase go to helm, such as --set image.digest=sha256:...
set -euo pipefail

usage() {
  echo "Usage: bash deploy/apply.sh --context CONTEXT {dev|prod[[#pyahu]]|local[[/pyahu]]} {prepare|release} [helm arguments]" >&2
  exit 2
}
test "$#" -ge 4 || usage
test "$1" = --context && test -n "$2" || usage
context=$2
environment=$3
phase=$4
shift 4
case "$environment" in
  dev) namespace=[[name]]-dev ;;
  prod) namespace=[[name]] ;;
[[#pyahu]]
  # The cluster of pyahu.yaml, through deploy/local/deploy.sh (local development guide, step 11).
  local) namespace=[[localNamespace]] ;;
[[/pyahu]]
  *) usage ;;
esac
case "$phase" in prepare|release) ;; *) usage ;; esac

directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
kube=(kubectl --context "$context" --request-timeout=30s)

# The chart does not own its namespace, so removing the release never removes it.
if [ -f "$directory/namespaces/$environment.yaml" ]; then
  "${kube[@]}" apply --server-side --field-manager=[[name]]-ci -f "$directory/namespaces/$environment.yaml"
fi
test "$phase" = release || exit 0

# Verify required keys without printing credential values. Secrets are provisioned by the operator.
require_secret() {
  local secret=$1
  shift
  local key
  for key in "$@"; do
    test "$("${kube[@]}" -n "$namespace" get secret "$secret" -o "go-template={{if index .data \"$key\"}}present{{end}}")" = present || {
      echo "Missing or empty key $key in Secret $secret ($namespace)" >&2
      exit 1
    }
  done
}
[[#postgres]]
require_secret [[name]]-db-app username password
require_secret [[name]]-db-migrator username password
[[/postgres]]
[[#webAuth]]
[[#pyahu]]
# In the local environment the frontend stays on the laptop (local development guide, step 11).
test "$environment" = local || require_secret [[name]]-web-auth better-auth-secret oidc-client-secret
[[/pyahu]]
[[^pyahu]]
require_secret [[name]]-web-auth better-auth-secret oidc-client-secret
[[/pyahu]]
[[/webAuth]]

# Waits for the migration hook, then for every rollout; a failure rolls the release back to the last good one.
helm upgrade --install [[name]] "$directory/chart" --kube-context "$context" --namespace "$namespace" \
  -f "$directory/chart/values-$environment.yaml" --wait --timeout 10m --rollback-on-failure "$@"
