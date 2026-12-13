// The Jira site jiraffe is connected to: credentials checked against Jira before they are kept, and one client for
// them that every module asks for, so a new connection is used everywhere at once.
import type { Connection } from '../shared/api.js';
import { checkCredentials, type CredentialStore, type Credentials } from './credentials.js';
import { ApiError } from './errors.js';
import { Jira } from './jira.js';
import { JiraHttp, type Fetch } from './jira-http.js';

export class Account {
  readonly #store: CredentialStore;
  readonly #fetch: Fetch;
  #current: { jira: Jira; from: 'env' | 'file'; email: string } | null = null;
  #loaded = false;

  constructor({ store, fetch }: { store: CredentialStore; fetch: Fetch }) {
    this.#store = store;
    this.#fetch = fetch;
  }

  #client(c: Credentials): Jira {
    return new Jira(new JiraHttp({ creds: c, fetch: this.#fetch }));
  }

  async #load(): Promise<void> {
    if (this.#loaded) return;
    const l = await this.#store.load();
    this.#current = l ? { jira: this.#client(l.creds), from: l.from, email: l.creds.email } : null;
    this.#loaded = true;
  }

  async jira(): Promise<Jira> {
    await this.#load();
    if (!this.#current) throw new ApiError('not_connected', 'connect jiraffe to your Jira site first');
    return this.#current.jira;
  }

  async connection(): Promise<Connection> {
    try {
      await this.#load();
    } catch (e) {
      return { site: null, email: null, from: null, me: null, error: e instanceof Error ? e.message : String(e) };
    }
    const c = this.#current;
    if (!c) return { site: null, email: null, from: null, me: null };
    try {
      return { site: c.jira.site, email: c.email, from: c.from, me: await c.jira.me() };
    } catch (e) {
      return { site: c.jira.site, email: c.email, from: c.from, me: null, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Kept only once Jira took them: a typo never replaces credentials that work. */
  async connect(input: Credentials): Promise<Connection> {
    if (this.#store.fromEnv) throw new ApiError('env_credentials', 'jiraffe takes its Jira credentials from JIRAFFE_SITE, JIRAFFE_EMAIL and JIRAFFE_TOKEN: change them there');
    const creds = checkCredentials(input);
    const jira = this.#client(creds);
    const me = await jira.me();
    await this.#store.save(creds);
    this.#current = { jira, from: 'file', email: creds.email };
    this.#loaded = true;
    return { site: jira.site, email: creds.email, from: 'file', me };
  }

  async disconnect(): Promise<Connection> {
    if (this.#store.fromEnv) throw new ApiError('env_credentials', 'the credentials come from the environment: unset JIRAFFE_TOKEN to disconnect');
    await this.#store.clear();
    this.#current = null;
    this.#loaded = true;
    return { site: null, email: null, from: null, me: null };
  }
}
