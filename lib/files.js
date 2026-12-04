'use strict';

// Envoi et récupération de fichiers entre le navigateur et le Codespace.
// Handlers HTTP « purs » (req, res) : aucune dépendance, authentification injectée.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

// Garde uniquement le nom du fichier : pas de chemin, pas de point initial, pas de caractère spécial
function safeFileName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/'));
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^\p{L}\p{N}._ ()+\-]/gu, '_')
    .replace(/^\.+/, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'fichier';
}

// Crée le fichier sans écraser un fichier existant : a.txt, a (1).txt, a (2).txt...
async function openUnique(dir, name) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let i = 0; i < 1000; i += 1) {
    const target = path.join(dir, i === 0 ? name : `${base} (${i})${ext}`);
    try {
      const handle = await fs.promises.open(target, 'wx', 0o644);
      return { handle, target };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Trop de fichiers portant le même nom');
}

// Transform qui compte les octets et échoue au-delà de la limite
function byteLimiter(max, counter) {
  return new Transform({
    transform(chunk, _encoding, callback) {
      counter.bytes += chunk.length;
      if (counter.bytes > max) {
        const err = new Error('Limite de taille dépassée');
        err.code = 'ERR_UPLOAD_LIMIT';
        callback(err);
      } else {
        callback(null, chunk);
      }
    },
  });
}

function send(res, status, body) {
  try {
    if (res.headersSent) return;
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  } catch (_) {
    /* connexion déjà fermée */
  }
}

const mb = (bytes) => Math.floor(bytes / (1024 * 1024));

function createFileHandlers({
  uploadDir,
  maxUploadBytes,
  maxDownloadBytes,
  searchRoots,
  homeDir = os.homedir(),
  authenticate,
  denyDelayMs = 400,
}) {
  function deny(res) {
    // Petit délai pour ralentir d'éventuelles tentatives en rafale
    setTimeout(() => send(res, 401, { error: 'unauthorized' }), denyDelayMs);
  }

  function candidates(requested) {
    if (requested === '~' || requested.startsWith('~/')) return [path.join(homeDir, requested.slice(1))];
    if (path.isAbsolute(requested)) return [requested];
    return searchRoots.map((root) => path.resolve(root, requested));
  }

  async function resolveExisting(requested) {
    for (const candidate of candidates(requested)) {
      try {
        await fs.promises.access(candidate, fs.constants.R_OK);
        return candidate;
      } catch (_) {
        /* on essaie le dossier suivant */
      }
    }
    return null;
  }

  async function upload(req, res) {
    if (!authenticate(req)) {
      req.resume();
      return deny(res);
    }

    const url = new URL(req.url, 'http://localhost');
    const name = safeFileName(url.searchParams.get('name'));

    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxUploadBytes) {
      req.resume();
      return send(res, 413, { error: `Fichier trop gros (maximum ${mb(maxUploadBytes)} Mo).` });
    }

    let opened;
    try {
      await fs.promises.mkdir(uploadDir, { recursive: true });
      opened = await openUnique(uploadDir, name);
    } catch (_) {
      req.resume();
      return send(res, 500, { error: "Impossible de créer le fichier dans le dossier d'envoi." });
    }

    const counter = { bytes: 0 };
    try {
      await pipeline(req, byteLimiter(maxUploadBytes, counter), opened.handle.createWriteStream());
    } catch (err) {
      await fs.promises.unlink(opened.target).catch(() => {});
      if (err && err.code === 'ERR_UPLOAD_LIMIT') {
        return send(res, 413, { error: `Fichier trop gros (maximum ${mb(maxUploadBytes)} Mo).` });
      }
      return send(res, 500, { error: "Échec de l'envoi du fichier." });
    }

    return send(res, 200, { ok: true, name: path.basename(opened.target), path: opened.target, size: counter.bytes });
  }

  async function download(req, res) {
    if (!authenticate(req)) return deny(res);

    const url = new URL(req.url, 'http://localhost');
    const requested = (url.searchParams.get('path') || '').trim();
    if (!requested || requested.includes('\0')) {
      return send(res, 400, { error: 'Indique le chemin du fichier à récupérer.' });
    }

    const resolved = await resolveExisting(requested);
    if (!resolved) return send(res, 404, { error: 'Fichier introuvable.' });

    let stat;
    try {
      stat = await fs.promises.stat(resolved);
    } catch (_) {
      return send(res, 404, { error: 'Fichier introuvable.' });
    }
    if (stat.isDirectory()) {
      return send(res, 400, {
        error: "C'est un dossier : crée une archive avec  zip -r dossier.zip dossier  puis récupère le .zip.",
      });
    }
    if (!stat.isFile()) return send(res, 400, { error: "Ce n'est pas un fichier ordinaire." });
    if (stat.size > maxDownloadBytes) {
      return send(res, 413, { error: `Fichier trop gros (maximum ${mb(maxDownloadBytes)} Mo).` });
    }

    const fileName = path.basename(resolved);
    const asciiName = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    await pipeline(fs.createReadStream(resolved), res).catch(() => {});
    return undefined;
  }

  return { upload, download };
}

module.exports = { createFileHandlers, safeFileName };
