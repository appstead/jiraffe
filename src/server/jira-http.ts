// Every request to Jira goes through here: the site's REST API with Basic auth, a timeout, at most a few at once,
// Jira's own refusals turned into messages a person can act on, and the token in none of them.
import type { Credentials } from './credentials.js';
import { ApiError } from './errors.js';
import { limit } from './exec.js';
import { arr, obj, str } from './narrow.js';

export interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}

export interface FetchResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type Fetch = (url: string, init: FetchInit) => Promise<FetchResponse>;

export type Query = Readonly<Record<string, string | number | boolean | undefined>>;

/** Jira Cloud allows bursts, not floods: a board's pages load a few at a time. */
const AT_ONCE = 6;
/** How long a 429's Retry-After is waited for at most, and how often. */
const MAX_WAIT_MS = 10_000;
const ATTEMPTS = 3;

/** What Jira says of a refused request: its `errorMessages` and its `errors` by field. */
export function jiraMessage(text: string): string {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return '';
  }
  const o = obj(v);
  const messages = arr(o['errorMessages']).map(str).filter(Boolean);
  const fields = Object.entries(obj(o['errors'])).map(([k, m]) => `${k}: ${str(m)}`);
  return [...messages, ...fields].join('; ').slice(0, 600);
}

export class JiraHttp {
  readonly #c: Credentials;
  readonly #fetch: Fetch;
  readonly #timeoutMs: number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #limit = limit(AT_ONCE);

  constructor({ creds, fetch, timeoutMs = 30_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: { creds: Credentials; fetch: Fetch; timeoutMs?: number; sleep?: (ms: number) => Promise<void> }) {
    this.#c = creds;
    this.#fetch = fetch;
    this.#timeoutMs = timeoutMs;
    this.#sleep = sleep;
  }

  get site(): string {
    return this.#c.site;
  }

  get<T = unknown>(path: string, query: Query = {}): Promise<T> {
    return this.#send('GET', path, query, undefined) as Promise<T>;
  }

  post(path: string, body: unknown, query: Query = {}): Promise<unknown> {
    return this.#send('POST', path, query, body);
  }

  put(path: string, body: unknown, query: Query = {}): Promise<unknown> {
    return this.#send('PUT', path, query, body);
  }

  #url(path: string, query: Query): string {
    const url = new URL(path, `${this.#c.site}/`);
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
    return url.href;
  }

  #send(method: string, path: string, query: Query, body: unknown): Promise<unknown> {
    return this.#limit(async () => {
      const url = this.#url(path, query);
      for (let attempt = 1; ; attempt++) {
        const res = await this.#once(method, url, body);
        const retryable = res.status === 429 || (method === 'GET' && (res.status === 502 || res.status === 503 || res.status === 504));
        if (retryable && attempt < ATTEMPTS) {
          const after = Number(res.headers.get('retry-after'));
          await this.#sleep(Math.min(MAX_WAIT_MS, Number.isFinite(after) && after > 0 ? after * 1000 : 1000 * attempt));
          continue;
        }
        const text = await res.text();
        if (res.status >= 200 && res.status < 300) {
          if (!text.trim()) return null;
          try {
            return JSON.parse(text) as unknown;
          } catch (e) {
            throw new Error(`Jira answered ${method} ${path} with something other than JSON`, { cause: e });
          }
        }
        throw this.#refusal(res.status, text);
      }
    });
  }

  async #once(method: string, url: string, body: unknown): Promise<FetchResponse> {
    const auth = Buffer.from(`${this.#c.email}:${this.#c.token}`).toString('base64');
    const headers: Record<string, string> = { authorization: `Basic ${auth}`, accept: 'application/json', 'x-atlassian-token': 'no-check' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const signal = AbortSignal.timeout(this.#timeoutMs);
    try {
      return await this.#fetch(url, { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }), signal });
    } catch (e) {
      if (signal.aborted) throw new ApiError('jira_timeout', `${this.#host} took more than ${Math.round(this.#timeoutMs / 1000)} s to answer`);
      const cause = obj(obj(e)['cause']);
      const code = str(cause['code']);
      throw new ApiError('jira_unreachable', `cannot reach ${this.#host}${code ? ` (${code})` : ''}: check the site address and your network`);
    }
  }

  get #host(): string {
    return new URL(this.#c.site).host;
  }

  #refusal(status: number, text: string): ApiError {
    const said = jiraMessage(text);
    switch (status) {
      case 401:
        return new ApiError('jira_auth', `${this.#host} refused the API token: it may have expired or belong to another email. Connect again with a new one from id.atlassian.com`);
      case 403:
        return new ApiError('jira_forbidden', said || `your account may not do this on ${this.#host}`);
      case 404:
        return new ApiError('jira_not_found', said || `not found on ${this.#host}, or your account cannot see it`);
      case 429:
        return new ApiError('jira_rate', `${this.#host} asks to slow down: try again in a minute`);
      default:
        if (status >= 500) return new ApiError('jira_down', `${this.#host} failed (${status}): try again later`);
        return new ApiError('jira_refused', said || `${this.#host} refused the request (${status})`);
    }
  }
}
