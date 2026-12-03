# Chargé par TermiLin à la place de ~/.bashrc.
# But : retrouver les MÊMES commandes que dans le terminal normal du Codespace
# (même utilisateur, mêmes fichiers, mêmes outils : sudo, apt, git, node, python...).

_termilin_path="$PATH"
[ -f /etc/profile ] && . /etc/profile
[ -f "$HOME/.bashrc" ] && . "$HOME/.bashrc"

# On remet les dossiers que le serveur avait dans son PATH et que les profils auraient écrasés
IFS=: read -ra _termilin_dirs <<< "$_termilin_path"
for _d in "${_termilin_dirs[@]}"; do
  case ":$PATH:" in
    *":$_d:"*) ;;
    *) PATH="$PATH:$_d" ;;
  esac
done
export PATH
unset _termilin_path _termilin_dirs _d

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
