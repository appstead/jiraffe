// The page's requests are narrowed before any module sees them, and an agent's changes reach Jira only confirmed.
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Account } from '../src/server/account.js';
import type { Agents } from '../src/server/agents.js';
import { fieldEdits, handlers } from '../src/server/api.js';
import { ApiError } from '../src/server/errors.js';

function deps(over: { agents?: Partial<Agents>; account?: Partial<Account> } = {}) {
  const seen: string[] = [];
  const agents = { apply: async () => (seen.push('apply'), { run: {} as never, outcomes: [] }), suggest: async (r: unknown) => (seen.push(JSON.stringify(r)), {} as never), ...over.agents } as unknown as Agents;
  const account = { disconnect: async () => (seen.push('disconnect'), { site: null, email: null, from: null, me: null }), ...over.account } as unknown as Account;
  return { h: handlers({ root: '/ws', version: '1', account, agents, tools: async () => ({ claude: true, claudestrator: null }) }), seen };
}

const refused = (code: string) => (e: unknown) => e instanceof ApiError && e.code === code;

test('api: applying an agent\'s changes and disconnecting need the page\'s confirmation', async () => {
  const { h, seen } = deps();
  await assert.rejects(h.applyRun({ id: 'r1', changes: [] }), refused('needs_confirmation'));
  await assert.rejects(h.disconnect({}), refused('needs_confirmation'));
  assert.deepEqual(seen, []);
  await h.applyRun({ id: 'r1', changes: [], confirmed: true });
  await h.disconnect({ confirmed: true });
  assert.deepEqual(seen, ['apply', 'disconnect']);
});

test('api: a suggestion request is narrowed: its key, mode, checks, model and board', async () => {
  const { h, seen } = deps();
  const ok = { key: 'ACME-1', mode: 'fill', fields: ['estimate'], instruction: '', grounded: true, board: 7, options: { model: 'sonnet', effort: 'low' } };
  await h.suggest(ok);
  assert.deepEqual(JSON.parse(seen[0]!), ok);
  for (const bad of [{ ...ok, key: 'acme 1' }, { ...ok, mode: 'delete' }, { ...ok, fields: ['secrets'] }, { ...ok, board: -1 }, { ...ok, options: { model: 'sonnet', effort: 'huge' } }]) {
    await assert.rejects(h.suggest(bad), (e: unknown) => e instanceof ApiError && ['bad_params', 'bad_key'].includes(e.code), JSON.stringify(bad));
  }
});

test('api: field edits take only known fields with values of their kind', () => {
  assert.deepEqual(fieldEdits([{ field: 'summary', value: 'One\nTwo' }, { field: 'dueDate', value: null }, { field: 'assignee', accountId: '5b10:abc-1' }]), [{ field: 'summary', value: 'One' }, { field: 'dueDate', value: null }, { field: 'assignee', accountId: '5b10:abc-1' }]);
  for (const bad of [[], [{ field: 'reporter', value: 'x' }], [{ field: 'estimate', value: -1 }], [{ field: 'dueDate', value: '12/01/2026' }], [{ field: 'labels', value: [''] }], [{ field: 'assignee', accountId: 'a b' }]]) {
    assert.throws(() => fieldEdits(bad), ApiError, JSON.stringify(bad));
  }
});
