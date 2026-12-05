'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const os = require('os');

// Le fichier .env est lu depuis le dossier du projet (peu importe d'où on lance node)
// et il est PRIORITAIRE sur d'éventuelles variables déjà présentes dans le shell
// ou dans les secrets Codespaces (sinon un vieux TERMINAL_TOKEN pourrait l'emporter).
const ENV_PATH = path.join(__dirname, '.env');
const dotenvResult = require('dotenv').config({ path: ENV_PATH, override: true });

const express = require('express');
const { Server } = require('socket.io');
const pty = require('node-pty');
const { LineTracker } = require('./lib/line-tracker');
const { createOscFilter } = require('./lib/osc-filter');
const { normalizeQuestion, parseExecRequest, sanitizeCommand, assessCommand, parsePlan } = require('./lib/linuxia');
const { createFileHandlers } = require('./lib/files');

// ---------------------------------------------------------------------------
// Utilitaires token
// ---------------------------------------------------------------------------
// Retire espaces, retours à la ligne, caractères invisibles (zero-width) et
// guillemets autour du token. Appliqué côté serveur ET sur la saisie du navigateur,
// pour qu'un copier-coller imparfait ne fasse pas échouer la connexion.
function normalizeToken(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, '').replace(/^["'`]+|["'`]+$/g, '');
}

const fingerprint = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
const mask = (s) => (s.length < 8 ? '*'.repeat(s.length) : `${s.slice(0, 3)}…${s.slice(-3)}`);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = '0.0.0.0'; // indispensable pour le proxy de GitHub Codespaces
const RAW_TOKEN = process.env.TERMINAL_TOKEN;
const TOKEN = normalizeToken(RAW_TOKEN);
const TOKEN_FROM_ENV_FILE = Boolean(dotenvResult.parsed && dotenvResult.parsed.TERMINAL_TOKEN);
const TOKEN_SOURCE = TOKEN_FROM_ENV_FILE
  ? `fichier ${ENV_PATH}`
  : "variable d'environnement du système (aucune ligne TERMINAL_TOKEN lue dans .env)";
// 127.0.0.1 plutôt que "localhost" : évite les soucis de résolution IPv6 (::1)
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:1b';

// Fichier rc de bash qui définit la fonction de secours "ai" (voir shell/termilin.bashrc)
const RCFILE = path.join(__dirname, 'shell', 'termilin.bashrc');

// LinuxIA : exécution de commandes demandée à l'IA (ai exécute 'ip')
//   LINUXIA_EXEC=on|off         (défaut : on)
//   LINUXIA_CONFIRM=auto|always (défaut : auto = seules les commandes saisies par toi, en lecture seule,
//                                partent sans confirmation ; always = toujours demander)
const EXEC_MODE = (process.env.LINUXIA_EXEC || 'on').trim().toLowerCase() === 'off' ? 'off' : 'on';
const CONFIRM_MODE = (process.env.LINUXIA_CONFIRM || 'auto').trim().toLowerCase() === 'always' ? 'always' : 'auto';

// Envoi / récupération de fichiers depuis la page
const UPLOAD_DIR = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(os.homedir(), 'uploads');
const MAX_UPLOAD_MB = Math.max(1, parseInt(process.env.MAX_UPLOAD_MB, 10) || 100);
const MAX_DOWNLOAD_MB = Math.max(1, parseInt(process.env.MAX_DOWNLOAD_MB, 10) || 200);

const SYSTEM_PROMPT =
  "Tu es LinuxIA, l'assistant IA du terminal TermiLin (Linux, bash). " +
  'Réponds en français, de façon courte et précise. ' +
  'Donne les commandes exactes à taper. ' +
  "Tu peux aussi exécuter une commande à la place de l'utilisateur quand il écrit : ai exécute 'ip'. " +
  "N'utilise pas de Markdown (pas de ``` ni de **), uniquement du texte brut.";

// Prompt du mode « plan » : le modèle transforme une demande en UNE commande (réponse JSON)
const PLAN_PROMPT =
  "Tu es LinuxIA, l'assistant du terminal TermiLin (Linux Debian/Ubuntu, bash). " +
  "L'utilisateur décrit ce qu'il veut faire. Réponds UNIQUEMENT par un objet JSON avec deux champs : " +
  '"command" = UNE seule commande bash sur une seule ligne (les pipes sont autorisés), sans sudo sauf si indispensable, jamais destructive ; ' +
  '"explanation" = une phrase courte en français qui explique ce que fait la commande.';

if (!TOKEN || TOKEN.length < 12) {
  console.error(
    '[ERREUR] TERMINAL_TOKEN est absent ou trop court (12 caractères minimum).\n' +
      `  Fichier .env cherché ici : ${ENV_PATH} (${fs.existsSync(ENV_PATH) ? 'trouvé' : 'INTROUVABLE'})\n` +
      '  Solution : lance  npm run token  (génère et écrit un token valide dans .env)'
  );
  process.exit(1);
}

if (typeof RAW_TOKEN === 'string' && RAW_TOKEN !== TOKEN) {
  console.warn(
    '[token] Attention : le token de .env contenait des espaces, guillemets ou caractères invisibles. ' +
      'Ils ont été retirés automatiquement.'
  );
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

// Le premier mot de la demande est-il une commande existante (dans le PATH du serveur) ?
const SHELL_BUILTINS = new Set(['cd', 'echo', 'pwd', 'type', 'alias', 'history', 'export', 'set', 'unset', 'ulimit', 'umask', 'jobs', 'test']);

function isCommandAvailable(token) {
  if (!token) return false;
  if (SHELL_BUILTINS.has(token)) return true;
  const isExecutableFile = (file) => {
    try {
      return fs.statSync(file).isFile() && (fs.accessSync(file, fs.constants.X_OK), true);
    } catch (_) {
      return false;
    }
  };
  if (token.includes('/')) return isExecutableFile(token);
  return (process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
    .some((dir) => isExecutableFile(path.join(dir, token)));
}

/**
 * Demande à Ollama de transformer une description en UNE commande (réponse JSON structurée).
 * Retourne { command, explanation }.
 */
async function planCommand(request, signal) {
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      system: PLAN_PROMPT,
      prompt: request,
      stream: false,
      format: {
        type: 'object',
        properties: { command: { type: 'string' }, explanation: { type: 'string' } },
        required: ['command', 'explanation'],
      },
      options: { temperature: 0 },
    }),
    signal,
  });

  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new Error(`Ollama a répondu ${res.status} : ${details.slice(0, 200)}`);
  }
  const data = await res.json();
  return parsePlan(data.response);
}

