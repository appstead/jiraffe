// Jira as the board sees it: columns and cards with what they lack, a card moved by its workflow, fields written so
// that nothing beside what was asked changes.
import assert from 'node:assert/strict';
import test from 'node:test';

import { adfToMarkdown, narrowAdf } from '../src/server/adf.js';
import { ApiError } from '../src/server/errors.js';
import { checkKey, jqlString, MAX_CARDS, parseFields, valueText } from '../src/server/jira.js';
import { doc, FIELDS, fakeJira, issueJson, Status, STATUSES, type Routes } from './fake-jira.js';

const CONFIG = { columnConfig: { columns: [{ name: 'To Do', statuses: [{ id: '1' }] }, { name: 'Doing', statuses: [{ id: '3' }, { id: '4' }] }, { name: 'Done', statuses: [{ id: '5' }] }] }, estimation: { field: { fieldId: 'customfield_10016' } } };

function base(more: Routes = {}): Routes {
  return {
    'GET /rest/api/3/field': () => FIELDS,
    'GET /rest/api/3/status': () => STATUSES,
    'GET /rest/agile/1.0/board/7': () => ({ id: 7, name: 'Team board', type: 'kanban' }),
    'GET /rest/agile/1.0/board/7/configuration': () => CONFIG,
    ...more,
  };
}

test('jira: a kanban board is its columns, its cards in them, and what each card lacks', async () => {
  const { jira, of } = fakeJira(
    base({
      'GET /rest/agile/1.0/board/7/issue': () => ({
        total: 3,
        issues: [
          issueJson('ACME-1', { description: doc('Why.', 'Acceptance criteria', 'it works'), customfield_10016: 3, components: [{ name: 'api' }], assignee: { accountId: 'a1', displayName: 'Ann Lee' }, status: STATUSES[1] }),
          issueJson('ACME-2', { status: STATUSES[3], customfield_10021: [{ value: 'Impediment' }] }),
          issueJson('ACME-3', { status: STATUSES[4] }),
        ],
      }),
    })
  );
  const b = await jira.board({ source: { kind: 'board', id: 7 }, jql: 'priority = High', oldDone: false, refresh: false });
  assert.deepEqual(b.columns.map((c) => [c.name, c.statuses.map((s) => s.name)]), [['To Do', ['To Do']], ['Doing', ['In Progress', 'Review']], ['Done', ['Done']]]);
  assert.deepEqual(b.cards.map((c) => c.key), ['ACME-1', 'ACME-2'], 'a status of no column is hidden, as Jira does');
  assert.equal(b.unmapped, 1);
  const [one, two] = b.cards;
  assert.deepEqual(one?.filled, { description: true, acceptance: true, estimate: true, components: true, labels: false, assignee: true, priority: true, fixVersions: false, dueDate: false, parent: false });
  assert.equal(one?.estimate, 3);
  assert.equal(two?.flagged, true);
  assert.equal(two?.filled.description, false);
  assert.deepEqual(b.estimate, { field: 'customfield_10016', name: 'Story point estimate' });
  const q = of('GET /rest/agile/1.0/board/7/issue')[0]?.query;
  assert.match(q?.['jql'] ?? '', /statusCategory != Done OR updated >= -14d/, 'old done cards stay out by default');
  assert.match(q?.['jql'] ?? '', /AND \(priority = High\)/);
  assert.match(q?.['fields'] ?? '', /customfield_10016/);
});

test('jira: a big board loads its pages at once, up to its cap', async () => {
  const { jira, of } = fakeJira(base({ 'GET /rest/agile/1.0/board/7/issue': (r) => ({ total: 5000, issues: [issueJson(`ACME-${Number(r.query['startAt']) + 1}`)] }) }));
  const b = await jira.board({ source: { kind: 'board', id: 7 }, jql: '', oldDone: true, refresh: false });
  assert.equal(of('GET /rest/agile/1.0/board/7/issue').length, MAX_CARDS / 100);
  assert.equal(b.truncated, true);
});

test('jira: a scrum board shows its active sprint, and nothing when none runs', async () => {
  const scrum = (sprints: unknown[]): Routes => base({ 'GET /rest/agile/1.0/board/7': () => ({ id: 7, name: 'Sprints', type: 'scrum' }), 'GET /rest/agile/1.0/board/7/sprint': () => ({ values: sprints }), 'GET /rest/agile/1.0/board/7/issue': () => ({ total: 1, issues: [issueJson('ACME-9')] }) });
  const idle = fakeJira(scrum([]));
  const none = await idle.jira.board({ source: { kind: 'board', id: 7 }, jql: '', oldDone: false, refresh: false });
  assert.deepEqual([none.cards.length, none.sprints], [0, []]);
  assert.equal(idle.of('GET /rest/agile/1.0/board/7/issue').length, 0);
  const busy = fakeJira(scrum([{ name: 'Sprint 4' }]));
  const b = await busy.jira.board({ source: { kind: 'board', id: 7 }, jql: '', oldDone: false, refresh: false });
  assert.deepEqual(b.sprints, ['Sprint 4']);
  assert.match(busy.of('GET /rest/agile/1.0/board/7/issue')[0]?.query['jql'] ?? '', /sprint in openSprints\(\)/);
});

