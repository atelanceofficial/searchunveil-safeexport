import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { documentHandler } from '../scripts/serve.mjs';

const policy = "default-src 'none'; worker-src 'self' blob:";
const html = Buffer.from('<meta http-equiv="Content-Security-Policy" content="' + policy + '">Studio');
const portable = Buffer.from(html.toString().replace("'self' ", '') + ' offline');
const reader = Buffer.from('/* reader */');
const serve = documentHandler(html, portable, new Map([['pdf-a.js', reader]]));
function request(url, headers = {}, method = 'GET') {
  const result = {
    headers: {},
    writeHead(code, more) {
      this.code = code;
      Object.assign(this.headers, more);
      return this;
    },
    setHeader(key, value) {
      this.headers[key] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  serve({ url, headers, method }, result);
  return result;
}

test('serves only known output files, with GET and HEAD', () => {
  for (const url of [
    '/package.json',
    '/index.html/../test',
    '/studio/app.js',
    '/xml.js',
    '/readers.json',
    '/.git/config',
    '//',
    '/../.env',
  ])
    assert.equal(request(url).code, 404);
  const blocked = request('/', {}, 'POST');
  assert.equal(blocked.code, 405);
  assert.equal(blocked.headers.Allow, 'GET, HEAD');
  assert.equal(blocked.body, undefined);
  const home = request('/index.html?x=0');
  assert.equal(home.code, 200);
  assert.deepEqual(home.body, html);
  assert.equal(home.headers['Content-Security-Policy'], policy);
  assert.equal(home.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(home.headers['Referrer-Policy'], 'no-referrer');
  assert.match(home.headers['Cache-Control'], /^private, max-age=\d+/);
  const head = request('/', {}, 'HEAD');
  assert.equal(head.code, 200);
  assert.deepEqual(head.headers, home.headers);
  assert.equal(head.body, undefined);
  assert.throws(() => documentHandler(Buffer.from('untrusted')), /policy/);
});

test('negotiates a compressed representation, preserves the body and honors exclusions', () => {
  for (const [accept, expected] of [
    ['br, gzip', 'br'],
    ['GZIP', 'gzip'],
    ['br;q=0.1, gzip;q=0.9', 'gzip'],
    ['*', 'br'],
    ['br;q=0,*;q=1', 'gzip'],
    ['identity;q=1, gzip;q=0.5', undefined],
    ['deflate, gzip;q=0', undefined],
    ['', undefined],
  ]) {
    const r = request('/', { 'accept-encoding': accept });
    assert.equal(r.code, 200);
    assert.equal(r.headers['Content-Encoding'], expected);
    assert.equal(r.headers.Vary, 'Accept-Encoding');
    assert.equal(r.headers['Content-Length'], r.body.length);
    assert.deepEqual(
      expected === 'br' ? brotliDecompressSync(r.body) : expected === 'gzip' ? gunzipSync(r.body) : r.body,
      html,
    );
    assert.deepEqual(request('/', { 'accept-encoding': accept }).headers, r.headers);
  }
  for (const accept of ['identity;q=0', '*;q=0', 'br;q=0,gzip;q=0,identity;q=0'])
    assert.equal(request('/', { 'accept-encoding': accept }).code, 406);
});

test('cache validators work for compressed and uncompressed variants, never between files', () => {
  const tag = request('/').headers.ETag;
  for (const value of [tag, '*', '"old", ' + tag.slice(2)]) {
    const r = request('/', { 'if-none-match': value, 'accept-encoding': 'gzip' });
    assert.equal(r.code, 304);
    assert.equal(r.headers.ETag, tag);
    assert.equal(r.body, undefined);
  }
  const offline = request('/SafeExport.html', { 'if-none-match': tag });
  assert.equal(offline.code, 200);
  assert.deepEqual(offline.body, portable);
  assert.doesNotMatch(offline.headers['Content-Security-Policy'], /'self'/);
  assert.match(offline.headers['Content-Disposition'], /^attachment; filename="SafeExport.html"$/);
  const worker = request('/pdf-a.js', { 'if-none-match': tag });
  assert.equal(worker.code, 200);
  assert.match(worker.headers['Content-Type'], /javascript/);
  assert.equal(worker.headers['Content-Security-Policy'], "default-src 'none'");
  assert.match(worker.headers['Cache-Control'], /immutable/);
  assert.deepEqual(worker.body, reader);
});
