// What is left before a page works, step by step: drawn by Claudestrator in its header's place until you begin, by
// jiraffe otherwise, with the step's form in it.
import { useState } from 'preact/hooks';

import type { BoardRef, Connection } from '../shared/api';
import { call, openLink, type Page } from './api';
import { BoardList } from './boards';
import { attempt, Icon } from './components';
import type { Setup, SetupStep } from './host';

export const TOKENS_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens';

/** Both pages need a Jira sign-in, Board a board too. Null: nothing is left. */
export function setupOf({ connection: c, version, page, board }: { connection: Connection; version: string; page: Page; board: number | null }): Setup | null {
  const needsBoard = page === 'board' && board === null;
  if (c.me && !needsBoard) return null;
  const step = (s: SetupStep): SetupStep => s;
  const env = c.from === 'env';
  const signIn = c.me
    ? step({ title: 'Signed in to Atlassian', text: `As ${c.me.name}. The sign-in stays on this machine.`, state: 'done' })
    : env
      ? step({ title: 'Sign in to Atlassian', text: `The credentials in JIRAFFE_SITE, JIRAFFE_EMAIL and JIRAFFE_TOKEN do not work: ${c.error ?? 'Jira refused them'}. Change them there, then start jiraffe again.`, state: 'now', action: { id: 'again', label: 'Check again' } })
      : step({ title: 'Sign in to Atlassian', text: `${c.error ? `${c.error}. ` : ''}With an API token of yours. It stays on this machine, in a file only you can read, and goes nowhere but your site.`, state: 'now', action: { id: 'sign-in', label: 'Sign in' } });
  return {
    title: 'Jira needs one more step',
    text: c.me ? 'Pick a board, and it shows here.' : 'Sign in once, and your board shows here.',
    steps: [
      step({ title: 'jiraffe is installed', text: `Version ${version}`, state: 'done' }),
      ...(c.site ? [step({ title: 'Your site is known', text: `${new URL(c.site).host}${env ? ', from the environment' : ''}`, state: 'done' })] : []),
      signIn,
      ...(page === 'board' ? [c.me ? step({ title: 'Pick a board', text: 'Any board you can see in Jira. You can change it later.', state: 'now', action: { id: 'board', label: 'Pick a board' } }) : step({ title: 'Pick a board', text: 'You choose it after you sign in.', state: 'later' })] : []),
    ],
    actions: c.me || env ? [] : [{ id: 'token', label: 'Create an API token', icon: 'key' }],
  };
}

function ConnectForm({ connection, onConnected }: { connection: Connection; onConnected: (c: Connection) => void }) {
  const [site, setSite] = useState(connection.site ?? '');
  const [email, setEmail] = useState(connection.email ?? '');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    const c = await attempt(() => call('connect', { site, email, token }));
    setBusy(false);
    if (!c) return;
    setToken('');
    onConnected(c);
  };
  return (
    <form class="connect" onSubmit={(e) => void submit(e)}>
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
      <button class="btn primary" type="submit" disabled={busy || !site || !email || !token}>
        {busy ? 'Checking…' : 'Sign in'}
      </button>
    </form>
  );
}

export function SetupScreen({ setup, connection, busy, onAgain, onConnected, onBoard }: { setup: Setup; connection: Connection; busy: boolean; onAgain: () => void; onConnected: (c: Connection) => void; onBoard: (b: BoardRef) => void }) {
  return (
    <section class="setup">
      <h1>{setup.title}</h1>
      <p class="muted">{setup.text}</p>
      <ol>
        {setup.steps.map((s) => (
          <li key={s.title} class={s.state}>
            <Icon name={s.state === 'done' ? 'ready' : 'todo'} size={18} />
            <div class="grow">
              <b>{s.title}</b>
              <span>{s.text}</span>
              {s.action?.id === 'sign-in' && <ConnectForm connection={connection} onConnected={onConnected} />}
              {s.action?.id === 'board' && <BoardList current={null} onPick={onBoard} />}
            </div>
            {s.action?.id === 'again' && (
              <button class="btn primary" disabled={busy} onClick={onAgain}>
                {busy && <span class="spinner" />}
                {s.action.label}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
