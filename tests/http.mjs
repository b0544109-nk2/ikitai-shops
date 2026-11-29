// Serve only merged/ on an ephemeral loopback port, then close automatically.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/data/shops.json': ['data/shops.json', 'application/json'],
};
const server = createServer(async (req, res) => {
  const file = files[req.url];
  if (!file) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(new URL('../' + file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' }).end(body);
  } catch { res.writeHead(500).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of Object.keys(files)) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(text.length);
    if (path === '/data/shops.json') assert.equal(JSON.parse(text).length, 3);
    console.log(`PASS: HTTP 200 ${path}`);
  }
} finally { await new Promise(resolve => server.close(resolve)); }
