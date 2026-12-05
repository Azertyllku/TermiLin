'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { LineTracker } = require('../lib/line-tracker');

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';

// Envoie des paquets de frappes et renvoie le résultat du dernier paquet
function feedAll(tracker, ...chunks) {
  const results = chunks.map((c) => tracker.feed(c));
  return results[results.length - 1];
}

test('une ligne "ai ..." tapée au clavier est interceptée à Entrée', () => {
  const t = new LineTracker();
  for (const c of 'ai bonjour') t.feed(c);
  const r = t.feed('\r');
  assert.equal(r.aiLine, 'ai bonjour');
  assert.equal(r.forward, '', "l'Entrée ne doit pas être envoyée à bash");
});

test('une ligne "ai ..." collée (bracketed paste) est interceptée', () => {
  const t = new LineTracker();
  const pasted = t.feed(`${PASTE_START}ai bonjour${PASTE_END}`);
  assert.equal(pasted.aiLine, null);
  assert.equal(pasted.forward, `${PASTE_START}ai bonjour${PASTE_END}`, 'bash doit recevoir le collage tel quel');
  const r = t.feed('\r');
  assert.equal(r.aiLine, 'ai bonjour');
});

test('un collage coupé en plusieurs paquets est intercepté', () => {
  const t = new LineTracker();
  t.feed(PASTE_START);
  t.feed('ai comment ');
  t.feed('afficher mon ip ?');
  t.feed(PASTE_END);
  assert.equal(t.feed('\r').aiLine, 'ai comment afficher mon ip ?');
});

test('un collage multi-lignes ne déclenche pas Entrée et ne va pas à l\'IA', () => {
  const t = new LineTracker();
  const r = t.feed(`${PASTE_START}ai bonjour\rls${PASTE_END}\r`);
  assert.equal(r.aiLine, null);
  assert.ok(r.forward.endsWith('\r'), 'l\'Entrée finale part vers bash');
});

test('Entrée dans le même paquet que le texte', () => {
  const t = new LineTracker();
  const r = t.feed('ai salut\r');
  assert.equal(r.aiLine, 'ai salut');
});

test('une commande normale est transmise à bash avec son Entrée', () => {
  const t = new LineTracker();
  for (const c of 'ls -la') t.feed(c);
  const r = t.feed('\r');
  assert.equal(r.aiLine, null);
  assert.equal(r.forward, '\r');
});

test('"ai" seul ou "aide" ne sont pas interceptés', () => {
  for (const line of ['ai', 'ai ', 'aide moi', 'aix ls']) {
    const t = new LineTracker();
    const r = t.feed(`${line}\r`);
    assert.equal(r.aiLine, null, line);
  }
});

test('le retour arrière corrige la ligne', () => {
  const t = new LineTracker();
  const r = t.feed('ai bonjouX\x7f\r');
  assert.equal(r.aiLine, 'ai bonjou');
});

test('les accents sont conservés', () => {
  const t = new LineTracker();
  assert.equal(t.feed('ai où ça ?\r').aiLine, 'ai où ça ?');
});

test('historique (flèche haut) : la ligne n\'est pas interceptée, tout est transmis', () => {
  const t = new LineTracker();
  const up = t.feed('\x1b[A');
  assert.equal(up.forward, '\x1b[A');
  const r = t.feed('\r');
  assert.equal(r.aiLine, null);
  assert.equal(r.forward, '\r');
});

test('séquence CSI longue transmise en un bloc', () => {
  const t = new LineTracker();
  const r = t.feed('\x1b[1;5C');
  assert.equal(r.forward, '\x1b[1;5C');
});

test('Tab rend le suivi incertain : pas d\'interception', () => {
  const t = new LineTracker();
  t.feed('ai bon');
  t.feed('\t');
  assert.equal(t.feed('\r').aiLine, null);
});

test('Ctrl+C remet le suivi à zéro, la ligne suivante est interceptée', () => {
  const t = new LineTracker();
  t.feed('\x1b[A');
  t.feed('\x03');
  assert.equal(t.feed('ai test\r').aiLine, 'ai test');
});

test('après une ligne non interceptée, la suivante est de nouveau suivie', () => {
  const t = new LineTracker();
  t.feed('\x1b[A');
  t.feed('\r');
  assert.equal(t.feed('ai re\r').aiLine, 'ai re');
});

// ---------------------------------------------------------------- /ia et reset
test('une ligne "/ia choose" est interceptée comme commande /ia', () => {
  const t = new LineTracker();
  for (const c of '/ia choose') t.feed(c);
  const r = t.feed('\r');
  assert.equal(r.iaLine, '/ia choose');
  assert.equal(r.aiLine, null);
  assert.equal(r.forward, '', "l'Entrée ne doit pas être envoyée à bash");
});

test('"/ia" seul, collé ou tapé en un paquet', () => {
  assert.equal(new LineTracker().feed('/ia\r').iaLine, '/ia');
  const t = new LineTracker();
  t.feed(`${PASTE_START}/ia plan${PASTE_END}`);
  assert.equal(t.feed('\r').iaLine, '/ia plan');
});

test('"/iab" ou un chemin ne sont pas des commandes /ia', () => {
  for (const line of ['/iab', '/ia-x test', '/usr/bin/ia', 'ia choose']) {
    const r = new LineTracker().feed(`${line}\r`);
    assert.equal(r.iaLine, null, line);
    assert.equal(r.aiLine, null, line);
  }
});

test('une ligne normale ou "ai ..." a iaLine nul', () => {
  assert.equal(new LineTracker().feed('ls\r').iaLine, null);
  const r = new LineTracker().feed('ai salut\r');
  assert.equal(r.iaLine, null);
  assert.equal(r.aiLine, 'ai salut');
});

test('reset vide la ligne suivie (ex. après une application plein écran)', () => {
  const t = new LineTracker();
  t.feed('ai en cours');
  t.feed('\x1b[A');
  t.reset();
  assert.equal(t.feed('ai neuf\r').aiLine, 'ai neuf');
});
