'use strict';

// Commande /ia : choisir et lancer une IA depuis TermiLin (LinuxIA, OpenCode, Ollama...).
// Fonctions pures, testées dans test/ia.test.js. Pour ajouter une IA, ajoute une entrée à AGENTS.

const DEFAULT_MODEL = 'llama3.2:1b';

// kind 'builtin' : intégrée à TermiLin (rien à lancer)
// kind 'shell'   : commande tapée dans ton shell ; requires = programme nécessaire
const AGENTS = [
  {
    id: 'linuxia',
    label: 'LinuxIA',
    kind: 'builtin',
    description: "assistant du terminal : répond à tes questions et exécute des commandes (ai ...)",
    aliases: ['ai'],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    kind: 'shell',
    requires: 'opencode',
    command: 'opencode',
    description: 'agent de code : lit et modifie ton code, lance des commandes (agent Build)',
    aliases: ['code', 'build'],
  },
  {
    id: 'plan',
    label: 'OpenCode · Plan',
    kind: 'shell',
    requires: 'opencode',
    command: 'opencode --agent plan',
    description: 'agent de code en mode analyse : propose un plan sans modifier ton code',
    aliases: ['opencode-plan'],
  },
  {
    id: 'sub',
    label: 'OpenCode · sous-agents',
    kind: 'shell',
    requires: 'opencode',
    command: 'opencode',
    description: 'OpenCode pour déléguer à des sous-agents : écris @general, @explore ou @scout devant ta demande',
    aliases: ['subagents', 'sous-agents', 'sousagents'],
  },
  {
    id: 'ollama',
    label: 'Ollama',
    kind: 'shell',
    requires: 'ollama',
    command: (model) => `ollama run ${model}`,
    description: 'chat direct avec le modèle local (quitter avec /bye)',
    aliases: ['chat'],
  },
];

const ACTIONS = {
  '': 'help',
  help: 'help',
  aide: 'help',
  '-h': 'help',
  '--help': 'help',
  choose: 'choose',
  choisir: 'choose',
  list: 'list',
  liste: 'list',
  status: 'status',
  statut: 'status',
  install: 'install',
  installer: 'install',
};

// "/ia choose" -> { action: 'choose', arg: '' } ; "/ia opencode" -> { action: 'use', arg: 'opencode' }
function parseIaCommand(line) {
  const tokens = String(line || '').trim().split(/\s+/);
  const word = (tokens[1] || '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ACTIONS, word)) return { action: ACTIONS[word], arg: '' };
  return { action: 'use', arg: word };
}

// Par identifiant, alias ou numéro (1 = première IA de la liste)
function findAgent(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  if (/^\d+$/.test(key)) {
    const index = parseInt(key, 10);
    return index >= 1 && index <= AGENTS.length ? AGENTS[index - 1] : null;
  }
  return AGENTS.find((agent) => agent.id === key || (agent.aliases || []).includes(key)) || null;
}

// Commande à taper dans le shell, ou null si l'IA est intégrée
function launchCommand(agent, { model } = {}) {
  if (!agent || agent.kind !== 'shell') return null;
  if (typeof agent.command === 'function') {
    const safeModel = /^[A-Za-z0-9._:/-]+$/.test(model || '') ? model : DEFAULT_MODEL;
    return agent.command(safeModel);
  }
  return agent.command;
}

// installed = { opencode: true/false, ollama: true/false }
function describeAgents(installed = {}) {
  return AGENTS.map((agent, i) => ({
    n: i + 1,
    id: agent.id,
    label: agent.label,
    description: agent.description,
    requires: agent.requires || null,
    ready: agent.requires ? Boolean(installed[agent.requires]) : true,
  }));
}

// Protège une valeur pour la coller dans une commande shell
function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

module.exports = { DEFAULT_MODEL, AGENTS, parseIaCommand, findAgent, launchCommand, describeAgents, shellQuote };