// ---------------------------------------------------------------------------
// Serveur HTTP + WebSocket
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (_req, res) => res.type('text').send('ok'));

// Envoi / récupération de fichiers (même token que le terminal, en-tête Authorization: Bearer)
const files = createFileHandlers({
  uploadDir: UPLOAD_DIR,
  maxUploadBytes: MAX_UPLOAD_MB * 1024 * 1024,
  maxDownloadBytes: MAX_DOWNLOAD_MB * 1024 * 1024,
  searchRoots: [os.homedir(), __dirname, UPLOAD_DIR],
  authenticate: (req) => {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    return tokenIsValid(normalizeToken(match ? match[1] : ''));
  },
});
app.post('/api/upload', files.upload);
app.get('/api/download', files.download);

const server = http.createServer(app);
const io = new Server(server);

// Authentification : le token doit être fourni à la connexion WebSocket
io.use((socket, next) => {
  const received = normalizeToken(socket.handshake.auth && socket.handshake.auth.token);

  if (tokenIsValid(received)) return next();

  const reason = received.length === 0 ? 'empty' : received.length !== TOKEN.length ? 'length' : 'mismatch';

  // Diagnostic dans la console du serveur (visible uniquement par toi)
  console.warn(
    `[auth] refusé (${reason}) | reçu : ${received.length} car., forme ${mask(received)}, empreinte ${fingerprint(received)}` +
      ` | attendu : ${TOKEN.length} car., forme ${mask(TOKEN)}, empreinte ${fingerprint(TOKEN)}`
  );

  const err = new Error('unauthorized');
  err.data = { reason, received: received.length, expected: TOKEN.length };
  // Petit délai pour ralentir d'éventuelles tentatives en rafale
  setTimeout(() => next(err), 400);
});

