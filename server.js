'use strict';

require('dotenv').config();

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const pty = require('node-pty');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = '0.0.0.0'; // indispensable pour le proxy de GitHub Codespaces
const TOKEN = process.env.TERMINAL_TOKEN;
// 127.0.0.1 plutôt que "localhost" : évite les soucis de résolution IPv6 (::1)
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:1b';

const SYSTEM_PROMPT =
  'Tu es un assistant expert Linux intégré à un terminal. ' +
  'Réponds en français, de façon courte et précise. ' +
  'Donne les commandes exactes à taper. ' +
  "N'utilise pas de Markdown (pas de ``` ni de **), uniquement du texte brut.";

if (!TOKEN || TOKEN.length < 12) {
  console.error(
    '[ERREUR] La variable TERMINAL_TOKEN est absente ou trop courte (12 caractères minimum).\n' +
      'Crée un fichier .env avec par exemple : TERMINAL_TOKEN=$(openssl rand -hex 24)'
  );
  process.exit(1);
}

// Codes couleur ANSI pour l'affichage dans Xterm.js
const C = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
};

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toInt(value, min, max, fallback) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Comparaison à temps constant (on hache pour avoir deux longueurs identiques)
function tokenIsValid(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Interroge Ollama en streaming et appelle onToken() pour chaque morceau de texte.
 * L'API renvoie du NDJSON : un objet JSON par ligne, ex. {"response":"Bon","done":false}
 */
async function streamOllama(question, signal, onToken) {
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      system: SYSTEM_PROMPT,
      prompt: question,
      stream: true,
    }),
    signal,
  });

  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new Error(`Ollama a répondu ${res.status} : ${details.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    pending += decoder.decode(value, { stream: true });

    let newline;
    while ((newline = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, newline).trim();
      pending = pending.slice(newline + 1);
      if (!line) continue;

      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        continue; // ligne incomplète ou invalide : on ignore
      }
      if (obj.error) throw new Error(obj.error);
      if (obj.response) onToken(obj.response);
    }
  }
}

function describeError(err) {
  const code = err && err.cause && err.cause.code;
  if (code === 'ECONNREFUSED' || (err && err.message === 'fetch failed')) {
    return (
      `Impossible de joindre Ollama sur ${OLLAMA_URL}.\r\n` +
      'Lance-le dans un autre terminal : nohup ollama serve > ~/ollama.log 2>&1 &'
    );
  }
  if (err && /not found/i.test(err.message)) {
    return `Modèle "${OLLAMA_MODEL}" introuvable. Télécharge-le : ollama pull ${OLLAMA_MODEL}`;
  }
  return err && err.message ? err.message : String(err);
}

// ---------------------------------------------------------------------------
// Serveur HTTP + WebSocket
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (_req, res) => res.type('text').send('ok'));

const server = http.createServer(app);
const io = new Server(server);

// Authentification : le token doit être fourni à la connexion WebSocket
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if (tokenIsValid(token)) return next();
  return next(new Error('unauthorized'));
});

io.on('connection', (socket) => {
  let term = null; // pseudo-terminal bash de cette connexion
  let lineBuffer = ''; // ce que l'utilisateur est en train de taper
  let dirty = false; // true si la ligne a été modifiée par flèches/Tab/Ctrl-x (suivi peu fiable)
  let aiAbort = null; // AbortController de la requête IA en cours

  const toTerminal = (text) => socket.emit('output', text);

  // ----- Agent IA --------------------------------------------------------
  async function runAI(line) {
    const question = line.replace(/^ai\s+/, '').trim();
    aiAbort = new AbortController();
    const { signal } = aiAbort;

    // On efface la ligne "ai ..." de la mémoire de bash (Ctrl+U) pour ne pas l'exécuter
    term.write('\x15');
    await sleep(60); // laisse bash finir de redessiner sa ligne

    // On réaffiche la question, puis on stream la réponse
    toTerminal(`${line}\r\n`);
    toTerminal(`${C.cyan}🤖 `);

    try {
      await streamOllama(question, signal, (token) => {
        toTerminal(token.replace(/\r?\n/g, '\r\n'));
      });
      toTerminal(`${C.reset}\r\n`);
    } catch (err) {
      if (signal.aborted) {
        toTerminal(`${C.reset}${C.yellow}\r\n[réponse interrompue]${C.reset}\r\n`);
      } else {
        toTerminal(`${C.reset}${C.red}\r\n[Erreur IA] ${describeError(err)}${C.reset}\r\n`);
      }
    } finally {
      aiAbort = null;
      if (term) term.write('\r'); // fait réapparaître un prompt propre
    }
  }

  // ----- Gestion de la touche Entrée -------------------------------------
  function onEnter() {
    const line = lineBuffer;
    const wasDirty = dirty;
    lineBuffer = '';
    dirty = false;

    if (!wasDirty && /^ai\s+\S/.test(line)) {
      runAI(line); // pas de await : la boucle d'entrée s'arrête via aiAbort
      return;
    }
    term.write('\r'); // commande normale : on laisse bash l'exécuter
  }

  // ----- Démarrage du PTY (le client envoie sa taille) -------------------
  socket.on('start', (size) => {
    if (term) return;

    const cols = toInt(size && size.cols, 20, 500, 80);
    const rows = toInt(size && size.rows, 5, 200, 24);

    // On ne transmet pas le token au shell
    const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
    delete env.TERMINAL_TOKEN;

    term = pty.spawn('/bin/bash', [], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: process.env.HOME || process.cwd(),
      env,
    });

    term.onData((data) => toTerminal(data));
    term.onExit(({ exitCode }) => {
      toTerminal(`\r\n${C.yellow}[shell terminé, code ${exitCode}]${C.reset}\r\n`);
      term = null;
      socket.disconnect(true);
    });
  });

  // ----- Frappes clavier venant du navigateur ----------------------------
  socket.on('input', (data) => {
    if (!term || typeof data !== 'string') return;

    // Pendant qu'une réponse IA s'affiche, seul Ctrl+C est accepté (pour l'interrompre)
    if (aiAbort) {
      if (data.includes('\x03')) aiAbort.abort();
      return;
    }

    // Séquences d'échappement (flèches, Home, Fin...) : on transmet, mais le suivi de ligne devient incertain
    if (data.startsWith('\x1b')) {
      term.write(data);
      dirty = true;
      return;
    }

    for (const ch of data) {
      if (ch === '\r') {
        onEnter();
        if (aiAbort) break; // une requête IA vient de démarrer : on ignore le reste du collage
        continue;
      }

      const code = ch.codePointAt(0);

      if (ch === '\x7f' || ch === '\b') {
        // Retour arrière
        lineBuffer = Array.from(lineBuffer).slice(0, -1).join('');
      } else if (ch === '\x03' || ch === '\x15') {
        // Ctrl+C / Ctrl+U : la ligne est annulée
        lineBuffer = '';
        dirty = false;
      } else if (code < 0x20 || code === 0x7f) {
        // Tab, Ctrl+A, Ctrl+W, etc. : bash modifie la ligne d'une façon qu'on ne suit pas
        dirty = true;
      } else {
        lineBuffer += ch; // caractère imprimable
      }

      term.write(ch);
    }
  });

  // ----- Redimensionnement -----------------------------------------------
  socket.on('resize', (size) => {
    if (!term) return;
    try {
      term.resize(toInt(size && size.cols, 20, 500, 80), toInt(size && size.rows, 5, 200, 24));
    } catch (_) {
      /* le PTY est peut-être déjà fermé */
    }
  });

  // ----- Déconnexion : on nettoie tout -----------------------------------
  socket.on('disconnect', () => {
    if (aiAbort) aiAbort.abort();
    if (term) {
      try {
        term.kill();
      } catch (_) {}
      term = null;
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Terminal web prêt sur http://${HOST}:${PORT}`);
  console.log(`Modèle Ollama : ${OLLAMA_MODEL} (${OLLAMA_URL})`);
});
