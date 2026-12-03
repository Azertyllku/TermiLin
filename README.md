# TermiLin

Un terminal Linux accessible depuis le navigateur, avec un **agent IA intégré** (Ollama, 100 % gratuit), conçu pour tourner dans **GitHub Codespaces**.

- Frontend : HTML5 + [Xterm.js](https://xtermjs.org/) (thème sombre, plein écran)
- Backend : Node.js + Express + `node-pty` (`/bin/bash`) + Socket.io
- IA : toute ligne qui commence par `ai ` est envoyée à Ollama et la réponse s'affiche en streaming
- Sécurité : token obligatoire à la connexion WebSocket
- **Démarrage automatique** : Ollama et TermiLin se lancent tout seuls à chaque ouverture du Codespace

## Un vrai terminal Linux

TermiLin ouvre un vrai `bash` dans le même conteneur que ton terminal VS Code : même utilisateur, mêmes fichiers, `sudo`, `apt`, `git`, `node`, `python3`, `vim`, `htop`... Toutes les commandes du terminal normal fonctionnent. Les outils courants qui manquent parfois dans le conteneur (`ip`, `ping`, `ifconfig`, `dig`, `traceroute`, `htop`, `tree`, `jq`, `rg`...) sont installés automatiquement par `scripts/setup-tools.sh`.

## Structure

```
TermiLin/
├── .devcontainer/devcontainer.json   # config Codespaces : installation + démarrage auto
├── .env.example                      # modèle de configuration
├── server.js                         # PTY Bash, WebSocket, token, interception « ai »
├── lib/                              # suivi de la ligne tapée, filtre de la fonction ai
├── shell/termilin.bashrc             # environnement du shell + fonction ai de secours
├── public/index.html                 # interface Xterm.js + écran de connexion
├── scripts/                          # installation, démarrage, arrêt, token
└── test/                             # tests (npm test)
```

## Installation automatique (nouveau Codespace)

Crée un Codespace sur ce dépôt : `.devcontainer/devcontainer.json` lance tout seul `scripts/setup-all.sh` (outils Linux, `npm install`, token, Ollama + modèle), puis `scripts/start-all.sh` à chaque démarrage. Ensuite, ouvre l'onglet **PORTS**, port **3000** (icône globe), et colle le token (`cat .env`).

## Codespace déjà existant

```bash
git pull
npm run stop      # arrête un ancien serveur lancé avec npm start
npm run setup     # outils Linux, dépendances, token (conservé s'il existe), Ollama
npm run up        # lance Ollama et TermiLin en arrière-plan
```

Le démarrage automatique sera pris en compte à la prochaine reconstruction du conteneur (palette de commandes → *Codespaces: Rebuild Container*). Une reconstruction réinstalle Ollama et retélécharge le modèle, automatiquement.

## Commandes npm

| Commande | Effet |
|---|---|
| `npm run up` | démarre Ollama et TermiLin (arrière-plan), sans doublon |
| `npm run stop` | arrête TermiLin (Ollama reste lancé) |
| `npm run restart` | redémarre TermiLin (après un changement de `.env` par exemple) |
| `npm run token` | génère un nouveau token dans `.env` (puis `npm run restart`) |
| `npm run setup` | installation complète |
| `npm start` | lance le serveur au premier plan (pour voir les logs en direct) |
| `npm test` | lance les tests |

Logs : `tail -f termilin.log` (serveur), `tail -f ~/ollama.log` (Ollama).

## Utilisation

```bash
ls
ip a
sudo apt update
ai comment afficher mon adresse ip en linux ?
```

La réponse de l'IA s'affiche en cyan, en streaming. **Ctrl+C** interrompt une réponse en cours. La question peut être tapée ou collée.

## Le token est refusé ? Checklist

L'écran de connexion indique la cause, et le serveur écrit une ligne `[auth] refusé ...` dans `termilin.log`.

1. **Ancien serveur encore actif** : `npm run restart`.
2. **Token régénéré sans redémarrage** : après `npm run token`, fais `npm run restart`.
3. **Plusieurs tokens générés** : seul le dernier est valable (`cat .env`).
4. **Copier-coller imparfait** : espaces et caractères invisibles sont retirés automatiquement ; si la longueur est fausse, l'écran de connexion l'indique.
5. **`TERMINAL_TOKEN` déjà défini ailleurs** : `.env` est prioritaire.

## Autres problèmes

| Problème | Solution |
|---|---|
| `[Erreur IA] Impossible de joindre Ollama` | `npm run up` (relance Ollama), puis `tail ~/ollama.log` si ça persiste |
| `Modèle introuvable` | `ollama pull llama3.2:1b` ou attendre la fin du téléchargement (`tail -f ~/ollama-pull.log`) |
| `xhr poll error` dans le navigateur | le serveur ne tourne pas : `npm run up` |
| `npm start` → `EADDRINUSE` | TermiLin tourne déjà en arrière-plan : `npm run restart` |
| `npm install` échoue sur node-pty | `sudo apt-get install -y build-essential python3` |

## Limites connues

- Pas de mémoire de conversation : chaque `ai ...` est indépendant.
- Ligne `ai ...` rappelée par l'historique ou complétée avec Tab : la réponse arrive après une ligne de prompt supplémentaire ; une apostrophe ou un `?` dans la question peut gêner bash, mets-la entre guillemets.
- Toute personne qui possède le token exécute des commandes sur ton Codespace : garde-le secret et le port en **Private**.
