#!/usr/bin/env bash
# Render what one environment gets, as CI checks it and deploy/apply.sh installs it (Kubernetes manifests guide,
# step 8): the chart linted with the environment's values, then its namespace and every object, hooks included.
#
#   bash deploy/render.sh dev > build/manifests/dev.yaml
set -euo pipefail

usage() {
  echo "Usage: bash deploy/render.sh {dev|prod[[#pyahu]]|local[[/pyahu]]}" >&2
  exit 2
}
test "$#" -eq 1 || usage
environment=$1
case "$environment" in
  dev) namespace=[[name]]-dev ;;
  prod) namespace=[[name]] ;;
[[#pyahu]]
  # The cluster of pyahu.yaml, whose stack owns the namespace (local development guide, step 11).
  local) namespace=[[localNamespace]] ;;
[[/pyahu]]
  *) usage ;;
esac

directory=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
values=$directory/chart/values-$environment.yaml
helm lint --strict "$directory/chart" --namespace "$namespace" -f "$values" >&2
if [ -f "$directory/namespaces/$environment.yaml" ]; then
  cat "$directory/namespaces/$environment.yaml"
  echo ---
fi
helm template [[name]] "$directory/chart" --namespace "$namespace" -f "$values"
