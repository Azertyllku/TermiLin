'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createOscFilter, OSC_START, OSC_END } = require('../lib/osc-filter');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const seq = (question) => `${OSC_START}${b64(question)}${OSC_END}`;

function setup() {
  const requests = [];
  const filter = createOscFilter((q) => requests.push(q));
  return { filter, requests };
}

test('le texte normal passe sans changement', () => {
  const { filter, requests } = setup();
  assert.equal(filter('user@host:~$ ls\r\n'), 'user@host:~$ ls\r\n');
  assert.deepEqual(requests, []);
});

test('la séquence est retirée de la sortie et la question décodée', () => {
  const { filter, requests } = setup();
  const out = filter(`avant${seq("comment lister les fichiers d'un dossier ?")}après`);
  assert.equal(out, 'avantaprès');
  assert.deepEqual(requests, ["comment lister les fichiers d'un dossier ?"]);
});

test('séquence coupée entre plusieurs paquets', () => {
  const { filter, requests } = setup();
  const full = `x${seq('où est mon ip')}y`;
  let out = '';
  for (let i = 0; i < full.length; i += 3) out += filter(full.slice(i, i + 3));
  assert.equal(out, 'xy');
  assert.deepEqual(requests, ['où est mon ip']);
});

test("début de marqueur en fin de paquet : retenu puis relâché si ce n'était pas un marqueur", () => {
  const { filter } = setup();
  let out = filter('couleur \x1b');
  out += filter('[0m fin');
  assert.equal(out, 'couleur \x1b[0m fin');
});

test('plusieurs requêtes dans un même paquet', () => {
  const { filter, requests } = setup();
  const out = filter(`${seq('a')}-${seq('b')}`);
  assert.equal(out, '-');
  assert.deepEqual(requests, ['a', 'b']);
});

test('une séquence jamais terminée est relâchée au lieu de bloquer la sortie', () => {
  const { filter, requests } = setup();
  const out = filter(OSC_START + 'A'.repeat(70000));
  assert.ok(out.length > 0, 'la sortie doit être relâchée');
  assert.deepEqual(requests, []);
});

test('une question vide est ignorée', () => {
  const { filter, requests } = setup();
  assert.equal(filter(seq('   ')), '');
  assert.deepEqual(requests, []);
});
