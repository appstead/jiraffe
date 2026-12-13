// A Jira site in memory: `fetch` answers each route a test gives and keeps every request, so nothing reaches a real
// site. A route is "METHOD /path"; its handler gets the query and the parsed body.
import type { Fetch, FetchResponse } from '../src/server/jira-http.js';
import { JiraHttp } from '../src/server/jira-http.js';
import { Jira } from '../src/server/jira.js';

export interface Req {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string>;
}

export type Answer = unknown | { status: number; json?: unknown; headers?: Record<string, string> };
export type Routes = Record<string, (r: Req) => Answer | Promise<Answer>>;

export class Status {
  constructor(
    readonly status: number,
    readonly json?: unknown,
    readonly headers: Record<string, string> = {}
  ) {}
}

export function fakeFetch(routes: Routes): { fetch: Fetch; calls: Req[]; of: (route: string) => Req[] } {
  const calls: Req[] = [];
  const fetch: Fetch = async (url, init): Promise<FetchResponse> => {
    const u = new URL(url);
    const req: Req = { method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: init.body ? (JSON.parse(init.body) as unknown) : undefined, headers: init.headers };
    calls.push(req);
    const route = routes[`${init.method} ${u.pathname}`];
    const answer = route ? await route(req) : new Status(404, { errorMessages: [`no route ${init.method} ${u.pathname}`] });
    const s = answer instanceof Status ? answer : new Status(200, answer);
    return { status: s.status, headers: { get: (n) => s.headers[n.toLowerCase()] ?? null }, text: async () => (s.json === undefined ? '' : JSON.stringify(s.json)) };
  };
  return { fetch, calls, of: (route) => calls.filter((c) => `${c.method} ${c.path}` === route) };
}

export const CREDS = { site: 'https://acme.atlassian.net', email: 'me@example.com', token: 'tok-secret-123' };

export function fakeJira(routes: Routes): { jira: Jira; calls: Req[]; of: (route: string) => Req[] } {
  const f = fakeFetch(routes);
  return { jira: new Jira(new JiraHttp({ creds: CREDS, fetch: f.fetch, sleep: async () => undefined })), calls: f.calls, of: f.of };
}

export const doc = (...paragraphs: string[]): unknown => ({ type: 'doc', version: 1, content: paragraphs.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

export const STATUSES = [
  { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
  { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
  { id: '4', name: 'Review', statusCategory: { key: 'indeterminate' } },
  { id: '5', name: 'Done', statusCategory: { key: 'done' } },
  { id: '9', name: 'Parked', statusCategory: { key: 'new' } },
];

export const FIELDS = [
  { id: 'summary', name: 'Summary', schema: { type: 'string' } },
  { id: 'customfield_10016', name: 'Story point estimate', schema: { type: 'number', custom: 'com.pyxis.greenhopper.jira:jsw-story-points' } },
  { id: 'customfield_10020', name: 'Sprint', schema: { type: 'array', custom: 'com.pyxis.greenhopper.jira:gh-sprint' } },
  { id: 'customfield_10021', name: 'Flagged', schema: { type: 'array' } },
  { id: 'customfield_10050', name: 'Team', schema: { type: 'option' } },
];

export function issueJson(key: string, f: Record<string, unknown> = {}): unknown {
  return {
    key,
    fields: {
      summary: `Summary of ${key}`,
      status: STATUSES[0],
      issuetype: { name: 'Story', subtask: false },
      priority: { name: 'Medium' },
      assignee: null,
      reporter: { accountId: 'r1', displayName: 'Rita Reporter' },
      labels: [],
      components: [],
      updated: '2026-12-01T10:00:00.000+0000',
      created: '2026-11-01T10:00:00.000+0000',
      description: null,
      subtasks: [],
      fixVersions: [],
      duedate: null,
      project: { key: 'ACME', name: 'Acme' },
      ...f,
    },
  };
}
