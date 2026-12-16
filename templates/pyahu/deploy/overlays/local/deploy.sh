#!/usr/bin/env bash
# Run [[name]] in the local cluster of pyahu.yaml with its own manifests (local development guide, step 11): build
# the jar, put it in the layers of the local image, push it to the stack's registry under a new tag, then apply the
# overlay as every environment is applied: prerequisites, the migration, then the service.
set -euo pipefail

overlay=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
deploy=$(cd -- "$overlay/../.." && pwd)
root=$(cd -- "$deploy/..[[#vertical]]/../../..[[/vertical]]" && pwd)
context=k3d-[[stackName]]
image=localhost:5111/[[name]]:local-$(date +%Y%m%d%H%M%S)
layers=$(mktemp -d)
work=$(mktemp -d)
trap 'rm -rf "$layers" "$work"' EXIT

cd "$root"
./gradlew [[#vertical]]:[[name]]:[[/vertical]]bootJar --console=plain --quiet
java -Djarmode=tools -jar [[#vertical]]verticals/[[name]]/service/[[/vertical]]build/libs/[[name]]-0.1.0.jar extract --layers \
  --application-filename application.jar --destination "$layers"
docker build --quiet -f "$overlay/Dockerfile" -t "$image" "$layers" > /dev/null
docker push --quiet "$image"
# Only the last image stays on the laptop: earlier tags share every layer but the application's.
for old in $(docker image ls "localhost:5111/[[name]]" --format '{{.Tag}}'); do
  test "localhost:5111/[[name]]:$old" = "$image" || docker image rm --force "localhost:5111/[[name]]:$old" > /dev/null
done

# A copy of deploy/ names the new image, so the repository stays as it is.
cp -R "$deploy" "$work/deploy"
[[#webService]]
# Read only the non-secret organization ID from the local CLI configuration.
org=$(sed -n "s/^OIDC_ORGANIZATION_ID='\\([a-zA-Z0-9_-]*\\)'$/\\1/p" .env.oidc.local)
test -n "$org" || { echo "Run pyahu up to configure the local organization." >&2; exit 1; }
file="$work/deploy/overlays/local/kustomization.yaml"
sed "s/OIDC_ORGANIZATION_ID=local-organization-id/OIDC_ORGANIZATION_ID=$org/" "$file" > "$file.tmp"
mv "$file.tmp" "$file"
[[/webService]]
(cd "$work/deploy/overlays/local" && kustomize edit set image "[[name]]=$image")
[[#postgres]]
# A Job's pod template cannot change: the migration of the last deploy makes way for this one.
kubectl --context "$context" -n [[localNamespace]] delete job --ignore-not-found \
  -l app.kubernetes.io/name=[[name]],app.kubernetes.io/component=migration
[[/postgres]]
bash "$work/deploy/apply.sh" --context "$context" local release
echo "[[name]] runs in $context: kubectl --context $context -n [[localNamespace]] port-forward svc/[[name]] 18080:8080"
