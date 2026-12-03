'use strict';

// Génère un token aléatoire et l'écrit proprement dans .env (une seule ligne,
// sans espace ni retour chariot parasite). Usage : npm run token

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const envPath = path.join(__dirname, '..', '.env');
const token = crypto.randomBytes(24).toString('hex'); // 48 caractères hexadécimaux

let lines;
if (fs.existsSync(envPath)) {
  lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
} else {
  lines = ['PORT=3000', 'OLLAMA_URL=http://127.0.0.1:11434', 'OLLAMA_MODEL=llama3.2:1b'];
}

let replaced = false;
lines = lines.map((line) => {
  if (/^\s*TERMINAL_TOKEN\s*=/.test(line)) {
    replaced = true;
    return `TERMINAL_TOKEN=${token}`;
  }
  return line;
});
if (!replaced) lines.unshift(`TERMINAL_TOKEN=${token}`);

while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();

fs.writeFileSync(envPath, lines.join('\n') + '\n', { mode: 0o600 });

console.log('');
console.log('Nouveau token écrit dans .env :');
console.log('');
console.log('  ' + token);
console.log('');
console.log('IMPORTANT : redémarre le serveur pour qu\'il le prenne en compte :');
console.log('  1) Ctrl+C dans le terminal où tourne npm start');
console.log('     (ou, s\'il tourne encore en arrière-plan :  pkill -f "node server.js")');
console.log('  2) npm start');
console.log('');
