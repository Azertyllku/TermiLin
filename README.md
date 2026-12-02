# TermiLin

Un terminal Linux accessible depuis le navigateur, avec un **agent IA intégré** (Ollama, 100 % gratuit), conçu pour tourner dans **GitHub Codespaces**.

- Frontend : HTML5 + [Xterm.js](https://xtermjs.org/) (thème sombre, plein écran)
- Backend : Node.js + Express + `node-pty` (`/bin/bash`) + Socket.io
- IA : toute ligne qui commence par `ai ` est envoyée à Ollama (`/api/generate`) et la réponse s'affiche en streaming dans le terminal
- Sécurité : token obligatoire à la connexion WebSocket

## Structure

```
TermiLin/
├── .env.example      # modèle de configuration (copier en .env)
├── .gitignore
├── package.json
├── server.js         # PTY Bash, WebSocket, interception « ai », appel Ollama
└── public/
    └── index.html    # interface Xterm.js
```

## Installation (dans un Codespace)

### 1. Installer Ollama et un modèle léger

```bash
sudo apt-get update && sudo apt-get install -y zstd
curl -fsSL https://ollama.com/install.sh | sh

# Pas de systemd dans un Codespace : on lance Ollama en arrière-plan
nohup ollama serve > ~/ollama.log 2>&1 &

ollama pull llama3.2:1b
ollama run llama3.2:1b "Dis bonjour en une phrase"   # test
```

Le Codespace gratuit (2 cœurs, sans GPU) fait tourner `llama3.2:1b` correctement. Pour un autre modèle (`llama3.2`, `phi3`...), change `OLLAMA_MODEL` dans `.env` (plus lent).

### 2. Installer les dépendances Node.js

```bash
npm install
```

`node-pty` se compile à l'installation. Si ça échoue : `sudo apt-get install -y build-essential python3`.

### 3. Configurer le token

```bash
cp .env.example .env
sed -i "s/^TERMINAL_TOKEN=.*/TERMINAL_TOKEN=$(openssl rand -hex 24)/" .env
cat .env   # copie la valeur de TERMINAL_TOKEN
```

Le serveur refuse de démarrer sans `TERMINAL_TOKEN` (12 caractères minimum).

### 4. Lancer

```bash
npm start
```

### 5. Ouvrir dans le navigateur (onglet « Ports »)

1. Dans VS Code (Codespaces), ouvre l'onglet **PORTS**.
2. Le port **3000** apparaît automatiquement (sinon : *Forward a Port* → `3000`).
3. Laisse la visibilité sur **Private**. Ne mets **jamais** Public : ce terminal donne un accès complet au Codespace.
4. Clique sur l'icône globe (*Open in Browser*) ou ouvre `https://<nom>-3000.app.github.dev`, puis saisis ton token.

## Utilisation

```bash
ls
ip a
cat package.json
ai comment afficher mon adresse ip en linux ?
```

La réponse de l'IA s'affiche en cyan, en streaming. **Ctrl+C** interrompt une réponse en cours.

## Fonctionnement de l'interception

- Les frappes sont transmises à Bash en direct, et le serveur reconstitue la ligne tapée.
- À l'appui sur Entrée, si la ligne commence par `ai `, Bash reçoit Ctrl+U (la ligne est effacée sans être exécutée), Ollama est appelé en streaming et chaque morceau de texte est réinjecté dans Xterm.js.
- Un Entrée final est envoyé à Bash pour afficher un nouveau prompt.

## Limites connues

- Si tu rappelles une ligne `ai ...` avec la flèche haut, ou utilises Tab / Ctrl+A / Ctrl+W, le suivi de ligne devient incertain : Bash exécute alors la ligne (`ai: command not found`). Retape-la.
- Pas de mémoire de conversation : chaque `ai ...` est indépendant.
- Un Codespace s'endort après environ 30 min d'inactivité : relance `nohup ollama serve > ~/ollama.log 2>&1 &` puis `npm start`.
- Toute personne qui possède le token exécute des commandes sur ton Codespace : garde-le secret.

## Dépannage

| Problème | Solution |
|---|---|
| `[Erreur IA] Impossible de joindre Ollama` | `nohup ollama serve > ~/ollama.log 2>&1 &` |
| `Modèle introuvable` | `ollama pull llama3.2:1b` (ou le modèle de `.env`) |
| `npm install` échoue sur node-pty | `sudo apt-get install -y build-essential python3` |
| Écran noir / connexion impossible | Vérifie que `npm start` tourne et que le port 3000 est transféré |
| Token refusé en boucle | Vérifie `.env` et redémarre le serveur après modification |