test('jira: my work is grouped by status category, across projects', async () => {
  const { jira, of } = fakeJira(base({ 'POST /rest/api/3/search/jql': () => ({ issues: [issueJson('X-1', { status: STATUSES[3] })], isLast: true }) }));
  const b = await jira.board({ source: { kind: 'mine' }, jql: '', oldDone: false, refresh: false });
  assert.deepEqual(b.columns.map((c) => c.name), ['To Do', 'In Progress', 'Done']);
  assert.deepEqual(b.cards.map((c) => c.key), ['X-1']);
  assert.match(String((of('POST /rest/api/3/search/jql')[0]?.body as { jql: string }).jql), /^assignee = currentUser\(\)/);
});

test('jira: a card dropped on a column takes the first transition into one of its statuses', async () => {
  const { jira, of } = fakeJira({
    'GET /rest/api/3/issue/ACME-1/transitions': () => ({ transitions: [{ id: '11', name: 'Start', to: STATUSES[1] }, { id: '21', name: 'To review', to: STATUSES[2] }] }),
    'POST /rest/api/3/issue/ACME-1/transitions': () => new Status(204, undefined),
  });
  const s = await jira.move('ACME-1', ['4', '3']);
  assert.equal(s.name, 'Review');
  assert.deepEqual(of('POST /rest/api/3/issue/ACME-1/transitions')[0]?.body, { transition: { id: '21' } });
  await assert.rejects(jira.move('ACME-1', ['5']), (e: unknown) => e instanceof ApiError && e.code === 'no_transition');
});

const editmeta = (fields: string[]): unknown => ({ fields: Object.fromEntries(fields.map((f) => [f, { allowedValues: [] }])) });

test('jira: fields go in one write; criteria become a description section on a site without their field', async () => {
  const { jira, of } = fakeJira({
    'GET /rest/api/3/field': () => FIELDS,
    'GET /rest/api/3/issue/ACME-1/editmeta': () => editmeta(['summary', 'description', 'labels', 'customfield_10016']),
    'GET /rest/api/3/issue/ACME-1': () => issueJson('ACME-1', { description: doc('Old context.', 'Acceptance criteria:', 'old criterion') }),
    'PUT /rest/api/3/issue/ACME-1': () => new Status(204, undefined),
    'PUT /rest/api/3/issue/ACME-1/assignee': () => new Status(204, undefined),
  });
  const out = await jira.update('ACME-1', [{ field: 'acceptance', markdown: '- new criterion' }, { field: 'labels', value: ['needs review', 'api'] }, { field: 'estimate', value: 5 }, { field: 'assignee', accountId: 'a1' }]);
  assert.ok(out.every((o) => o.ok), JSON.stringify(out));
  const fields = (of('PUT /rest/api/3/issue/ACME-1')[0]?.body as { fields: Record<string, unknown> }).fields;
  assert.deepEqual(fields['labels'], ['needs-review', 'api'], 'Jira takes no spaces in a label');
  assert.equal(fields['customfield_10016'], 5);
  assert.equal(adfToMarkdown(narrowAdf(fields['description'])), 'Old context.\n\n## Acceptance criteria\n\n- new criterion', 'the old section is replaced, the context kept');
  assert.deepEqual(of('PUT /rest/api/3/issue/ACME-1/assignee')[0]?.body, { accountId: 'a1' });
});

test('jira: a new description keeps the criteria section it did not rewrite', async () => {
  const { jira, of } = fakeJira({
    'GET /rest/api/3/field': () => FIELDS,
    'GET /rest/api/3/issue/ACME-1/editmeta': () => editmeta(['description']),
    'GET /rest/api/3/issue/ACME-1': () => issueJson('ACME-1', { description: doc('Old.', 'Acceptance criteria', 'keep this') }),
    'PUT /rest/api/3/issue/ACME-1': () => new Status(204, undefined),
  });
  await jira.update('ACME-1', [{ field: 'description', markdown: 'New context.' }]);
  const fields = (of('PUT /rest/api/3/issue/ACME-1')[0]?.body as { fields: Record<string, unknown> }).fields;
  assert.equal(adfToMarkdown(narrowAdf(fields['description'])), 'New context.\n\nAcceptance criteria\n\nkeep this');
});

