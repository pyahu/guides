#!/usr/bin/env bash
# Run [[name]] in the local cluster of pyahu.yaml with its own chart (local development guide, step 11): build the
# jar, put it in the layers of the local image, push it to the stack's registry under a new tag, then install the
# chart as every environment installs it: the migration first, then the service.
set -euo pipefail

local_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
deploy=$(cd -- "$local_dir/.." && pwd)
root=$(cd -- "$deploy/.." && pwd)
context=k3d-[[stackName]]
tag=local-$(date +%Y%m%d%H%M%S)
image=localhost:5111/[[name]]:$tag
layers=$(mktemp -d)
trap 'rm -rf "$layers"' EXIT

cd "$root"
./gradlew bootJar --console=plain --quiet
java -Djarmode=tools -jar build/libs/[[name]]-0.1.0.jar extract --layers \
  --application-filename application.jar --destination "$layers"
docker build --quiet -f "$local_dir/Dockerfile" -t "$image" "$layers" > /dev/null
docker push --quiet "$image"
# Only the last image stays on the laptop: earlier tags share every layer but the application's.
for old in $(docker image ls "localhost:5111/[[name]]" --format '{{.Tag}}'); do
  test "localhost:5111/[[name]]:$old" = "$image" || docker image rm --force "localhost:5111/[[name]]:$old" > /dev/null
done

bash "$deploy/apply.sh" --context "$context" local release --set "image.tag=$tag"
echo "[[name]] runs in $context: kubectl --context $context -n [[localNamespace]] port-forward svc/[[name]] 18080:8080"
