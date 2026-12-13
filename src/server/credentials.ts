// Which Jira site jiraffe talks to and as whom: an Atlassian account's email and an API token. From the environment
// (JIRAFFE_SITE, JIRAFFE_EMAIL, JIRAFFE_TOKEN), else from a file only this user may read, which the page's Connect
// form writes. The token never goes back to the page and never into a message.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ApiError } from './errors.js';
import { obj, str } from './narrow.js';

export interface Credentials {
  site: string;
  email: string;
  token: string;
}

export type Loaded = { creds: Credentials; from: 'env' | 'file' } | null;

/**
 * The site's origin: `acme` and `acme.atlassian.net` are Atlassian Cloud's, a full address is taken as given. Only
 * https, except a local address (a test's fake Jira).
 */
export function normalizeSite(input: string): string {
  const t = input.trim().replace(/\/+$/, '');
  if (!t) throw new ApiError('bad_site', 'the Jira site is missing');
  if (/^[a-z0-9][a-z0-9-]{0,62}$/i.test(t)) return `https://${t.toLowerCase()}.atlassian.net`;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    throw new ApiError('bad_site', `${t} is not a site address`);
  }
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new ApiError('bad_site', 'the Jira site must be https');
  if (url.username || url.password) throw new ApiError('bad_site', 'the site address carries no user or password');
  return url.origin;
}

export function checkCredentials({ site, email, token }: Credentials): Credentials {
  const e = email.trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(e) || e.length > 200) throw new ApiError('bad_email', 'the email is not an email address');
  const t = token.trim();
  if (t.length < 8 || t.length > 1000 || /\s/.test(t)) throw new ApiError('bad_token', 'the API token is missing or not a token');
  return { site: normalizeSite(site), email: e, token: t };
}

export class CredentialStore {
  readonly #file: string;
  readonly #env: NodeJS.ProcessEnv;

  constructor({ file = path.join(os.homedir(), '.jiraffe', 'credentials.json'), env = process.env }: { file?: string; env?: NodeJS.ProcessEnv } = {}) {
    this.#file = file;
    this.#env = env;
  }

  async load(): Promise<Loaded> {
    const [site, email, token] = ['JIRAFFE_SITE', 'JIRAFFE_EMAIL', 'JIRAFFE_TOKEN'].map((k) => this.#env[k] ?? '');
    if (site && email && token) return { creds: checkCredentials({ site, email, token }), from: 'env' };
    const text = await fs.promises.readFile(this.#file, 'utf8').catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null;
      throw new Error(`reading ${this.#file}`, { cause: e });
    });
    if (text === null) return null;
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch {
      throw new ApiError('bad_credentials_file', `${this.#file} is not JSON: connect again`);
    }
    const o = obj(v);
    return { creds: checkCredentials({ site: str(o['site']), email: str(o['email']), token: str(o['token']) }), from: 'file' };
  }

  /** Written whole to a file only this user may read: never half a file, never readable by others even for a moment. */
  async save(c: Credentials): Promise<void> {
    const dir = path.dirname(this.#file);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.#file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
    await fs.promises.rename(tmp, this.#file);
  }

  async clear(): Promise<void> {
    await fs.promises.rm(this.#file, { force: true });
  }

  get fromEnv(): boolean {
    return Boolean(this.#env['JIRAFFE_SITE'] && this.#env['JIRAFFE_EMAIL'] && this.#env['JIRAFFE_TOKEN']);
  }
}
