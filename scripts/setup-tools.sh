#!/usr/bin/env bash
# Installe les commandes Linux courantes qui manquent dans le conteneur
# (ip, ping, ifconfig, dig, htop, tree, jq, vim...). Sans danger à relancer.

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

PACKAGES=(
  iproute2 iputils-ping net-tools dnsutils traceroute whois
  curl wget ca-certificates openssh-client rsync
  htop procps psmisc lsof strace ncdu
  tree less file nano vim jq bc ripgrep
  unzip zip tar zstd xz-utils
  tmux git sqlite3 bash-completion
  build-essential python3
)

if ! command -v apt-get >/dev/null 2>&1; then
  echo "[tools] apt-get introuvable : étape ignorée"
  exit 0
fi

echo "[tools] mise à jour de la liste des paquets…"
$SUDO apt-get update -qq >/dev/null 2>&1 || echo "[tools] (apt update a signalé des avertissements, on continue)"

missing=()
for pkg in "${PACKAGES[@]}"; do
  dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg")
done

if [ "${#missing[@]}" -eq 0 ]; then
  echo "[tools] tous les outils sont déjà installés"
  exit 0
fi

echo "[tools] installation de : ${missing[*]}"
if ! $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}" >/dev/null; then
  echo "[tools] installation groupée échouée, essai paquet par paquet…"
  for pkg in "${missing[@]}"; do
    if $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$pkg" >/dev/null 2>&1; then
      echo "  ✔ $pkg"
    else
      echo "  ✖ $pkg (ignoré)"
    fi
  done
fi
echo "[tools] terminé"
