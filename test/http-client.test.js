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

test('paces a download to the configured rate', async () => {
  const size = 600 * 1024;
  const server = await serve((req, res) => { res.writeHead(200, { 'Content-Length': size }); res.end(Buffer.alloc(size)); });
  // 300 KB/s after a 100 KB burst: 600 KB needs at least ~1.6 s
  const client = createClient({ userAgent: 't', timeoutMs: 10000, paceBps: 300 * 1024, paceBurst: 100 * 1024 });
  const t0 = Date.now();
  const r = await get(client, 'http://127.0.0.1:' + server.address().port + '/big');
  assert.equal(r.err, null);
  assert.equal(r.buf.length, size);
  assert.ok(Date.now() - t0 >= 1200, 'download finished too fast for the pace limit: ' + (Date.now() - t0) + ' ms');
  server.closeAllConnections();
  server.close();
});

test('retries a failed download once even without hedging', async () => {
  let calls = 0;
  const server = await serve((req, res) => {
    calls++;
    if (calls === 1) return res.socket.destroy();
    res.writeHead(200, { 'Content-Length': 2 });
    res.end('ok');
  });
  const client = createClient({ userAgent: 't', timeoutMs: 2000 });
  const buf = await new Promise((resolve, reject) => client.hedgedFetch('http://127.0.0.1:' + server.address().port + '/r', [],
    (err, b) => (err ? reject(err) : resolve(b))));
  assert.equal(buf.toString(), 'ok');
  assert.equal(calls, 2);
  server.closeAllConnections();
  server.close();
});

test('closes idle kept-alive connections', async () => {
  let sockets = 0;
  const server = await serve((req, res) => { res.writeHead(200, { 'Content-Length': 2 }); res.end('ok'); });
  server.on('connection', (s) => { sockets++; s.on('close', () => { sockets--; }); });
  const client = createClient({ userAgent: 't', timeoutMs: 2000 });
  await get(client, 'http://127.0.0.1:' + server.address().port + '/k');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sockets, 1, 'connection is kept alive after the request');
  assert.equal(client.closeIdle(60000), 0, 'recently used host keeps its connection');
  assert.equal(client.closeIdle(-1), 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sockets, 0);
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
