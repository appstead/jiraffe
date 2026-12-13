// Every request to Jira: its auth, its patience with a busy site, and refusals that say what to do without the token.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '../src/server/errors.js';
import { JiraHttp, jiraMessage } from '../src/server/jira-http.js';
import { CREDS, fakeFetch, Status } from './fake-jira.js';

test('jira-http: Basic auth of email and token, JSON both ways', async () => {
  const f = fakeFetch({ 'PUT /rest/api/3/issue/A-1': () => new Status(204, undefined) });
  const http = new JiraHttp({ creds: CREDS, fetch: f.fetch });
  assert.equal(await http.put('/rest/api/3/issue/A-1', { fields: { summary: 'x' } }), null);
  const [c] = f.calls;
  assert.equal(c?.headers['authorization'], `Basic ${Buffer.from('me@example.com:tok-secret-123').toString('base64')}`);
  assert.deepEqual(c?.body, { fields: { summary: 'x' } });
});

test('jira-http: a 429 is waited out as Retry-After says, and given up after three tries', async () => {
  let n = 0;
  const waits: number[] = [];
  const f = fakeFetch({ 'GET /x': () => (++n < 3 ? new Status(429, {}, { 'retry-after': '2' }) : { ok: true }) });
  const http = new JiraHttp({ creds: CREDS, fetch: f.fetch, sleep: async (ms) => void waits.push(ms) });
  assert.deepEqual(await http.get('/x'), { ok: true });
  assert.deepEqual(waits, [2000, 2000]);
  const always = new JiraHttp({ creds: CREDS, fetch: fakeFetch({ 'GET /x': () => new Status(429) }).fetch, sleep: async () => undefined });
  await assert.rejects(always.get('/x'), (e: unknown) => e instanceof ApiError && e.code === 'jira_rate');
});

test('jira-http: a write that failed on the server is not sent twice', async () => {
  const f = fakeFetch({ 'POST /x': () => new Status(503) });
  const http = new JiraHttp({ creds: CREDS, fetch: f.fetch, sleep: async () => undefined });
  await assert.rejects(http.post('/x', {}), (e: unknown) => e instanceof ApiError && e.code === 'jira_down');
  assert.equal(f.calls.length, 1);
});

test('jira-http: refusals say what Jira said and never carry the token', async () => {
  const f = fakeFetch({
    'GET /auth': () => new Status(401, { errorMessages: ['tok-secret-123 is bad'] }),
    'PUT /bad': () => new Status(400, { errorMessages: ['Nope'], errors: { labels: 'no spaces' } }),
  });
  const http = new JiraHttp({ creds: CREDS, fetch: f.fetch });
  await assert.rejects(http.get('/auth'), (e: unknown) => e instanceof ApiError && e.code === 'jira_auth' && !e.message.includes('tok-secret'));
  await assert.rejects(http.put('/bad', {}), (e: unknown) => e instanceof ApiError && e.message === 'Nope; labels: no spaces');
  assert.equal(jiraMessage('not json'), '');
});

test('jira-http: an unreachable site and a slow one are told apart', async () => {
  const down = new JiraHttp({ creds: CREDS, fetch: async () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } })) });
  await assert.rejects(down.get('/x'), (e: unknown) => e instanceof ApiError && e.code === 'jira_unreachable' && e.message.includes('ENOTFOUND'));
  const slow = new JiraHttp({ creds: CREDS, timeoutMs: 20, fetch: (_u, init) => new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))) });
  await assert.rejects(slow.get('/x'), (e: unknown) => e instanceof ApiError && e.code === 'jira_timeout');
});
