// The page: its two pages (a board, your work), the Jira connection, the open issue, confirmations and toasts.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import type { Connection, Tools } from '../shared/api';
import { themeOf } from '../shared/theme';
import { call, embedded, openLink, startPage, type Page } from './api';
import { BoardPage } from './board';
import { asks, attempt, confirm, Dialog, Icon, Menu, MenuItem, openIssue, toasts, type Ask, type Toast } from './components';
import { IssueView } from './issue';
import { passShortcuts } from './keys';
import { adoptPrefs, type Prefs } from './prefs';
import { Runs } from './runs';

const TOKENS_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens';

interface Overview {
  root: string;
  version: string;
  tools: Tools;
  connection: Connection;
  prefs: Prefs | null;
}

export function ConnectForm({ connection, onConnected }: { connection: Connection; onConnected: (c: Connection) => void }) {
  const [site, setSite] = useState(connection.site ?? '');
  const [email, setEmail] = useState(connection.email ?? '');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    const c = await attempt(() => call('connect', { site, email, token }));
    setBusy(false);
    if (c) {
      setToken('');
      onConnected(c);
    }
  };
  return (
    <form class="card connect" onSubmit={(e) => void submit(e)}>
      <h2>
        <Icon name="jira" size={20} /> Connect to Jira
      </h2>
      <p class="muted">jiraffe reads and writes your Jira Cloud site as you, with an API token. It keeps the token in a file only you can read (~/.jiraffe/credentials.json) and sends it nowhere but your site.</p>
      {connection.error && <div class="banner bad">{connection.error}</div>}
      <div class="field">
        <label for="site">Site</label>
        <input id="site" class="input" placeholder="acme, or https://acme.atlassian.net" value={site} onInput={(e) => setSite(e.currentTarget.value)} required />
      </div>
      <div class="field">
        <label for="email">Atlassian account email</label>
        <input id="email" class="input" type="email" autoComplete="username" value={email} onInput={(e) => setEmail(e.currentTarget.value)} required />
      </div>
      <div class="field">
        <label for="token">
          API token ·{' '}
          <a href={TOKENS_URL} target="_blank" rel="noopener noreferrer" onClick={(e) => (e.preventDefault(), openLink(TOKENS_URL))}>
            create one
          </a>
        </label>
        <input id="token" class="input" type="password" autoComplete="current-password" value={token} onInput={(e) => setToken(e.currentTarget.value)} required />
      </div>
      <div class="row">
        <span class="grow" />
        <button class="btn primary" type="submit" disabled={busy || !site || !email || !token}>
          {busy ? 'Checking…' : 'Connect'}
        </button>
      </div>
    </form>
  );
}

function AccountMenu({ overview, onChange }: { overview: Overview; onChange: (c: Connection) => void }) {
  const c = overview.connection;
  const tools = overview.tools;
  return (
    <Menu
      label={
        <span class="row" style={{ gap: '6px' }}>
          <span class={`dot ${c.me ? 'ok' : 'bad'}`} />
          {c.me?.name ?? 'Not connected'}
        </span>
      }
      title={c.site ?? 'Jira'}
    >
      {(close) => (
        <>
          <div class="account-row small">
            <div>
              <b>{c.site ?? 'No site'}</b>
              <div class="faint">
                {c.email ?? ''}
                {c.from === 'env' ? ' · from the environment' : ''}
              </div>
            </div>
          </div>
          <div class="account-row small">
            <span class={`dot ${tools.claude ? 'ok' : 'warn'}`} /> Claude Code {tools.claude ? 'found' : 'not found: agents need it'}
          </div>
          <div class="account-row small">
            <span class={`dot ${tools.claudestrator ? 'ok' : 'warn'}`} /> Claudestrator {tools.claudestrator ? 'found' : 'not found: its scenarios are off'}
          </div>
          <div class="account-row small faint">Agents read code in {overview.root}</div>
          {c.from === 'file' && (
            <>
              <hr />
              <MenuItem
                title="Disconnect…"
                hint="Forget the token on this machine"
                onClick={async () => {
                  close();
                  if (!(await confirm({ title: 'Disconnect from Jira?', body: <p>jiraffe forgets the API token it keeps for {c.site}. Revoke the token at id.atlassian.com if you no longer use it.</p>, ok: 'Disconnect', danger: true }))) return;
                  const r = await attempt(() => call('disconnect', { confirmed: true }));
                  if (r) onChange(r);
                }}
              />
            </>
          )}
        </>
      )}
    </Menu>
  );
}

