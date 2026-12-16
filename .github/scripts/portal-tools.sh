#!/usr/bin/env bash
set -euo pipefail
version=$(awk '/^      pyahu-cli:$/ { getline; gsub(/[^0-9.]/, ""); print; exit }' data/versions.yaml)
test -n "$version"
base="https://github.com/pyahu/cli/releases/download/v$version"
cd "$RUNNER_TEMP"
curl -fsSLO "$base/pyahu_Linux_x86_64.tar.gz"
curl -fsSLO "$base/checksums.txt"
grep ' pyahu_Linux_x86_64.tar.gz$' checksums.txt | sha256sum -c -
tar -xzf pyahu_Linux_x86_64.tar.gz pyahu
sudo install pyahu /usr/local/bin/pyahu
go install github.com/k3d-io/k3d/v5@v5.9.0
echo "$(go env GOPATH)/bin" >> "$GITHUB_PATH"
echo '127.0.0.1 zitadel.localhost' | sudo tee -a /etc/hosts
