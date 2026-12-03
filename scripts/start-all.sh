#!/usr/bin/env bash
# Démarre Ollama puis TermiLin s'ils ne tournent pas déjà (sans danger à relancer).
# Exécuté à chaque démarrage du Codespace, ou à la main : npm run up
cd "$(dirname "$0")/.." || exit 1
ROOT="$(pwd)"

# 1) Ollama
bash scripts/start-ollama.sh

# 2) Token : on en génère un seulement s'il n'y en a pas de valide
if ! grep -Eq '^TERMINAL_TOKEN=[^[:space:]]{12,}' .env 2>/dev/null; then
  echo "[start] pas de token valide dans .env : génération…"
  node scripts/gen-token.js
fi

# 3) Dépendances
if [ ! -d node_modules ]; then
  echo "[start] installation des dépendances…"
  npm install --no-audit --no-fund
fi

# 4) Serveur TermiLin
PORT="$(grep -E '^PORT=' .env 2>/dev/null | tail -n1 | cut -d= -f2 | tr -d '[:space:]')"
PORT="${PORT:-3000}"

if curl -fs "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
  echo "[start] TermiLin tourne déjà (port ${PORT})"
else
  echo "[start] lancement de TermiLin…"
  setsid nohup node server.js > "$ROOT/termilin.log" 2>&1 &
  ready=0
  for _ in $(seq 1 30); do
    if curl -fs "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then ready=1; break; fi
    sleep 0.5
  done
  if [ "$ready" -eq 1 ]; then
    echo "[start] TermiLin est prêt (port ${PORT})"
  else
    echo "[start] TermiLin ne répond pas. Dernières lignes de termilin.log :"
    tail -n 15 "$ROOT/termilin.log"
    exit 1
  fi
fi

echo "[start] Ouvre l'onglet PORTS, port ${PORT} (icône globe). Token : voir le fichier .env"