io.on('connection', (socket) => {
  let term = null; // pseudo-terminal bash de cette connexion
  let aiAbort = null; // AbortController de la requête IA en cours
  let pendingConfirm = null; // commande proposée par LinuxIA en attente de ta réponse [o/N]
  const tracker = new LineTracker(); // suit la ligne tapée (frappe, collage...)

  const toTerminal = (text) => socket.emit('output', text);

  // ----- Agent IA --------------------------------------------------------
  // Affiche la réponse d'Ollama en streaming (aiAbort doit être défini avant l'appel)
  async function streamAnswer(question) {
    const { signal } = aiAbort;
    toTerminal(`${C.cyan}🤖 LinuxIA ▸ `);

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

  // Écrit la commande dans le shell, comme si tu l'avais tapée (elle s'affiche et s'exécute normalement)
  function typeIntoShell(command) {
    if (term) term.write(`${command}\r`);
  }

  // Termine une action LinuxIA : on libère l'entrée et, si besoin, on réaffiche un prompt propre
  function endAI({ prompt }) {
    aiAbort = null;
    if (prompt && term) term.write('\r');
  }

  // ai exécute 'ip' : commande directe, ou description que le modèle traduit en commande
  async function runExec(request) {
    const { signal } = aiAbort;
    const say = (text) => toTerminal(`${C.cyan}🤖 LinuxIA ▸ ${text}${C.reset}\r\n`);
    const warn = (text) => toTerminal(`${C.red}🤖 LinuxIA ▸ ${text}${C.reset}\r\n`);

    try {
      if (EXEC_MODE === 'off') {
        warn("l'exécution de commandes est désactivée (LINUXIA_EXEC=off dans .env).");
        return endAI({ prompt: true });
      }
      if (request.kind === 'empty') {
        say("quelle commande dois-je exécuter ? Exemple : ai exécute 'ip a'");
        return endAI({ prompt: true });
      }

      let command = request.command;
      let explanation = '';
      let fromUser = true;

      if (request.kind === 'plan') {
        say('je cherche la bonne commande…');
        const plan = await planCommand(request.request, signal);
        command = plan.command;
        explanation = plan.explanation;
        fromUser = false; // proposée par le modèle : confirmation obligatoire
      }

      const clean = sanitizeCommand(command);
      if (!clean.ok) {
        warn(`commande refusée : ${clean.reason}.`);
        return endAI({ prompt: true });
      }
      command = clean.command;

      const verdict = assessCommand(command);
      if (verdict.level === 'blocked') {
        warn(`commande refusée (${verdict.reason}) : ${command}`);
        toTerminal(`${C.yellow}   Tu peux la taper toi-même dans le terminal si tu en es sûr.${C.reset}\r\n`);
        return endAI({ prompt: true });
      }

      const needsConfirm = CONFIRM_MODE === 'always' || !fromUser || verdict.level === 'risky';
      if (!needsConfirm) {
        say("j'exécute :");
        endAI({ prompt: false });
        typeIntoShell(command);
        return undefined;
      }

      if (explanation) say(explanation);
      toTerminal(`${C.yellow}   ▶ ${command}${C.reset}\r\n`);
      if (verdict.level === 'risky') toTerminal(`${C.yellow}   Attention : ${verdict.reason}.${C.reset}\r\n`);
      toTerminal(`${C.cyan}Exécuter cette commande ? [o/N] ${C.reset}`);
      pendingConfirm = { command };
      endAI({ prompt: false });
      return undefined;
    } catch (err) {
      if (signal.aborted) toTerminal(`${C.yellow}[interrompu]${C.reset}\r\n`);
      else warn(`erreur : ${describeError(err)}`);
      return endAI({ prompt: true });
    }
  }

  // Une question : demande d'exécution (ai exécute 'ip') ou simple réponse en streaming
  async function handleQuestion(rawQuestion) {
    const question = normalizeQuestion(rawQuestion);
    const request = parseExecRequest(question, isCommandAvailable);
    if (request) await runExec(request);
    else await streamAnswer(question);
  }

  // Cas normal : le serveur a intercepté la ligne "ai ..." avant que bash ne l'exécute
  async function runAI(line) {
    if (aiAbort || !term) return;
    aiAbort = new AbortController();

    // On efface la ligne "ai ..." de la mémoire de bash (Ctrl+U) pour ne pas l'exécuter
    term.write('\x15');
    await sleep(60); // laisse bash finir de redessiner sa ligne

    // On réaffiche la question, puis on stream la réponse
    toTerminal(`${line}\r\n`);
    await handleQuestion(line.replace(/^ai\s+/, ''));
  }

  // Filet de sécurité : bash a exécuté la fonction "ai" (historique, Tab...) et nous renvoie la question
  async function runAIFromShell(question) {
    if (aiAbort || !term) return;
    aiAbort = new AbortController();
    await sleep(80); // laisse le prompt s'afficher
    toTerminal('\r\n');
    await handleQuestion(question);
  }

  const oscFilter = createOscFilter((question) => {
    runAIFromShell(question);
  });

  // ----- Démarrage du PTY (le client envoie sa taille) -------------------
  socket.on('start', (size) => {
    if (term) return;

    const cols = toInt(size && size.cols, 20, 500, 80);
    const rows = toInt(size && size.rows, 5, 200, 24);

    // On ne transmet pas le token au shell
    const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
    delete env.TERMINAL_TOKEN;

    const shellArgs = fs.existsSync(RCFILE) ? ['--rcfile', RCFILE] : [];

    term = pty.spawn('/bin/bash', shellArgs, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: process.env.HOME || process.cwd(),
      env,
    });

    term.onData((data) => {
      const visible = oscFilter(data); // retire la séquence privée de la fonction "ai"
      if (visible) toTerminal(visible);
    });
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

    // LinuxIA attend ta réponse [o/N] avant d'exécuter une commande
    if (pendingConfirm) {
      const { command } = pendingConfirm;
      pendingConfirm = null;
      const key = data.charAt(0);
      if (key === 'o' || key === 'O' || key === 'y' || key === 'Y') {
        toTerminal(`${key}\r\n`);
        typeIntoShell(command);
      } else {
        toTerminal(`n\r\n${C.yellow}🤖 LinuxIA ▸ annulé.${C.reset}\r\n`);
        if (term) term.write('\r');
      }
      return;
    }

    const { forward, aiLine } = tracker.feed(data);
    if (forward) term.write(forward);
    if (aiLine) runAI(aiLine);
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

// Port déjà pris = très souvent un ANCIEN serveur encore actif, avec l'ANCIEN token
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `[ERREUR] Le port ${PORT} est déjà utilisé : un ancien serveur tourne sûrement encore (avec l'ancien token !).\n` +
        '  Arrête-le avec :   pkill -f "node server.js"\n' +
        '  puis relance :     npm start'
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Terminal web prêt sur http://${HOST}:${PORT}`);
  console.log(`Modèle Ollama : ${OLLAMA_MODEL} (${OLLAMA_URL})`);
  console.log(`[linuxia] exécution de commandes : ${EXEC_MODE}, confirmation : ${CONFIRM_MODE}`);
  console.log(`[fichiers] envoi vers ${UPLOAD_DIR} (max ${MAX_UPLOAD_MB} Mo), récupération max ${MAX_DOWNLOAD_MB} Mo`);
  console.log(`[token] source : ${TOKEN_SOURCE}`);
  console.log(`[token] ${TOKEN.length} caractères, forme ${mask(TOKEN)}, empreinte ${fingerprint(TOKEN)}`);
  console.log('[token] Si le navigateur refuse ton token, compare avec les lignes [auth] affichées ici.');
});
