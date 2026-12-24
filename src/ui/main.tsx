// The page: its two pages (a board, your work), what is left to set up, the open issue, confirmations and toasts.
import type { ComponentChildren } from 'preact';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import type { BoardRef, Connection, Methods } from '../shared/api';
import { themeOf } from '../shared/theme';
import { call, embedded, hostHeader, openLink, startItem, startPage, type Page } from './api';
import { BoardPage } from './board';
import { BoardList, BoardMenu } from './boards';
import { asks, attempt, confirm, Dialog, Icon, Menu, MenuItem, openIssue, reload, toasts, type Ask, type Toast } from './components';
import { useBar, useSetup, type BarItem } from './host';
import { IssueView } from './issue';
import { passShortcuts } from './keys';
import { adoptPrefs, usePrefs } from './prefs';
import { Runs } from './runs';
import { SetupScreen, setupOf, TOKENS_URL } from './setup';

type Overview = Methods['overview']['result'];

/** Whose Jira it is and what agents have here, for a menu; the token kept here can be forgotten. */
function Account({ overview: { connection: c, tools, root }, onChange }: { overview: Overview; onChange: (c: Connection) => void }) {
  const signOut = async (): Promise<void> => {
    if (!(await confirm({ title: 'Sign out of Jira?', body: <p>jiraffe forgets the API token it keeps for {c.site}. Revoke the token at id.atlassian.com if you no longer use it.</p>, ok: 'Sign out', danger: true }))) return;
    const r = await attempt(() => call('disconnect', { confirmed: true }));
    if (r) onChange(r);
  };
  return (
    <>
      <h6>
        {c.me?.name ?? 'Not signed in'} on {c.site ? new URL(c.site).host : 'no site'}
        {c.from === 'env' ? ', from the environment' : ''}
      </h6>
      <div class="account-row small">
        <span class={`dot ${tools.claude ? 'ok' : 'warn'}`} /> Claude Code {tools.claude ? 'is here' : 'is not found: agents need it'}
      </div>
      <div class="account-row small">
        <span class={`dot ${tools.claudestrator ? 'ok' : 'warn'}`} /> Claudestrator {tools.claudestrator ? 'is here' : 'is not found: its scenarios are off'}
      </div>
      <div class="account-row small faint">Agents read the code in {root}</div>
      {c.from === 'file' && <MenuItem title="Sign out…" hint="Forget the token on this machine" onClick={() => void signOut()} />}
    </>
  );
}

interface HeaderProps {
  page: Page;
  setPage: (p: Page) => void;
  /** The board shown; null: the page has none. */
  board: { id: number; name: string } | null;
  onBoard: (b: BoardRef) => void;
  loading: boolean;
  /** Null: not signed in. */
  account: { name: string; menu: ComponentChildren } | null;
}

/** The page's header: Claudestrator's when it draws one (told what goes in it), jiraffe's own otherwise. */
function Header({ page, setPage, board, onBoard, loading, account }: HeaderProps) {
  const [boards, setBoards] = useState<BoardRef[]>([]);
  const [finding, setFinding] = useState(false);
  const wanted = hostHeader && board !== null;
  useEffect(() => {
    if (wanted) void call('boards', { query: '' }).then(setBoards, () => undefined);
  }, [wanted]);
  const bar: BarItem[] = [];
  if (board) {
    const known = boards.some((b) => b.id === board.id) ? [] : [{ id: String(board.id), label: board.name, on: true }];
    const others = boards.map((b) => ({ id: String(b.id), label: b.name, on: b.id === board.id }));
    bar.push({ id: 'board', kind: 'menu', icon: 'kanban', label: board.name, title: 'Another board', options: [...known, ...others, { id: 'find', label: 'Find a board…', on: false }] });
  }
  if (account) bar.push({ id: 'refresh', kind: 'button', icon: 'refresh', title: 'Read it again (r)', busy: loading, disabled: loading });
  useBar(bar, (id, value) => {
    if (id === 'refresh') return reload.emit();
    if (value === 'find') return setFinding(true);
    const picked = boards.find((b) => String(b.id) === value);
    if (picked) onBoard(picked);
  });
  const pick = (b: BoardRef): void => {
    setFinding(false);
    onBoard(b);
  };
  if (finding) {
    return (
      <Dialog
        title="Find a board"
        onClose={() => setFinding(false)}
        actions={
          <button class="btn ghost" onClick={() => setFinding(false)}>
            Cancel
          </button>
        }
      >
        <BoardList current={board?.id ?? null} onPick={pick} />
      </Dialog>
    );
  }
  if (hostHeader) return null;
  const tab = (id: Page, name: string) => (
    <button class="tab" role="tab" aria-selected={page === id} onClick={() => setPage(id)}>
      {name}
    </button>
  );
  return (
    <header class="topbar">
      {!embedded && (
        <>
          <div class="brand">
            <Icon name="jira" size={18} />
            jiraffe
          </div>
          <nav class="tabs" role="tablist">
            {tab('board', 'Board')}
            {tab('mine', 'My work')}
          </nav>
        </>
      )}
      <span class="grow" />
      {board && <BoardMenu label={board.name} current={board.id} onPick={pick} />}
      {account && (
        <>
          <Menu look="btn ghost" label={account.name} title="Your Jira account">
            {() => account.menu}
          </Menu>
          <button class="btn ghost sm icon" disabled={loading} onClick={() => reload.emit()} title="Read it again (r)" aria-label="Refresh">
            {loading ? <span class="spinner" /> : <Icon name="refresh" />}
          </button>
        </>
      )}
    </header>
  );
}

