#!/usr/bin/env bash
# Arrête le serveur TermiLin (Ollama reste lancé).
if pkill -f "node server.js" 2>/dev/null; then
  echo "[stop] TermiLin arrêté"
  sleep 1
else
  echo "[stop] TermiLin ne tournait pas"
fi
