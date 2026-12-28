#!/usr/bin/env bash
# Starts the jolts server (Rakazo published images) inside a GitHub Codespace
# and makes port 5173 public, so the jolts web and mobile apps can reach it.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$HOME/jolts-server"
mkdir -p "$DATA" && cd "$DATA"
cp "$REPO_DIR/infra/compose/install-images.sh" ./install-images.sh
for i in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
ORIGIN="http://127.0.0.1:5173"
if [[ -n "${CODESPACE_NAME:-}" ]]; then
  ORIGIN="https://${CODESPACE_NAME}-5173.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi
[[ -f .env ]] || bash install-images.sh --prepare-only
set_env() { if grep -q "^$1=" .env; then sed -i "s#^$1=.*#$1=$2#" .env; else echo "$1=$2" >> .env; fi; }
set_env WEB_ORIGIN "$ORIGIN"
set_env RAKAZO_EXTRA_AUTH_ORIGINS "$ORIGIN"
bash install-images.sh
if [[ -n "${CODESPACE_NAME:-}" ]]; then
  gh codespace ports visibility 5173:public -c "$CODESPACE_NAME" || true
fi
echo "jolts server is up at $ORIGIN"
bash install-images.sh --setup-link || true
