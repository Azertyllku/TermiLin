'use strict';

// Filet de sécurité : la fonction bash "ai" (shell/termilin.bashrc) émet une séquence OSC
// privée contenant la question en base64 :  ESC ] 777 ; termilin-ai ; <base64> BEL
// Ce filtre l'extrait de la sortie du PTY (sans la montrer à l'utilisateur) et appelle
// onRequest(question). Il gère les séquences coupées entre deux paquets.

const OSC_START = '\x1b]777;termilin-ai;';
const OSC_END = '\x07';
const MAX_PENDING = 65536;

// Plus grande longueur k (< OSC_START.length) telle que data se termine par les k premiers
// caractères du marqueur : début de marqueur possiblement coupé en fin de paquet.
function partialPrefixLength(data) {
  const max = Math.min(OSC_START.length - 1, data.length);
  for (let k = max; k > 0; k -= 1) {
    if (data.endsWith(OSC_START.slice(0, k))) return k;
  }
  return 0;
}

function createOscFilter(onRequest) {
  let pending = '';

  return function filter(chunk) {
    let data = pending + chunk;
    pending = '';
    let out = '';

    while (true) {
      const start = data.indexOf(OSC_START);

      if (start === -1) {
        const keep = partialPrefixLength(data);
        out += data.slice(0, data.length - keep);
        pending = data.slice(data.length - keep);
        break;
      }

      out += data.slice(0, start);
      const end = data.indexOf(OSC_END, start + OSC_START.length);

      if (end === -1) {
        const rest = data.slice(start);
        if (rest.length > MAX_PENDING) out += rest; // séquence jamais terminée : on relâche
        else pending = rest;
        break;
      }

      const payload = data.slice(start + OSC_START.length, end);
      data = data.slice(end + 1);

      const question = Buffer.from(payload, 'base64').toString('utf8').trim();
      if (question) onRequest(question);
    }

    return out;
  };
}

module.exports = { createOscFilter, OSC_START, OSC_END };
