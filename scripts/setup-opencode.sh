#!/usr/bin/env bash
# Installe OpenCode (agent de code open source, interface terminal) dans le Codespace.
# Lancé par  /ia install  dans TermiLin, ou à la main : npm run setup:opencode
#
# OPENCODE_PKG=@opencode/cli  OpenCode 2 (défaut)
# OPENCODE_PKG=opencode-ai    OpenCode 1
cd "$(dirname "$0")/.." || exit 1

PKG="${OPENCODE_PKG:-@opencode/cli}"

version_of() {
  opencode --version 2>/dev/null | head -n1
}

if command -v opencode >/dev/null 2>&1; then
  echo "[opencode] déjà installé : $(version_of)"
  exit 0
fi

echo "[opencode] installation avec npm ($PKG)…"
if ! npm install -g "$PKG"; then
  echo "[opencode] npm a échoué, essai avec l'installateur officiel…"
  case "$PKG" in
    opencode-ai) INSTALL_URL="https://opencode.ai/install" ;;
    *) INSTALL_URL="https://opencode.ai/v2/install" ;;
  esac
  # On télécharge d'abord dans un fichier : un échec de curl ne passe pas inaperçu
  INSTALLER="$(mktemp)"
  if ! curl -fsSL "$INSTALL_URL" -o "$INSTALLER" || ! bash "$INSTALLER"; then
    rm -f "$INSTALLER"
    echo "[opencode] échec de l'installation (voir les messages ci-dessus)"
    exit 1
  fi
  rm -f "$INSTALLER"
fi

hash -r
if command -v opencode >/dev/null 2>&1; then
  echo "[opencode] installé : $(version_of)"
else
  echo "[opencode] installé, mais pas encore dans le PATH : ouvre un nouveau terminal ou tape  source ~/.bashrc"
fi

cat <<'MSG'

Pour commencer :
  /ia opencode        lance OpenCode (agent de code)
  /ia plan            lance OpenCode en mode analyse (ne modifie rien)
Dans OpenCode :
  /connect            choisir un fournisseur d'IA (clé API, ou modèles gratuits proposés)
  /models             choisir le modèle
  Tab                 passer de l'agent Build à l'agent Plan
  @general, @explore  déléguer une tâche à un sous-agent
MSG
