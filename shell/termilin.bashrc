# Chargé par TermiLin à la place de ~/.bashrc (qui est d'abord chargé ci-dessous).
[ -f "$HOME/.bashrc" ] && . "$HOME/.bashrc"

# Filet de sécurité : si le serveur n'a pas pu intercepter une ligne "ai ..."
# (historique avec les flèches, Tab, ...), bash exécute cette fonction, qui renvoie la
# question au serveur (séquence invisible). Astuce : une apostrophe ou un ? dans la
# question peut gêner bash ici ; entoure alors la question de guillemets.
ai() {
  if [ "$#" -eq 0 ]; then
    echo "Usage : ai <question>"
    return 1
  fi
  printf '\033]777;termilin-ai;%s\007' "$(printf '%s' "$*" | base64 | tr -d '\n')"
}
