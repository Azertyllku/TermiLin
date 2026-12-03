#!/usr/bin/env bash
# Installation complète (exécutée à la création du Codespace, ou à la main : npm run setup).
cd "$(dirname "$0")/.." || exit 1

echo "══ 1/4 Outils Linux ══"
bash scripts/setup-tools.sh

echo "══ 2/4 Dépendances Node.js ══"
npm install --no-audit --no-fund

echo "══ 3/4 Token d'accès ══"
if grep -Eq '^TERMINAL_TOKEN=[^[:space:]]{12,}' .env 2>/dev/null; then
  echo "[token] token déjà présent dans .env (conservé)"
else
  node scripts/gen-token.js
fi

echo "══ 4/4 Ollama ══"
bash scripts/setup-ollama.sh

echo
echo "Installation terminée. TermiLin démarre automatiquement à chaque ouverture du Codespace."
echo "Pour le lancer tout de suite :  npm run up"
