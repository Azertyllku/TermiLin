'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createFileHandlers, safeFileName } = require('../lib/files');

const TOKEN = 'secret-token-123';
const AUTH = { Authorization: `Bearer ${TOKEN}` };

async function setup(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'termilin-files-'));
  const uploadDir = path.join(root, 'uploads');
  const home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });

  const handlers = createFileHandlers({
    uploadDir,
    maxUploadBytes: options.maxUploadBytes || 1024,
    maxDownloadBytes: options.maxDownloadBytes || 1024,
    searchRoots: [home],
    homeDir: home,
    authenticate: (req) => req.headers.authorization === `Bearer ${TOKEN}`,
    denyDelayMs: 0,
  });

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/upload') && req.method === 'POST') return handlers.upload(req, res);
    if (req.url.startsWith('/api/download') && req.method === 'GET') return handlers.download(req, res);
    res.statusCode = 404;
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = () => new Promise((resolve) => server.close(resolve));
  return { root, uploadDir, home, base, close };
}

// Contenu du dossier d'envoi (vide s'il n'a pas été créé)
const listUploads = (ctx) => (fs.existsSync(ctx.uploadDir) ? fs.readdirSync(ctx.uploadDir) : []);

const upload = (ctx, name, body, headers = AUTH) =>
  fetch(`${ctx.base}/api/upload?name=${encodeURIComponent(name)}`, { method: 'POST', headers, body });

test('safeFileName neutralise chemins, points initiaux et caractères spéciaux', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('C:\\Users\\moi\\photo.png'), 'photo.png');
  assert.equal(safeFileName('..'), '_');
  assert.equal(safeFileName('.env'), '_env');
  assert.equal(safeFileName('a<b>c|d.txt'), 'a_b_c_d.txt');
  assert.equal(safeFileName('rapport été.pdf'), 'rapport été.pdf');
  assert.equal(safeFileName(''), 'fichier');
  assert.equal(safeFileName('x'.repeat(300)).length, 120);
});

test('envoi sans token : 401 et rien écrit', async () => {
  const ctx = await setup();
  const res = await upload(ctx, 'a.txt', 'hello', {});
  assert.equal(res.status, 401);
  assert.equal(listUploads(ctx).length, 0);
  await ctx.close();
});

test('envoi correct : fichier créé avec le bon contenu', async () => {
  const ctx = await setup();
  const res = await upload(ctx, 'notes.txt', 'bonjour');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.size, 7);
  assert.equal(path.dirname(data.path), ctx.uploadDir);
  assert.equal(fs.readFileSync(data.path, 'utf8'), 'bonjour');
  await ctx.close();
});

test('même nom envoyé deux fois : pas écrasé, suffixe (1)', async () => {
  const ctx = await setup();
  const a = await (await upload(ctx, 'a.txt', 'un')).json();
  const b = await (await upload(ctx, 'a.txt', 'deux')).json();
  assert.equal(path.basename(a.path), 'a.txt');
  assert.equal(path.basename(b.path), 'a (1).txt');
  assert.equal(fs.readFileSync(a.path, 'utf8'), 'un');
  assert.equal(fs.readFileSync(b.path, 'utf8'), 'deux');
  await ctx.close();
});

test("tentative de sortie du dossier d'envoi : le fichier reste dedans", async () => {
  const ctx = await setup();
  const data = await (await upload(ctx, '../../evil.sh', 'x')).json();
  assert.equal(path.dirname(data.path), ctx.uploadDir);
  assert.equal(path.basename(data.path), 'evil.sh');
  assert.equal(fs.existsSync(path.join(ctx.root, 'evil.sh')), false);
  await ctx.close();
});

test('fichier trop gros annoncé : 413 et rien écrit', async () => {
  const ctx = await setup({ maxUploadBytes: 100 });
  const res = await upload(ctx, 'gros.bin', Buffer.alloc(500, 1));
  assert.equal(res.status, 413);
  assert.equal(listUploads(ctx).length, 0);
  await ctx.close();
});

test('fichier trop gros sans taille annoncée (flux) : 413 et fichier supprimé', async () => {
  const ctx = await setup({ maxUploadBytes: 100 });
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(60));
      controller.enqueue(new Uint8Array(60));
      controller.close();
    },
  });
  const res = await fetch(`${ctx.base}/api/upload?name=flux.bin`, { method: 'POST', headers: AUTH, body: stream, duplex: 'half' });
  assert.equal(res.status, 413);
  assert.equal(listUploads(ctx).length, 0);
  await ctx.close();
});

test('récupération sans token : 401', async () => {
  const ctx = await setup();
  fs.writeFileSync(path.join(ctx.home, 'a.txt'), 'x');
  const res = await fetch(`${ctx.base}/api/download?path=${encodeURIComponent(path.join(ctx.home, 'a.txt'))}`);
  assert.equal(res.status, 401);
  await ctx.close();
});

test('récupération par chemin absolu', async () => {
  const ctx = await setup();
  const file = path.join(ctx.home, 'données.txt');
  fs.writeFileSync(file, 'contenu à récupérer');
  const res = await fetch(`${ctx.base}/api/download?path=${encodeURIComponent(file)}`, { headers: AUTH });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'contenu à récupérer');
  assert.match(res.headers.get('content-disposition'), /attachment/);
  assert.match(res.headers.get('content-disposition'), /UTF-8''donn%C3%A9es\.txt/);
  await ctx.close();
});

test('récupération par chemin relatif ou ~', async () => {
  const ctx = await setup();
  fs.writeFileSync(path.join(ctx.home, 'rel.txt'), 'relatif');
  const r1 = await fetch(`${ctx.base}/api/download?path=rel.txt`, { headers: AUTH });
  assert.equal(await r1.text(), 'relatif');
  const r2 = await fetch(`${ctx.base}/api/download?path=${encodeURIComponent('~/rel.txt')}`, { headers: AUTH });
  assert.equal(await r2.text(), 'relatif');
  await ctx.close();
});

test('récupération : introuvable 404, dossier 400, trop gros 413, chemin vide 400', async () => {
  const ctx = await setup({ maxDownloadBytes: 10 });
  fs.mkdirSync(path.join(ctx.home, 'dossier'));
  fs.writeFileSync(path.join(ctx.home, 'gros.txt'), 'x'.repeat(50));
  const get = (p) => fetch(`${ctx.base}/api/download?path=${encodeURIComponent(p)}`, { headers: AUTH });
  assert.equal((await get('nexiste-pas.txt')).status, 404);
  const dir = await get('dossier');
  assert.equal(dir.status, 400);
  assert.match((await dir.json()).error, /zip/);
  assert.equal((await get('gros.txt')).status, 413);
  assert.equal((await get('')).status, 400);
  await ctx.close();
});
