# TermiLin

Un terminal Linux accessible depuis le navigateur, avec **LinuxIA**, un agent IA intégré (Ollama, 100 % gratuit) qui répond à tes questions et peut **exécuter des commandes à ta place**. Conçu pour tourner dans **GitHub Codespaces**.

- Frontend : HTML5 + [Xterm.js](https://xtermjs.org/) (thème sombre, plein écran)
- Backend : Node.js + Express + `node-pty` (`/bin/bash`) + Socket.io
- IA : toute ligne qui commence par `ai ` est envoyée à LinuxIA (Ollama), réponse en streaming
- Sécurité : token obligatoire (WebSocket et transferts de fichiers)
- **Démarrage automatique** : Ollama et TermiLin se lancent tout seuls à chaque ouverture du Codespace

## Un vrai terminal Linux

TermiLin ouvre un vrai `bash` dans le même conteneur que ton terminal VS Code : même utilisateur, mêmes fichiers, `sudo`, `apt`, `git`, `node`, `python3`, `vim`, `htop`... Les outils courants qui manquent parfois (`ip`, `ping`, `ifconfig`, `dig`, `traceroute`, `tree`, `jq`, `rg`...) sont installés par `scripts/setup-tools.sh`.

## LinuxIA : exécuter des commandes

```bash
ai "execute 'ip'"                       # commande donnée par toi
ai exécute 'ip a'
ai exécute ls -la
ai exécute la commande qui affiche l'espace disque   # LinuxIA trouve la commande
ai comment afficher mon ip ?             # simple question : réponse en texte, rien n'est exécuté
```

La commande est **tapée dans ton shell** : tu la vois s'afficher et s'exécuter comme si tu l'avais saisie, avec le même dossier courant et les mêmes droits. Verbes reconnus au début de la phrase : `exécute`, `execute`, `lance`, `run`.

### Ce qui part tout de suite, ce qui demande confirmation, ce qui est refusé

| Cas | Comportement |
|---|---|
| Commande **donnée par toi**, en lecture seule (`ip`, `ls`, `cat`, `ps`, `df`, `ping`, `git status`...) | exécutée directement |
| Commande **proposée par le modèle** (tu as décrit ce que tu veux) | toujours **confirmation** `[o/N]` (Entrée = annuler) |
| Commande qui **modifie** quelque chose (`sudo`, `rm`, `mv`, `apt`, `git push`, redirection `>`, `$(...)`...) | **confirmation** `[o/N]` |
| Commande **destructrice** (`rm -rf /`, `rm -rf ~`, `mkfs`, `dd` vers un disque, fork bomb, `curl ... \| sh`, `shutdown`...) | **refusée**, même avec confirmation |

Règles supplémentaires : une seule commande sur une ligne (pas de saut de ligne ni de caractère de contrôle), 300 caractères maximum, pas de `!` (expansion d'historique bash). **Ctrl+C** interrompt LinuxIA pendant qu'elle réfléchit.

Ces garde-fous sont des **filtres pratiques, pas une sécurité absolue** : ce n'est pas un bac à sable, et tu restes responsable de ce que tu confirmes. Lis toujours la commande affichée avant de répondre `o`.

Réglages dans `.env` :

| Variable | Effet |
|---|---|
| `LINUXIA_EXEC=off` | désactive complètement l'exécution de commandes (LinuxIA ne fait que répondre) |
| `LINUXIA_CONFIRM=always` | demande confirmation pour **toutes** les commandes, même les lectures seules |

## Envoyer et récupérer des fichiers

Deux boutons en haut à droite de la page :

- **⬆ Envoyer** (ou glisser-déposer des fichiers sur la page) : les fichiers arrivent dans `~/uploads/` du Codespace, sans jamais écraser un fichier existant (`a.txt`, `a (1).txt`...).
- **⬇ Récupérer** : indique un chemin (absolu, relatif ou avec `~`) et le fichier est téléchargé par ton navigateur. Pour un dossier : `zip -r dossier.zip dossier`, puis récupère le `.zip`.

Limites par défaut : 100 Mo à l'envoi, 200 Mo à la récupération (`MAX_UPLOAD_MB`, `MAX_DOWNLOAD_MB`, dossier `UPLOAD_DIR` dans `.env`). Seuls les fichiers que tu choisis sont concernés : TermiLin n'a aucun accès à ton ordinateur en dehors de ce que tu envoies.

## Structure

```
TermiLin/
├── .devcontainer/devcontainer.json   # config Codespaces : installation + démarrage auto
├── .env.example                      # modèle de configuration
├── server.js                         # PTY Bash, WebSocket, token, LinuxIA, fichiers
├── lib/
│   ├── line-tracker.js               # suivi de la ligne tapée (frappe, collage)
│   ├── osc-filter.js                 # filet de secours de la fonction bash ai
│   ├── linuxia.js                    # analyse des demandes d'exécution + garde-fous
│   └── files.js                      # envoi / récupération de fichiers
├── shell/termilin.bashrc             # environnement du shell + fonction ai de secours
├── public/index.html                 # interface Xterm.js, connexion, boutons fichiers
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
ai exécute 'ip a'
```

La réponse de LinuxIA s'affiche en cyan, en streaming. **Ctrl+C** interrompt une réponse en cours. La question peut être tapée ou collée.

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
| `ai exécute la commande qui...` renvoie une erreur de format | mets à jour Ollama (la sortie JSON structurée demande une version récente) : `curl -fsSL https://ollama.com/install.sh \| sh` |
| `xhr poll error` dans le navigateur | le serveur ne tourne pas : `npm run up` |
| `npm start` → `EADDRINUSE` | TermiLin tourne déjà en arrière-plan : `npm run restart` |
| `npm install` échoue sur node-pty | `sudo apt-get install -y build-essential python3` |

## Limites connues

- Pas de mémoire de conversation : chaque `ai ...` est indépendant.
- Ligne `ai ...` rappelée par l'historique ou complétée avec Tab : la réponse arrive après une ligne de prompt supplémentaire ; une apostrophe ou un `?` dans la question peut gêner bash, mets-la entre guillemets.
- Le petit modèle par défaut (`llama3.2:1b`) se trompe parfois de commande : c'est pour ça que ses propositions demandent toujours confirmation.
- Toute personne qui possède le token exécute des commandes sur ton Codespace : garde-le secret et le port en **Private**.
