#!/bin/bash
# Regenerates the README screenshots (*.png here) and site/desktop.png.
#
# Builds the extension, then drives your installed VS Code on a virtual
# display inside Docker, so nothing opens on your desktop. Needs sudo docker
# and VS Code in /usr/share/code (override with VSCODE_DIR).
set -e

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
IMAGE=mcr.microsoft.com/playwright:v1.66.1-noble
WORK="$(mktemp -d)"
trap 'sudo rm -rf "$WORK"' EXIT

echo "Building the extension..."
mkdir "$WORK/src" "$WORK/harness"
tar -C "$ROOT" --exclude=node_modules --exclude=dist --exclude=demo --exclude='*.vsix' -cf - . | tar -C "$WORK/src" -xf -
sudo docker run --rm -v "$WORK/src:/w" -w /w node:22-slim sh -c \
    'npm ci --silent && npm run build --silent && npx @vscode/vsce package -o ext.vsix >/dev/null'
sudo docker run --rm -v "$WORK/harness:/w" -w /w -e PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 $IMAGE \
    npm install --silent playwright@1.66.1

python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$WORK/src/ext.vsix" "$WORK/vsix"

echo "Capturing..."
# Not as root, or VS Code puts "[Superuser]" in its title.
sudo docker run --rm --init --network none --shm-size=1g --user "$(id -u):$(id -g)" \
    -v "${VSCODE_DIR:-/usr/share/code}:/vscode:ro" -v "$HERE:/shots" -v "$WORK:/work" \
    $IMAGE bash -c '
        /shots/setup.sh /work/vsix/extension &&
        NODE_PATH=/work/harness/node_modules HOME=/tmp/home \
            timeout 300 xvfb-run -a -s "-screen 0 1400x875x24" node /shots/capture.js'

cp "$HERE/log.png" "$ROOT/site/desktop.png"
ls -l "$HERE"/*.png "$ROOT/site/desktop.png"
