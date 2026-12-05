'use strict';

// Suit la ligne que l'utilisateur tape dans le terminal, afin de repérer les lignes "ai ...".
// Gère la frappe directe ET le collage (« bracketed paste » activé par bash : xterm.js entoure
// le texte collé de \x1b[200~ ... \x1b[201~).

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';
const AI_LINE = /^ai\s+\S/;
const IA_LINE = /^\/ia(?:\s|$)/; // commande /ia (choisir une IA)

// Longueur de la séquence d'échappement qui commence à data[i] (data[i] === ESC)
function escapeLength(data, i) {
  const next = data[i + 1];
  if (next === '[') {
    // CSI : ESC [ paramètres... octet final (0x40 à 0x7e)
    let j = i + 2;
    while (j < data.length) {
      const code = data.charCodeAt(j);
      if (code >= 0x40 && code <= 0x7e) return j + 1 - i;
      j += 1;
    }
    return data.length - i;
  }
  if (next === 'O') return Math.min(3, data.length - i); // SS3 (ex. flèches en mode application)
  return Math.min(2, data.length - i); // Alt+touche
}

class LineTracker {
  constructor() {
    this.buffer = ''; // ce qui est tapé sur la ligne courante
    this.dirty = false; // true si la ligne a été modifiée d'une façon qu'on ne suit pas
    this.inPaste = false; // true entre les marqueurs de collage
  }

  // Remet le suivi à zéro (ex. en entrant ou en quittant une application plein écran)
  reset() {
    this.buffer = '';
    this.dirty = false;
    this.inPaste = false;
  }

  /**
   * Analyse un paquet de frappes.
   * Retourne { forward, aiLine, iaLine } :
   *  - forward : texte à envoyer tel quel à bash
   *  - aiLine  : si non nul, une ligne "ai ..." vient d'être validée par Entrée.
   *  - iaLine  : si non nul, une ligne "/ia ..." vient d'être validée par Entrée.
   *              Dans les deux cas l'Entrée n'est pas dans forward, et le reste du paquet est ignoré.
   */
  feed(data) {
    let forward = '';
    let i = 0;

    while (i < data.length) {
      if (data.startsWith(PASTE_START, i)) {
        this.inPaste = true;
        forward += PASTE_START;
        i += PASTE_START.length;
        continue;
      }
      if (data.startsWith(PASTE_END, i)) {
        this.inPaste = false;
        forward += PASTE_END;
        i += PASTE_END.length;
        continue;
      }

      if (data[i] === '\x1b') {
        // Flèches, Home, Fin... : on transmet, mais le suivi de ligne devient incertain
        const len = escapeLength(data, i);
        forward += data.slice(i, i + len);
        this.dirty = true;
        i += len;
        continue;
      }

      const ch = String.fromCodePoint(data.codePointAt(i));
      i += ch.length;

      if (ch === '\r' && !this.inPaste) {
        const line = this.buffer;
        const wasDirty = this.dirty;
        this.buffer = '';
        this.dirty = false;
        if (!wasDirty && IA_LINE.test(line)) return { forward, aiLine: null, iaLine: line };
        if (!wasDirty && AI_LINE.test(line)) return { forward, aiLine: line, iaLine: null };
        forward += '\r';
        continue;
      }

      const code = ch.codePointAt(0);
      if (ch === '\x7f' || ch === '\b') {
        this.buffer = Array.from(this.buffer).slice(0, -1).join('');
      } else if (ch === '\x03' || ch === '\x15') {
        // Ctrl+C / Ctrl+U : la ligne est annulée
        this.buffer = '';
        this.dirty = false;
      } else if (code < 0x20 || code === 0x7f) {
        // Tab, Ctrl+A, Ctrl+W, saut de ligne collé... : suivi incertain
        this.dirty = true;
      } else {
        this.buffer += ch;
      }
      forward += ch;
    }

    return { forward, aiLine: null, iaLine: null };
  }
}

module.exports = { LineTracker, PASTE_START, PASTE_END };
