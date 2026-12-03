#!/usr/bin/env bash
# Lance le serveur Ollama s'il ne tourne pas, puis vérifie que le modèle est présent.
# PULL_FG=1 : télécharge le modèle en direct (sinon en arrière-plan).
cd "$(dirname "$0")/.." || exit 1

URL="http://127.0.0.1:11434"

if ! command -v ollama >/dev/null 2>&1; then
  echo "[ollama] non installé : lance  npm run setup"
  exit 0
fi

if curl -fs "$URL" >/dev/null 2>&1; then
  echo "[ollama] serveur déjà lancé"
else
  echo "[ollama] démarrage du serveur…"
  setsid nohup ollama serve > "$HOME/ollama.log" 2>&1 &
  ready=0
  for _ in $(seq 1 30); do
    if curl -fs "$URL" >/dev/null 2>&1; then ready=1; break; fi
    sleep 1
  done
  if [ "$ready" -ne 1 ]; then
    echo "[ollama] le serveur ne répond pas, voir ~/ollama.log"
    exit 1
  fi
  echo "[ollama] serveur prêt"
fi

MODEL="$(grep -E '^OLLAMA_MODEL=' .env 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d "[:space:]\"'")"
MODEL="${MODEL:-llama3.2:1b}"
case "$MODEL" in *:*) ;; *) MODEL="$MODEL:latest" ;; esac

if ollama list 2>/dev/null | awk 'NR>1 {print $1}' | grep -qxF "$MODEL"; then
  echo "[ollama] modèle $MODEL présent"
elif [ "${PULL_FG:-0}" = "1" ]; then
  echo "[ollama] téléchargement du modèle $MODEL (environ 1,3 Go pour llama3.2:1b)…"
  ollama pull "$MODEL"
else
  echo "[ollama] modèle $MODEL absent : téléchargement en arrière-plan (suivi : tail -f ~/ollama-pull.log)"
  setsid nohup ollama pull "$MODEL" > "$HOME/ollama-pull.log" 2>&1 &
fi
