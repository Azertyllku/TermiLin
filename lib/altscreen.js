'use strict';

// Détecte les applications plein écran (vim, htop, OpenCode...) qui utilisent l'« écran alternatif » du
// terminal : séquences ESC [ ? 47 / 1047 / 1049 h (entrée) et l (sortie). Dans ces applications, TermiLin
// n'intercepte rien : tout ce que tu tapes va directement à l'application.

const SEQUENCE = /\x1b\[\?(?:47|1047|1049)([hl])/g;
const MAX_SEQUENCE_LENGTH = 8; // ESC [ ? 1 0 4 9 h

function createAltScreenTracker() {
  let tail = ''; // début de séquence possiblement coupé en fin de paquet

  const tracker = {
    active: false,

    // Analyse un paquet de sortie du terminal ; retourne true tant qu'une application plein écran est active
    feed(chunk) {
      const data = tail + chunk;
      SEQUENCE.lastIndex = 0;
      let match;
      while ((match = SEQUENCE.exec(data)) !== null) {
        tracker.active = match[1] === 'h';
      }
      const lastEscape = data.lastIndexOf('\x1b');
      tail = lastEscape !== -1 && data.length - lastEscape < MAX_SEQUENCE_LENGTH ? data.slice(lastEscape) : '';
      return tracker.active;
    },

    reset() {
      tracker.active = false;
      tail = '';
    },
  };

  return tracker;
}

module.exports = { createAltScreenTracker };
