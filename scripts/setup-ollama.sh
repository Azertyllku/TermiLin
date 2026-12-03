#!/usr/bin/env bash
# Installe Ollama (si absent), lance son serveur et télécharge le modèle.
cd "$(dirname "$0")/.." || exit 1

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

if command -v ollama >/dev/null 2>&1; then
  echo "[ollama] déjà installé"
else
  echo "[ollama] installation…"
  command -v zstd >/dev/null 2>&1 || $SUDO apt-get install -y -qq zstd >/dev/null
  if ! curl -fsSL https://ollama.com/install.sh | sh; then
    echo "[ollama] échec de l'installation"
    exit 1
  fi
fi

PULL_FG=1 bash scripts/start-ollama.sh
