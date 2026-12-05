'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AGENTS, parseIaCommand, findAgent, launchCommand, describeAgents, shellQuote } = require('../lib/ia');

// ---------------------------------------------------------------- parseIaCommand
test('/ia seul ou help : aide', () => {
  assert.deepEqual(parseIaCommand('/ia'), { action: 'help', arg: '' });
  assert.deepEqual(parseIaCommand('/ia help'), { action: 'help', arg: '' });
  assert.deepEqual(parseIaCommand('  /ia   aide  '), { action: 'help', arg: '' });
});

test('/ia choose, list, status, install (et leurs variantes françaises)', () => {
  assert.equal(parseIaCommand('/ia choose').action, 'choose');
  assert.equal(parseIaCommand('/ia choisir').action, 'choose');
  assert.equal(parseIaCommand('/ia list').action, 'list');
  assert.equal(parseIaCommand('/ia liste').action, 'list');
  assert.equal(parseIaCommand('/ia status').action, 'status');
  assert.equal(parseIaCommand('/ia statut').action, 'status');
  assert.equal(parseIaCommand('/ia install').action, 'install');
  assert.equal(parseIaCommand('/ia installer').action, 'install');
});

test('/ia <nom> : lancer un agent', () => {
  assert.deepEqual(parseIaCommand('/ia opencode'), { action: 'use', arg: 'opencode' });
  assert.deepEqual(parseIaCommand('/ia PLAN'), { action: 'use', arg: 'plan' });
  assert.deepEqual(parseIaCommand('/ia sous-agents extra mots'), { action: 'use', arg: 'sous-agents' });
});

// ---------------------------------------------------------------- findAgent
test('findAgent par identifiant, alias ou numéro', () => {
  assert.equal(findAgent('opencode').id, 'opencode');
  assert.equal(findAgent('code').id, 'opencode');
  assert.equal(findAgent('PLAN').id, 'plan');
  assert.equal(findAgent('sous-agents').id, 'sub');
  assert.equal(findAgent('chat').id, 'ollama');
  assert.equal(findAgent('1').id, AGENTS[0].id);
  assert.equal(findAgent(String(AGENTS.length)).id, AGENTS[AGENTS.length - 1].id);
});

test('findAgent : inconnu ou numéro hors limites', () => {
  assert.equal(findAgent('nimportequoi'), null);
  assert.equal(findAgent('0'), null);
  assert.equal(findAgent(String(AGENTS.length + 1)), null);
  assert.equal(findAgent(''), null);
});

// ---------------------------------------------------------------- launchCommand
test('launchCommand : commandes lancées dans le shell', () => {
  assert.equal(launchCommand(findAgent('opencode'), {}), 'opencode');
  assert.equal(launchCommand(findAgent('plan'), {}), 'opencode --agent plan');
  assert.equal(launchCommand(findAgent('sub'), {}), 'opencode');
  assert.equal(launchCommand(findAgent('ollama'), { model: 'llama3.2:1b' }), 'ollama run llama3.2:1b');
});

test('launchCommand : un nom de modèle suspect est remplacé par le modèle par défaut', () => {
  assert.equal(launchCommand(findAgent('ollama'), { model: 'x; rm -rf /' }), 'ollama run llama3.2:1b');
  assert.equal(launchCommand(findAgent('ollama'), { model: '$(whoami)' }), 'ollama run llama3.2:1b');
  assert.equal(launchCommand(findAgent('ollama'), {}), 'ollama run llama3.2:1b');
});

test('launchCommand : LinuxIA est intégrée, rien à lancer', () => {
  assert.equal(launchCommand(findAgent('linuxia'), {}), null);
});

// ---------------------------------------------------------------- describeAgents
test('describeAgents : prêt ou non selon les programmes installés', () => {
  const rows = describeAgents({ opencode: false, ollama: true });
  assert.equal(rows.length, AGENTS.length);
  assert.equal(rows[0].n, 1);
  assert.equal(rows.find((r) => r.id === 'linuxia').ready, true);
  assert.equal(rows.find((r) => r.id === 'opencode').ready, false);
  assert.equal(rows.find((r) => r.id === 'plan').ready, false);
  assert.equal(rows.find((r) => r.id === 'ollama').ready, true);
  for (const row of rows) assert.ok(row.label && row.description);
});

// ---------------------------------------------------------------- shellQuote
test('shellQuote protège les espaces et les apostrophes', () => {
  assert.equal(shellQuote('/workspaces/TermiLin/scripts/a.sh'), "'/workspaces/TermiLin/scripts/a.sh'");
  assert.equal(shellQuote("/tmp/mon dossier/l'a.sh"), "'/tmp/mon dossier/l'\\''a.sh'");
});
