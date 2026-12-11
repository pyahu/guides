#!/usr/bin/env bash
# The chart of a generated project renders what its Kustomize overlays render (ADR 0010): for every combination that
# changes the manifests, generate the project twice through the starter, with deploy=kustomize and deploy=helm, render
# dev, prod and local with each tool, and compare them with cmd/manifestdiff and services/start/helm-equivalence.yaml.
#
#   START=http://localhost:18080 bash .github/scripts/helm-equivalence.sh
#
# Needs kustomize and helm on the PATH, and Go.
set -euo pipefail
start=${START:-http://localhost:18080}
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/helm-equivalence.XXXXXX")
trap 'rm -rf "$work"' EXIT

pairs=()
for database in none postgres; do
  for auth in none oidc; do
    for frontend in none nextjs; do
      for api in grpc rest grpc+rest; do
        label="$database-$auth-$frontend-${api/+/-}"
        query="name=orders&group=com.example&database=$database&auth=$auth&frontend=$frontend&api=${api/+/%2B}"
        for deploy in kustomize helm; do
          mkdir -p "$work/$label/$deploy"
          curl -fsS "$start/starter.zip?$query&deploy=$deploy" -o "$work/$label/$deploy.zip"
          (cd "$work/$label/$deploy" && unzip -q ../"$deploy".zip)
        done
        for environment in dev prod local; do
          kustomize build "$work/$label/kustomize/orders/deploy/overlays/$environment" > "$work/$label/kustomize-$environment.yaml"
          bash "$work/$label/helm/orders/deploy/render.sh" "$environment" > "$work/$label/helm-$environment.yaml" 2> /dev/null \
            || { bash "$work/$label/helm/orders/deploy/render.sh" "$environment" > /dev/null; exit 1; }
          pairs+=("$work/$label/kustomize-$environment.yaml" "$work/$label/helm-$environment.yaml")
        done
      done
    done
  done
done
cd "$root"
go run ./cmd/manifestdiff -allow services/start/helm-equivalence.yaml "${pairs[@]}" | sed "s|$work/||g"
