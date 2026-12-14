import './dom';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { screen } from '@testing-library/preact';

import { board, card, CONNECTED } from './fixtures';
import { fakeServer } from './server';
import { absent } from './view';

// In Claudestrator's frame, but with no claudestrator command found: a card has nothing to start.
history.replaceState(null, '', '/?embed=1&page=board#token=t0k');
localStorage.setItem('jiraffe-prefs', JSON.stringify({ board: 7, required: [] }));
const server = fakeServer({
  overview: () => ({ root: '/ws', version: '0.1.0', tools: { claude: true, claudestrator: null }, connection: CONNECTED }),
  board: () => board([card('ACME-1', { summary: 'Export invoices' })]),
  boards: () => [],
  runs: () => [],
});
await import('../../src/ui/main');
await screen.findByText('Export invoices');

test('embed without claudestrator: a card has no menu, as there is nothing to start', () => {
  absent(document.querySelector('.jcard-menu'), "a card's Claudestrator menu");
  absent(screen.queryByRole('button', { name: 'ACME-1: Claudestrator' }), 'its button');
  assert.equal(server.of('scenarios').length, 0);
});
