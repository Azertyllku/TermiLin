# TermiLin

Un terminal Linux accessible depuis le navigateur, avec un **agent IA intégré** (Ollama, 100 % gratuit), conçu pour tourner dans **GitHub Codespaces**.

- Frontend : HTML5 + [Xterm.js](https://xtermjs.org/) (thème sombre, plein écran)
- Backend : Node.js + Express + `node-pty` (`/bin/bash`) + Socket.io
- IA : toute ligne qui commence par `ai ` est envoyée à Ollama (`/api/generate`) et la réponse s'affiche en streaming dans le terminal
- Sécurité : token obligatoire à la connexion WebSocket

## Structure

```
TermiLin/
├── .env.example        # modèle de configuration (copier en .env)
├── .gitignore
├── package.json
├── server.js           # PTY Bash, WebSocket, interception « ai », appel Ollama
├── scripts/
│   └── gen-token.js    # npm run token : génère un token valide dans .env
└── public/
    └── index.html      # interface Xterm.js + écran de connexion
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

### 3. Générer le token

```bash
npm run token
```

La commande écrit un token aléatoire (48 caractères) directement dans `.env` et l'affiche. Plus besoin de copier-coller depuis un fichier : tu n'as qu'à coller la valeur affichée dans le navigateur.

Le serveur refuse de démarrer sans `TERMINAL_TOKEN` (12 caractères minimum).

### 4. Lancer

```bash
npm start
```

Au démarrage, le serveur affiche la source du token, sa longueur et une empreinte :

```
[token] source : fichier /workspaces/TermiLin/.env
[token] 48 caractères, forme 3fa…9c1, empreinte 1a2b3c4d
```

### 5. Ouvrir dans le navigateur (onglet « Ports »)

1. Dans VS Code (Codespaces), ouvre l'onglet **PORTS**.
2. Le port **3000** apparaît automatiquement (sinon : *Forward a Port* → `3000`).
3. Laisse la visibilité sur **Private**. Ne mets **jamais** Public : ce terminal donne un accès complet au Codespace.
4. Clique sur l'icône globe (*Open in Browser*) ou ouvre `https://<nom>-3000.app.github.dev`, puis colle ton token dans l'écran de connexion.

## Utilisation

```bash
ls
ip a
cat package.json
ai comment afficher mon adresse ip en linux ?
```

La réponse de l'IA s'affiche en cyan, en streaming. **Ctrl+C** interrompt une réponse en cours.

## Le token est refusé ? Checklist

L'écran de connexion indique la cause (longueur incorrecte, ou valeur différente), et le serveur affiche une ligne `[auth] refusé ...` avec les longueurs et empreintes reçues/attendues.

1. **Un ancien serveur tourne encore** (cause n°1). Il garde l'ancien token en mémoire. Au démarrage, `npm start` affiche alors `EADDRINUSE`. Arrête tout puis relance :
   ```bash
   pkill -f "node server.js"
   npm start
   ```
2. **Le token a été régénéré sans redémarrer le serveur.** Après chaque `npm run token` ou modification de `.env`, il faut redémarrer (Ctrl+C puis `npm start`).
3. **Plusieurs tokens générés.** Chaque exécution de `npm run token` en crée un nouveau : seul le dernier est valable. Utilise celui affiché par la dernière exécution (ou `cat .env`).
4. **Copier-coller imparfait** (espace, retour à la ligne, caractère perdu). Les espaces, retours et caractères invisibles sont retirés automatiquement ; si la longueur est fausse, le message te le dit. Coche « Afficher le token » pour vérifier.
5. **Un `TERMINAL_TOKEN` existe déjà dans l'environnement** (secret Codespaces, `export`...). Le fichier `.env` est désormais prioritaire, et `[token] source` indique d'où vient la valeur utilisée.
6. **`.env` introuvable** (mauvais dossier, fichier non créé). Le serveur le dit au démarrage ; relance `npm run token` depuis le dossier du projet.
7. **Token mis en cache dans l'onglet.** Il est effacé automatiquement dès qu'il est refusé ; sinon, ferme l'onglet et rouvre l'adresse du port.

## Fonctionnement de l'interception

- Les frappes sont transmises à Bash en direct, et le serveur reconstitue la ligne tapée.
- À l'appui sur Entrée, si la ligne commence par `ai `, Bash reçoit Ctrl+U (la ligne est effacée sans être exécutée), Ollama est appelé en streaming et chaque morceau de texte est réinjecté dans Xterm.js.
- Un Entrée final est envoyé à Bash pour afficher un nouveau prompt.

## Limites connues

- Si tu rappelles une ligne `ai ...` avec la flèche haut, ou utilises Tab / Ctrl+A / Ctrl+W, le suivi de ligne devient incertain : Bash exécute alors la ligne (`ai: command not found`). Retape-la.
- Pas de mémoire de conversation : chaque `ai ...` est indépendant.
- Un Codespace s'endort après environ 30 min d'inactivité : relance `nohup ollama serve > ~/ollama.log 2>&1 &` puis `npm start`.
- Toute personne qui possède le token exécute des commandes sur ton Codespace : garde-le secret.

## Autres problèmes

| Problème | Solution |
|---|---|
| `[Erreur IA] Impossible de joindre Ollama` | `nohup ollama serve > ~/ollama.log 2>&1 &` |
| `Modèle introuvable` | `ollama pull llama3.2:1b` (ou le modèle de `.env`) |
| `npm install` échoue sur node-pty | `sudo apt-get install -y build-essential python3` |
| Écran noir / « Serveur injoignable » | Vérifie que `npm start` tourne et que le port 3000 est transféré |