function App() {
  const [page, setPage] = useState<Page>(() => (embedded ? startPage : ((sessionStorage.getItem('jiraffe-page') as Page | null) ?? startPage)));
  const [overview, setOverview] = useState<Overview | null>(null);
  const [prefs, setPrefs] = usePrefs();
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [shownToasts, setToasts] = useState<Toast[]>([]);
  const [opened, setOpened] = useState<string | null>(/^[A-Z][A-Z0-9_]*-\d+$/.test(startItem) ? startItem : null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  // The steps left are done on this page: at once on its own, in Claudestrator once you pressed one there.
  const [here, setHere] = useState(!hostHeader);

  const read = async (): Promise<void> => {
    setLoading(true);
    await call('overview', {}).then((o) => (adoptPrefs(o.prefs), setOverview(o), setError(null)), (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    setLoading(false);
  };
  const board = page === 'board' ? prefs.board : null;
  const setup = overview && setupOf({ connection: overview.connection, version: overview.version, page, board });
  useSetup(here ? null : setup, (id) => {
    if (id === 'token') openLink(TOKENS_URL);
    else if (id === 'again') void read();
    else setHere(true);
  });
  const settled = overview !== null && setup === null;
  useEffect(() => {
    if (settled) setHere(!hostHeader);
  }, [settled]);

  useEffect(() => {
    void read();
    const offAsk = asks.on(setAsk);
    const offOpen = openIssue.on(setOpened);
    const offToast = toasts.on((t) => {
      setToasts((list) => [...list.slice(-3), t]);
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== t.id)), t.kind === 'bad' ? 9000 : 4000);
    });
    const key = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('[data-search]')?.focus();
      }
      // Not over a dialog or an open issue: what they show is as it was read.
      if (e.key === 'r' && !document.querySelector('.backdrop, .drawer')) reload.emit();
    };
    document.addEventListener('keydown', key);
    return () => {
      offAsk();
      offOpen();
      offToast();
      document.removeEventListener('keydown', key);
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
  const me = overview?.connection.me ?? null;
  const setConnection = (c: Connection): void => setOverview((o) => (o ? { ...o, connection: c } : o));
  const pickBoard = (b: BoardRef): void => {
    setName(b.name);
    setPrefs({ ...prefs, board: b.id });
  };
  const menu = overview && me && <Account overview={overview} onChange={setConnection} />;
  const claudestrator = Boolean(overview?.tools.claudestrator);

  return (
    <div class="app">
      <Header page={page} setPage={setPage} board={me && board !== null ? { id: board, name: name || 'Board' } : null} onBoard={pickBoard} loading={loading} account={me && { name: me.name, menu }} />
      <main class="main">
        {error && <div class="banner bad">{error}</div>}
        {overview && setup && here && <SetupScreen setup={setup} connection={overview.connection} busy={loading} onAgain={() => void read()} onConnected={setConnection} onBoard={pickBoard} />}
        {me && !setup && <BoardPage key={page} page={page} board={board} me={me} tasks={claudestrator} starts={embedded && claudestrator} account={hostHeader ? menu : null} onName={(n) => page === 'board' && setName(n)} onLoading={setLoading} />}
        {me && <Runs />}
      </main>
      {opened && me && <IssueView issueKey={opened} board={board} me={me} onClose={() => setOpened(null)} />}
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
