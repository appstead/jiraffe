// The local server answers only its own page: the session token, and a Host header of its own address.
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import type { Handlers } from '../src/server/api.js';
import { ApiError } from '../src/server/errors.js';
import { serve } from '../src/server/http.js';
import { tmp, write } from './helpers.js';

function request({ port, path, method = 'POST', headers = {}, body = '{}' }: { port: number; path: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; text: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', ...headers } }, (res) => {
      let text = '';
      res.on('data', (c: Buffer) => (text += c.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(method === 'POST' ? body : undefined);
  });
}

test('http: the token, the Host header and the method decide; failures come back as codes', async () => {
  const ui = tmp('jiraffe-ui-');
  write(ui, 'index.html', '<!doctype html>');
  const handlers = {
    overview: async () => ({ root: '/r', version: '1', tools: { claude: true, claudestrator: null } }),
    issue: async () => {
      throw new ApiError('jira_not_found', 'no such issue');
    },
  } as unknown as Handlers;
  const s = await serve({ handlers, uiDir: ui, token: 'secret-token', port: 0, log: () => undefined, news: async () => null });
  try {
    const t = { 'x-jiraffe-token': 'secret-token' };
    assert.equal((await request({ port: s.port, path: '/api/overview' })).status, 403, 'no token');
    assert.equal((await request({ port: s.port, path: '/api/overview', headers: { 'x-jiraffe-token': 'secret-tokem' } })).status, 403, 'a wrong one');
    assert.equal((await request({ port: s.port, path: '/api/overview', headers: { ...t, host: `evil.example:${s.port}` } })).status, 421, 'a rebound name');
    assert.deepEqual(JSON.parse((await request({ port: s.port, path: '/api/overview', headers: t })).text).result.root, '/r');
    assert.deepEqual(JSON.parse((await request({ port: s.port, path: '/api/issue', headers: t })).text), { ok: false, code: 'jira_not_found', message: 'no such issue' });
    assert.equal(JSON.parse((await request({ port: s.port, path: '/api/toString', headers: t })).text).code, 'no_method', 'only its own methods, not the prototype');
    const page = await request({ port: s.port, path: '/', method: 'GET' });
    assert.equal(page.status, 200);
    assert.match(String(page.headers['content-security-policy']), /script-src 'self'/);
    assert.equal((await request({ port: s.port, path: '/../package.json', method: 'GET' })).status, 404);
  } finally {
    await s.close();
  }
});

test('http: a request any page or process can send (`//`, a token of other bytes) is refused, and the server goes on', async () => {
  const ui = tmp('jiraffe-ui-');
  write(ui, 'index.html', '<!doctype html>');
  const handlers = { overview: async () => ({ root: '/r', version: '1', tools: { claude: true, claudestrator: null } }) } as unknown as Handlers;
  const s = await serve({ handlers, uiDir: ui, token: 'secret-token', port: 0, log: () => undefined, news: async () => null });
  try {
    assert.equal((await request({ port: s.port, path: '//', method: 'GET' })).status, 400);
    assert.equal((await request({ port: s.port, path: '/api/overview', headers: { 'x-jiraffe-token': 'secret-tokeñ' } })).status, 403, 'as many characters, more bytes');
    assert.equal((await request({ port: s.port, path: '/api/overview', headers: { 'x-jiraffe-token': 'secret-token' } })).status, 200, 'still serving');
  } finally {
    await s.close();
  }
});

test('http: a body too large, not JSON, or a failure of its own is answered with a code; the server goes on', async () => {
  const ui = tmp('jiraffe-ui-');
  write(ui, 'index.html', '<!doctype html>');
  const logged: string[] = [];
  const handlers = {
    overview: async (p: unknown) => p,
    runs: async () => {
      throw new TypeError('x is undefined');
    },
    board: async () => ({ n: 1n }),
  } as unknown as Handlers;
  const s = await serve({ handlers, uiDir: ui, token: 'secret-token', port: 0, log: (l) => logged.push(l), news: async () => null });
  try {
    const t = { 'x-jiraffe-token': 'secret-token' };
    const api = async (path: string, body = '{}') => request({ port: s.port, path, headers: t, body });
    assert.deepEqual(JSON.parse((await api('/api/overview', '')).text), { ok: true, result: {} }, 'no body: no params');
    assert.equal(JSON.parse((await api('/api/overview', '{nope')).text).code, 'bad_json');
    const large = await api('/api/overview', JSON.stringify({ x: 'y'.repeat(3 * 1024 * 1024) })).catch((e: unknown) => ({ status: 0, text: String(e) }));
    assert.ok(large.status === 0 || JSON.parse(large.text).code === 'too_large', `refused: ${large.text.slice(0, 80)}`);
    assert.deepEqual(JSON.parse((await api('/api/runs')).text), { ok: false, code: 'internal', message: 'x is undefined' });
    assert.match(logged.join('\n'), /^jiraffe\.api runs: TypeError: x is undefined/m, 'an unexpected failure is logged with its stack');

    const broken = await api('/api/board');
    assert.deepEqual([broken.status, broken.text], [500, 'something went wrong'], 'a reply that cannot be sent');
    assert.match(logged.join('\n'), /jiraffe\.http POST: TypeError: .*BigInt/);

    assert.equal((await request({ port: s.port, path: '/api/overview', method: 'GET', headers: t })).status, 405, 'the API takes POST only');
    assert.equal((await request({ port: s.port, path: '/', headers: t })).status, 405, 'the page GET only');
    assert.equal((await request({ port: s.port, path: '/app.js', method: 'GET' })).status, 404, 'a file the page does not have');
    assert.equal((await request({ port: s.port, path: '/App.JS', method: 'GET' })).status, 404, 'a name of other characters');
    assert.equal((await request({ port: s.port, path: '/notes.txt', method: 'GET' })).status, 404, 'a type it does not serve');
    assert.equal((await api('/api/overview')).status, 200, 'still serving');
  } finally {
    await s.close();
  }
});

test('http: the news is Claudestrator\'s to ask for, with the session token; the page\'s typeface is served', async () => {
  const ui = tmp('jiraffe-ui-');
  write(ui, 'onest-latin.woff2', 'font');
  const said = { title: '1 proposal to look at', count: 1, tone: 'you' as const, items: [] };
  const s = await serve({ handlers: {} as Handlers, uiDir: ui, token: 'secret-token', port: 0, log: () => undefined, news: async () => said });
  try {
    const news = (headers: Record<string, string>) => request({ port: s.port, path: '/claudestrator/news', method: 'GET', headers });
    assert.equal((await news({})).status, 403);
    assert.deepEqual(JSON.parse((await news({ 'x-claudestrator-token': 'secret-token' })).text), said);
    const font = await request({ port: s.port, path: '/onest-latin.woff2', method: 'GET' });
    assert.deepEqual([font.status, font.headers['content-type']], [200, 'font/woff2']);
  } finally {
    await s.close();
  }
});
