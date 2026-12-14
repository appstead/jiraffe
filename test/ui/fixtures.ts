// Cards, boards and issues as the server sends them, each with what a test changes of it.
import type { Prefs } from '../../src/shared/prefs';
import type { Board, Card, Connection, Issue, Run } from '../../src/shared/api';

const FILLED: Card['filled'] = { description: true, acceptance: true, estimate: true, components: true, labels: true, assignee: true, priority: true, fixVersions: true, dueDate: true, parent: true };

export function card(key: string, over: Partial<Card> = {}): Card {
  return {
    key, summary: `Summary of ${key}`, type: { name: 'Story', subtask: false }, status: { id: '1', name: 'To Do', category: 'todo' }, priority: 'Medium',
    assignee: { accountId: 'a1', name: 'Ann Lee' }, reporter: { accountId: 'r1', name: 'Rita Reporter' }, labels: [], components: [], estimate: 3, parent: null,
    subtasks: { done: 0, total: 0 }, flagged: false, updated: '2026-12-01T10:00:00Z', created: '2026-11-01T10:00:00Z', text: '', filled: { ...FILLED }, ...over,
  };
}

export function board(cards: Card[], over: Partial<Board> = {}): Board {
  return {
    source: { kind: 'board', id: 7 }, name: 'Team board',
    columns: [
      { name: 'To Do', statuses: [{ id: '1', name: 'To Do', category: 'todo' }] },
      { name: 'In Progress', statuses: [{ id: '3', name: 'In Progress', category: 'progress' }] },
      { name: 'Done', statuses: [{ id: '5', name: 'Done', category: 'done' }] },
    ],
    cards, unmapped: 0, truncated: false, sprints: [], estimate: { field: 'customfield_10016', name: 'Story points' }, acceptanceField: false, at: new Date().toISOString(), ...over,
  };
}

export function issue(key: string, over: Partial<Issue> = {}): Issue {
  return {
    ...card(key), url: `https://acme.atlassian.net/browse/${key}`, project: { key: 'ACME', name: 'Acme' },
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The description of ' }, { type: 'text', text: key, marks: [{ type: 'strong' }] }] }] },
    acceptance: null, fixVersions: [], sprint: 'Sprint 4', dueDate: null, resolution: null, environment: null, subtaskList: [], links: [], attachments: [],
    comments: [{ id: 'c1', author: { accountId: 'r1', name: 'Rita Reporter' }, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First comment' }] }] }, created: '2026-12-01T10:00:00Z', updated: '2026-12-01T10:00:00Z' }],
    history: [], others: [{ id: 'customfield_1', name: 'Team', text: 'Core' }], watchers: 2, edit: { description: 'The description', acceptance: '', acceptanceField: false, lossy: [] }, ...over,
  };
}

export const ME = { accountId: 'me1', name: 'Me Myself' };
export const CONNECTED: Connection = { site: 'https://acme.atlassian.net', email: 'me@example.com', from: 'file', me: ME };

export function run(over: Partial<Run> = {}): Run {
  return { id: 'r1', kind: 'suggest', engine: 'claude', issue: { key: 'ACME-2', summary: 'Summary of ACME-2', url: 'https://acme.atlassian.net/browse/ACME-2' }, mode: 'fill', state: 'proposal', status: '2 changes to review', startedAt: new Date().toISOString(), ...over };
}

/** The picks jiraffe's server keeps, as the overview brings them. */
export function prefs(over: Partial<Prefs> = {}): Prefs {
  return { agent: { model: 'sonnet', effort: 'medium' }, grounded: false, required: [], board: null, scenario: null, ...over };
}