function App() {
  const [page, setPage] = useState<Page>(() => (embedded ? startPage : ((sessionStorage.getItem('jiraffe-page') as Page | null) ?? startPage)));
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [shownToasts, setToasts] = useState<Toast[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  const [board, setBoard] = useState<number | null>(null);

  useEffect(() => {
    call('overview', {}).then((o) => (adoptPrefs(o.prefs), setOverview(o)), (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    const offAsk = asks.on(setAsk);
    const offOpen = openIssue.on(setOpened);
    const offToast = toasts.on((t) => {
      setToasts((list) => [...list.slice(-3), t]);
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== t.id)), t.kind === 'bad' ? 9000 : 4000);
    });
    const slash = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      if (!typing && e.key === '/') {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('[data-search]')?.focus();
      }
    };
    document.addEventListener('keydown', slash);
    return () => {
      offAsk();
      offOpen();
      offToast();
      document.removeEventListener('keydown', slash);
    };
  }, []);
  useEffect(() => {
    if (!embedded) sessionStorage.setItem('jiraffe-page', page);
    document.title = `${page === 'board' ? 'Board' : 'My work'} · jiraffe`;
  }, [page]);

  const answer = (yes: boolean): void => {
    ask?.resolve(yes);
    setAsk(null);
  };
  const connected = overview?.connection.me ?? null;
  const setConnection = (c: Connection): void => setOverview((o) => (o ? { ...o, connection: c } : o));

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <Icon name="jira" size={18} />
          jiraffe
        </div>
        <nav class="tabs" role="tablist">
          <button class="tab" role="tab" aria-selected={page === 'board'} onClick={() => setPage('board')}>
            Board
          </button>
          <button class="tab" role="tab" aria-selected={page === 'mine'} onClick={() => setPage('mine')}>
            My work
          </button>
        </nav>
        <span class="grow" />
        {overview && <AccountMenu overview={overview} onChange={setConnection} />}
      </header>
      <main class="main">
        {error && <div class="banner bad">{error}</div>}
        {overview && !connected && overview.connection.site && overview.connection.from === 'env' && <div class="banner bad">{overview.connection.error ?? 'Jira refused the credentials from the environment.'}</div>}
        {overview && !connected && overview.connection.from !== 'env' && <ConnectForm connection={overview.connection} onConnected={setConnection} />}
        {overview && connected && (
          <>
            {embedded && (
              <div class="embed-bar">
                <AccountMenu overview={overview} onChange={setConnection} />
              </div>
            )}
            <BoardPage key={page} page={page} me={connected} tasks={embedded && overview.tools.claudestrator !== null} onBoard={setBoard} />
          </>
        )}
        {connected && <Runs />}
      </main>
      {opened && <IssueView issueKey={opened} board={board} me={connected} onClose={() => setOpened(null)} />}
      {ask && (
        <Dialog
          title={ask.title}
          onClose={() => answer(false)}
          actions={
            <>
              <button class="btn ghost" onClick={() => answer(false)}>
                Cancel
              </button>
              <button class={`btn ${ask.danger ? 'danger' : 'primary'}`} onClick={() => answer(true)} autoFocus>
                {ask.ok}
              </button>
            </>
          }
        >
          {ask.body}
        </Dialog>
      )}
      <div class="toasts" aria-live="polite">
        {shownToasts.map((t) => (
          <div class={`toast ${t.kind}`} key={t.id}>
            {t.text}
            {t.details && (
              <ul>
                {t.details.slice(0, 8).map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

if (embedded) {
  document.documentElement.classList.add('embed');
  // Inside Claudestrator its theme arrives as the dashboard's tokens; asked for once the page listens.
  window.addEventListener('message', (e: MessageEvent<unknown>) => {
    if (e.source !== window.parent) return;
    const theme = themeOf(e.data);
    if (!theme) return;
    const root = document.documentElement.style;
    root.setProperty('color-scheme', theme.scheme);
    for (const [k, v] of Object.entries(theme.vars)) root.setProperty(k, v);
  });
  window.parent.postMessage({ type: 'claudestrator:ready' }, '*');
  passShortcuts();
}

const mount = document.getElementById('app');
if (mount) render(<App />, mount);