test('jira: an estimate off the edit screen goes through the board; a refused part never hides the others', async () => {
  const { jira, of } = fakeJira({
    'GET /rest/api/3/field': () => FIELDS,
    'GET /rest/agile/1.0/board/7/configuration': () => CONFIG,
    'GET /rest/api/3/issue/ACME-1/editmeta': () => editmeta(['summary']),
    'PUT /rest/api/3/issue/ACME-1': () => new Status(400, { errors: { summary: 'too long' } }),
    'PUT /rest/agile/1.0/issue/ACME-1/estimation': () => ({ value: '8' }),
  });
  const out = await jira.update('ACME-1', [{ field: 'summary', value: 'x' }, { field: 'estimate', value: 8 }], 7);
  assert.deepEqual(out.map((o) => [o.what, o.ok]), [['summary', false], ['estimate', true]]);
  const est = of('PUT /rest/agile/1.0/issue/ACME-1/estimation')[0];
  assert.deepEqual([est?.query['boardId'], est?.body], ['7', { value: '8' }]);
});

test('jira: sub-tasks are created one by one under the issue, never under a sub-task', async () => {
  let n = 0;
  const { jira, of } = fakeJira({
    'GET /rest/api/3/issue/ACME-1': () => issueJson('ACME-1'),
    'GET /rest/api/3/issue/createmeta/ACME/issuetypes': () => ({ issueTypes: [{ id: '10', name: 'Story', subtask: false }, { id: '12', name: 'Sub-task', subtask: true }] }),
    'POST /rest/api/3/issue': () => (++n === 2 ? new Status(400, { errorMessages: ['no'] }) : { key: `ACME-${100 + n}` }),
    'GET /rest/api/3/issue/ACME-2': () => issueJson('ACME-2', { issuetype: { name: 'Sub-task', subtask: true } }),
  });
  const out = await jira.createSubtasks('ACME-1', [{ summary: 'A', description: 'do a' }, { summary: 'B', description: '' }, { summary: 'C', description: '' }]);
  assert.deepEqual(out.map((o) => o.ok), [true, false, true]);
  const first = of('POST /rest/api/3/issue')[0]?.body as { fields: Record<string, unknown> };
  assert.deepEqual([first.fields['parent'], first.fields['issuetype'], first.fields['project']], [{ key: 'ACME-1' }, { id: '12' }, { key: 'ACME' }]);
  assert.equal((await jira.createSubtasks('ACME-2', [{ summary: 'x', description: '' }]))[0]?.ok, false);
});

test('jira: an issue has every field, the unnamed ones in words, and its text ready for the editor', async () => {
  const { jira } = fakeJira({
    'GET /rest/api/3/field': () => FIELDS,
    'GET /rest/api/3/issue/ACME-1': () => ({
      ...(issueJson('ACME-1', { description: doc('Text.'), customfield_10050: { value: 'Core', child: { value: 'API' } }, customfield_10020: [{ name: 'Sprint 3', state: 'active' }], comment: { total: 1, comments: [{ id: '5', author: { accountId: 'a', displayName: 'Ann' }, body: doc('hi'), created: 'c', updated: 'c' }] }, issuelinks: [{ type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'ACME-7', fields: { summary: 'Other', status: STATUSES[0] } } }] }) as object),
      changelog: { histories: [{ author: { accountId: 'a', displayName: 'Ann' }, created: '2026-01-01', items: [{ field: 'status', fromString: 'To Do', toString: 'Done' }] }] },
    }),
  });
  const i = await jira.issue('ACME-1');
  assert.equal(i.url, 'https://acme.atlassian.net/browse/ACME-1');
  assert.equal(i.sprint, 'Sprint 3');
  assert.deepEqual(i.others.map((o) => [o.name, o.text]), [['Team', 'Core → API']]);
  assert.deepEqual(i.links, [{ relation: 'is blocked by', key: 'ACME-7', summary: 'Other', status: { id: '1', name: 'To Do', category: 'todo' } }]);
  assert.equal(i.comments[0]?.author?.name, 'Ann');
  assert.deepEqual(i.history[0]?.items, [{ field: 'status', from: 'To Do', to: 'Done' }]);
  assert.deepEqual(i.edit, { description: 'Text.', acceptance: '', acceptanceField: false, lossy: [] });
});

test('jira: keys, JQL values and field names are taken only as they are', () => {
  assert.equal(checkKey('MY_PROJ-12'), 'MY_PROJ-12');
  for (const bad of ['acme-1', 'ACME-1 OR 1=1', '../ACME-1', 'ACME']) assert.throws(() => checkKey(bad), ApiError);
  assert.equal(jqlString('a "b" \\ c'), '"a \\"b\\" \\\\ c"');
  assert.equal(parseFields([{ id: 'customfield_1', name: 'Story Points' }, { id: 'customfield_2', name: 'Story point estimate' }]).estimate, 'customfield_1', 'the company-managed one wins');
  assert.equal(parseFields([{ id: 'customfield_9', name: 'Acceptance Criteria', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea' } }]).acceptance?.rich, true);
  assert.equal(valueText({ self: 'https://x', originalEstimate: '2h' }), 'originalEstimate: 2h');
  assert.equal(valueText('{"json":"blob"}'), '');
});
