'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAltScreenTracker } = require('../lib/altscreen');

const ENTER = '\x1b[?1049h';
const LEAVE = '\x1b[?1049l';

test('entrée et sortie de l\'écran alternatif (vim, htop, OpenCode...)', () => {
  const t = createAltScreenTracker();
  assert.equal(t.active, false);
  assert.equal(t.feed('user@host:~$ opencode\r\n'), false);
  assert.equal(t.feed(ENTER + 'interface...'), true);
  assert.equal(t.active, true);
  assert.equal(t.feed('encore du texte'), true);
  assert.equal(t.feed(LEAVE + 'user@host:~$ '), false);
});

test('séquence coupée entre deux paquets', () => {
  const t = createAltScreenTracker();
  t.feed('abc\x1b[?10');
  assert.equal(t.feed('49h reste'), true);
  t.feed('\x1b[');
  assert.equal(t.feed('?1049l'), false);
});

test('autres variantes : ?47 et ?1047', () => {
  for (const code of ['47', '1047']) {
    const t = createAltScreenTracker();
    assert.equal(t.feed(`\x1b[?${code}h`), true, code);
    assert.equal(t.feed(`\x1b[?${code}l`), false, code);
  }
});

test('le dernier changement du paquet l\'emporte', () => {
  const t = createAltScreenTracker();
  assert.equal(t.feed(ENTER + 'x' + LEAVE), false);
  assert.equal(t.feed(LEAVE + 'x' + ENTER), true);
});

test('les autres séquences ne changent rien (curseur, couleurs)', () => {
  const t = createAltScreenTracker();
  assert.equal(t.feed('\x1b[?25l\x1b[31mrouge\x1b[0m\x1b[?25h'), false);
  t.feed(ENTER);
  assert.equal(t.feed('\x1b[?25l\x1b[2J\x1b[H'), true);
});

test('reset remet l\'état à zéro', () => {
  const t = createAltScreenTracker();
  t.feed(ENTER);
  t.reset();
  assert.equal(t.active, false);
});
