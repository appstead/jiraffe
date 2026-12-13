// The board's filters: by person, status, type, text in the title or description, and cards that lack something.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { active, filterCards, NO_FILTERS, peopleOf } from '../../src/ui/filter';
import { card } from './fixtures';

const cards = [
  card('ACME-1', { summary: 'Export invoices', text: 'as CSV for accounting' }),
  card('ACME-2', { assignee: null, reporter: { accountId: 'me', name: 'Me' }, status: { id: '3', name: 'In Progress', category: 'progress' }, filled: { ...card('x').filled, estimate: false } }),
  card('ACME-3', { type: { name: 'Bug', subtask: false }, labels: ['payments'], assignee: { accountId: 'me', name: 'Me' } }),
];
const keys = (f: Partial<typeof NO_FILTERS>, required = ['estimate' as const]): string[] => filterCards(cards, { ...NO_FILTERS, ...f }, { required, me: 'me' }).map((c) => c.key);

test('filter: every word of the text must be in the key, title, description or labels', () => {
  assert.deepEqual(keys({ text: 'csv EXPORT' }), ['ACME-1']);
  assert.deepEqual(keys({ text: 'payments' }), ['ACME-3']);
  assert.deepEqual(keys({ text: 'acme-2' }), ['ACME-2']);
  assert.deepEqual(keys({ text: 'csv nothing' }), []);
});

test('filter: assignee (me, unassigned, anyone), reporter, status, type and incomplete', () => {
  assert.deepEqual(keys({ assignee: 'none' }), ['ACME-2']);
  assert.deepEqual(keys({ assignee: 'me' }), ['ACME-3']);
  assert.deepEqual(keys({ assignee: 'a1' }), ['ACME-1']);
  assert.deepEqual(keys({ reporter: 'me' }), ['ACME-2']);
  assert.deepEqual(keys({ statuses: ['3'] }), ['ACME-2']);
  assert.deepEqual(keys({ type: 'Bug' }), ['ACME-3']);
  assert.deepEqual(keys({ incomplete: true }), ['ACME-2']);
  assert.deepEqual(keys({ incomplete: true }, []), [], 'nothing required, nothing incomplete');
  assert.equal(active(NO_FILTERS), false);
  assert.deepEqual(peopleOf(cards, (c) => c.assignee).map((p) => p.name), ['Ann Lee', 'Me']);
});
