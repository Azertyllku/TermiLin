'use strict';

// LinuxIA : analyse des demandes d'exécution de commandes ("ai exécute 'ip'") et garde-fous.
// Aucune dépendance : fonctions pures, testées dans test/linuxia.test.js.

const MAX_COMMAND_LENGTH = 300;

// ---------------------------------------------------------------------------
// Question -> demande d'exécution
// ---------------------------------------------------------------------------

// Retire une paire de guillemets qui englobe toute la question : ai "execute 'ip'"
function normalizeQuestion(q) {
  let s = String(q == null ? '' : q).trim();
  const m = /^(["'`])([\s\S]*)\1$/.exec(s);
  if (m && !m[2].includes(m[1])) s = m[2].trim();
  return s;
}

const EXEC_VERB = /^(?:ex[eé]cut(?:er|ez|e)|lanc(?:er|ez|e)|run)(?![\p{L}\p{N}])([\s\S]*)$/iu;
// Une citation = guillemets collés à des mots, pas une apostrophe française (l'adresse, d'un...)
const QUOTED = /(?<![\p{L}\p{N}])(["'`])((?:(?!\1)[^\n])+?)\1(?![\p{L}\p{N}])/u;

/**
 * Retourne :
 *  - null                               : pas une demande d'exécution
 *  - { kind: 'empty' }                  : verbe sans commande
 *  - { kind: 'direct', command, quoted }: commande donnée par l'utilisateur
 *  - { kind: 'plan', request }          : description en langage naturel (le modèle propose la commande)
 */
function parseExecRequest(question, isCommand) {
  const m = EXEC_VERB.exec(String(question || '').trim());
  if (!m) return null;

  let rest = m[1].trim();
  rest = rest.replace(/^-?moi(?![\p{L}\p{N}])/iu, '').trim();
  rest = rest.replace(/^[:,]\s*/, '');
  rest = rest.replace(/^(?:la|cette|une)?\s*commande(?![\p{L}\p{N}])\s*[:,]?\s*/iu, '').trim();
  if (!rest) return { kind: 'empty' };

  const quoted = QUOTED.exec(rest);
  if (quoted) {
    const command = quoted[2].trim();
    return command ? { kind: 'direct', command, quoted: true } : { kind: 'empty' };
  }

  const first = rest.split(/\s+/)[0];
  if (typeof isCommand === 'function' && isCommand(first)) {
    return { kind: 'direct', command: rest, quoted: false };
  }
  return { kind: 'plan', request: rest };
}

// ---------------------------------------------------------------------------
// Validation de la commande avant de la taper dans le shell
// ---------------------------------------------------------------------------
function sanitizeCommand(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'commande vide' };
  const command = raw.trim();
  if (!command) return { ok: false, reason: 'commande vide' };
  if (command.length > MAX_COMMAND_LENGTH) {
    return { ok: false, reason: `commande trop longue (${MAX_COMMAND_LENGTH} caractères maximum)` };
  }
  if (/[\u0000-\u001f\u007f-\u009f]/.test(command)) {
    return { ok: false, reason: 'sauts de ligne et caractères de contrôle interdits' };
  }
  if (/!(?![\s=]|$)/.test(command)) {
    return { ok: false, reason: "le caractère ! (expansion de l'historique bash) n'est pas autorisé" };
  }
  return { ok: true, command };
}

// ---------------------------------------------------------------------------
// Évaluation du risque : blocked (refusée) / risky (confirmation) / safe (lecture seule)
// ---------------------------------------------------------------------------
const SYSTEM_DIRS = 'home|workspaces|etc|usr|var|bin|boot|lib|lib64|opt|root|sbin|dev|proc|sys';

const BLOCKED_PATTERNS = [
  [
    new RegExp(
      '\\brm\\s+(?:-\\S+\\s+)*(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)\\s+(?:-\\S+\\s+)*' +
        `(?:\\/\\*?|\\/(?:${SYSTEM_DIRS})\\/?|~\\/?|\\$HOME\\/?|\\$\\{HOME\\}\\/?|\\*|\\.\\.?\\/?)(?=\\s|$|[;&|])`
    ),
    'suppression récursive de la racine, d\'un dossier système, du dossier personnel ou du dossier courant',
  ],
  [/--no-preserve-root/, 'suppression de la racine du système'],
  [/\bmkfs(?:\.\w+)?\b/, 'formatage de disque'],
  [/\bdd\b[^;&|]*\bof=\/dev\//, 'écriture directe sur un disque'],
  [/>\s*\/dev\/(?:sd|hd|vd|nvme|mmcblk)/, 'écriture directe sur un disque'],
  [/:\(\)\s*\{\s*:\s*\|\s*:\s*&/, 'fork bomb'],
  [/\bchmod\s+(?:-\S+\s+)*(?:-[a-zA-Z]*R[a-zA-Z]*|--recursive)\s+(?:-\S+\s+)*\S+\s+\/(?:\s|$)/, 'changement récursif des droits de la racine'],
  [/\bchown\s+(?:-\S+\s+)*-[a-zA-Z]*R[a-zA-Z]*\s+(?:-\S+\s+)*\S+\s+\/(?:\s|$)/, 'changement récursif du propriétaire de la racine'],
  [/\|\s*(?:sudo\s+)?(?:ba|da|z|k)?sh\b/, 'envoi de contenu vers un shell (exécution à l\'aveugle)'],
  [/<\(\s*(?:curl|wget)\b/, 'exécution de contenu téléchargé à l\'aveugle'],
];

const BLOCKED_HEADS = new Set(['shutdown', 'reboot', 'halt', 'poweroff', 'init', 'telinit', 'fdisk', 'parted', 'wipefs', 'shred']);

const WRAPPERS = new Set(['sudo', 'env', 'nohup', 'time', 'nice', 'command', 'exec', 'builtin']);

const SAFE_HEADS = new Set([
  'ip', 'ifconfig', 'ls', 'll', 'la', 'pwd', 'whoami', 'id', 'hostname', 'uname', 'date', 'cal', 'uptime',
  'free', 'df', 'du', 'ps', 'top', 'htop', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'cut', 'uniq', 'jq',
  'which', 'whereis', 'type', 'echo', 'printenv', 'ping', 'traceroute', 'dig', 'nslookup', 'host', 'tree',
  'stat', 'file', 'lsof', 'ss', 'netstat', 'lscpu', 'lsblk', 'nproc', 'clear', 'sleep', 'true', 'false',
]);
const SAFE_GIT = new Set(['status', 'log', 'diff', 'show', 'rev-parse']);

function segmentsOf(command) {
  return command.split(/&&|\|\||[;|&\n]/).map((s) => s.trim()).filter(Boolean);
}

// Sépare les préfixes (sudo, env, VAR=x...) de la commande réelle
function headOf(segment) {
  const tokens = segment.split(/\s+/);
  let wrapped = false;
  let sudo = false;
  while (tokens.length) {
    const t = tokens[0];
    if (WRAPPERS.has(t)) {
      wrapped = true;
      if (t === 'sudo') sudo = true;
      tokens.shift();
      while (tokens[0] && tokens[0].startsWith('-')) tokens.shift();
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      wrapped = true;
      tokens.shift();
      continue;
    }
    break;
  }
  return { head: tokens[0] || '', args: tokens.slice(1), wrapped, sudo };
}

function assessCommand(command) {
  // On teste aussi la version sans guillemets ni antislash : rm -rf "/" ou bash -c "rm -rf /"
  const flat = command.replace(/["'`\\]/g, '');
  for (const [pattern, reason] of BLOCKED_PATTERNS) {
    if (pattern.test(command) || pattern.test(flat)) return { level: 'blocked', reason };
  }

  const segments = segmentsOf(command).map(headOf);

  for (const seg of segments) {
    if (BLOCKED_HEADS.has(seg.head) || seg.head.startsWith('mkfs')) {
      return { level: 'blocked', reason: `la commande « ${seg.head} » est interdite à LinuxIA` };
    }
  }

  if (/[<>`]|\$\(/.test(command)) {
    return { level: 'risky', reason: 'redirection ou substitution de commande' };
  }

  for (const seg of segments) {
    if (seg.sudo) return { level: 'risky', reason: 'droits administrateur (sudo)' };
    if (seg.wrapped) return { level: 'risky', reason: 'préfixe de commande (variable, env, nohup...)' };
    if (seg.head === 'git') {
      if (!SAFE_GIT.has(seg.args[0])) return { level: 'risky', reason: 'commande git qui peut modifier le dépôt' };
      continue;
    }
    if (!SAFE_HEADS.has(seg.head)) {
      return { level: 'risky', reason: `« ${seg.head} » peut modifier le système ou envoyer des données` };
    }
  }

  return { level: 'safe', reason: '' };
}

// ---------------------------------------------------------------------------
// Réponse JSON du modèle (mode "plan")
// ---------------------------------------------------------------------------
function parsePlan(text) {
  let obj;
  try {
    obj = JSON.parse(String(text || '').trim());
  } catch {
    throw new Error('Réponse du modèle illisible (JSON invalide).');
  }
  if (!obj || typeof obj.command !== 'string' || !obj.command.trim()) {
    throw new Error("Le modèle n'a proposé aucune commande.");
  }
  return {
    command: obj.command.trim(),
    explanation: typeof obj.explanation === 'string' ? obj.explanation.trim() : '',
  };
}

module.exports = {
  MAX_COMMAND_LENGTH,
  normalizeQuestion,
  parseExecRequest,
  sanitizeCommand,
  assessCommand,
  parsePlan,
};
