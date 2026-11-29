'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createClient } = require('../src/proxy/http-client');

function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function get(client, url) {
  return new Promise((resolve) => client.fetch(url, (err, buf) => resolve({ err, buf })));
}

test('returns the full body', async () => {
  const server = await serve((req, res) => { res.writeHead(200, { 'Content-Length': 5 }); res.end('hello'); });
  const client = createClient({ userAgent: 't', timeoutMs: 2000 });
  const r = await get(client, 'http://127.0.0.1:' + server.address().port + '/x');
  assert.equal(r.err, null);
  assert.equal(r.buf.toString(), 'hello');
  server.close();
});

test('rejects a body cut short by the server', async () => {
  const server = await serve((req, res) => {
    res.writeHead(200, { 'Content-Length': 100 });
    res.write('only part');
    setTimeout(() => res.socket.destroy(), 20);
  });
  const client = createClient({ userAgent: 't', timeoutMs: 2000 });
  const r = await get(client, 'http://127.0.0.1:' + server.address().port + '/x');
  assert.ok(r.err, 'truncated response must fail');
  server.close();
});

test('enforces an overall deadline', async () => {
  const server = await serve(() => { /* never answers */ });
  const client = createClient({ userAgent: 't', timeoutMs: 150 });
  const t0 = Date.now();
  const r = await get(client, 'http://127.0.0.1:' + server.address().port + '/x');
  assert.match(String(r.err), /timeout/);
  assert.ok(Date.now() - t0 < 2000);
  server.closeAllConnections();
  server.close();
});

test('follows redirects and reports HTTP errors', async () => {
  const server = await serve((req, res) => {
    if (req.url === '/a') { res.writeHead(302, { Location: '/b' }); return res.end(); }
    if (req.url === '/b') { res.writeHead(200, { 'Content-Length': 2 }); return res.end('ok'); }
    res.writeHead(404); res.end();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const client = createClient({ userAgent: 't', timeoutMs: 2000 });
  assert.equal((await get(client, base + '/a')).buf.toString(), 'ok');
  assert.match(String((await get(client, base + '/missing')).err), /HTTP 404/);
  server.closeAllConnections();
  server.close();
});

test('hedged fetch wins with the faster attempt', async () => {
  let calls = 0;
  const server = await serve((req, res) => {
    calls++;
    if (calls === 1) return; // first attempt stalls
    res.writeHead(200, { 'Content-Length': 4 });
    res.end('fast');
  });
  const client = createClient({ userAgent: 't', timeoutMs: 3000 });
  const buf = await new Promise((resolve, reject) => client.hedgedFetch('http://127.0.0.1:' + server.address().port + '/s', [100],
    (err, b) => (err ? reject(err) : resolve(b))));
  assert.equal(buf.toString(), 'fast');
  server.closeAllConnections();
  server.close();
});
