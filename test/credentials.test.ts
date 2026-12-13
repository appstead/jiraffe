// Which site and as whom: an address of the site only, a token kept where only this user reads it, the environment first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { checkCredentials, CredentialStore, normalizeSite } from '../src/server/credentials.js';
import { ApiError } from '../src/server/errors.js';

const dir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'jiraffe-creds-'));

test('credentials: a site is its https origin; a short name is Atlassian Cloud\'s', () => {
  assert.equal(normalizeSite('acme'), 'https://acme.atlassian.net');
  assert.equal(normalizeSite('acme.atlassian.net/jira/software/projects'), 'https://acme.atlassian.net');
  assert.equal(normalizeSite('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080', 'a local fake Jira');
  for (const bad of ['', 'http://acme.atlassian.net', 'https://user:pw@acme.atlassian.net', 'ftp://x']) assert.throws(() => normalizeSite(bad), ApiError, bad);
  assert.throws(() => checkCredentials({ site: 'acme', email: 'nope', token: 'abcdefghij' }), ApiError);
  assert.throws(() => checkCredentials({ site: 'acme', email: 'a@b.c', token: 'has space here' }), ApiError);
});

test('credentials: saved for this user only, read back, cleared', async () => {
  const file = path.join(dir(), 'nested', 'credentials.json');
  const store = new CredentialStore({ file, env: {} });
  assert.equal(await store.load(), null);
  await store.save({ site: 'https://acme.atlassian.net', email: 'a@b.c', token: 'token-123456' });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(await store.load(), { creds: { site: 'https://acme.atlassian.net', email: 'a@b.c', token: 'token-123456' }, from: 'file' });
  await store.clear();
  assert.equal(await store.load(), null);
});

test('credentials: the environment wins over the file and cannot be changed from the page', async () => {
  const file = path.join(dir(), 'credentials.json');
  fs.writeFileSync(file, JSON.stringify({ site: 'other', email: 'x@y.z', token: 'file-token-1' }));
  const store = new CredentialStore({ file, env: { JIRAFFE_SITE: 'acme', JIRAFFE_EMAIL: 'a@b.c', JIRAFFE_TOKEN: 'env-token-12' } });
  assert.equal((await store.load())?.from, 'env');
  assert.equal(store.fromEnv, true);
  fs.writeFileSync(file, '{broken');
  await assert.rejects(new CredentialStore({ file, env: {} }).load(), (e: unknown) => e instanceof ApiError && e.code === 'bad_credentials_file');
});
