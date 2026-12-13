// Jira as jiraffe uses it: boards and their columns, cards, an issue with everything it has, what may be set on it,
// and the writes (fields, transitions, comments, sub-tasks). What Jira answers is narrowed here, field by field.
import { DEFAULT_REQUIRED } from '../shared/agents.js';
import type { Adf, Attachment, Board, BoardRef, Card, Change, Check, Column, Comment, FieldEdit, Issue, IssueLink, IssueMeta, OtherField, Outcome, Person, Source, Status, StatusCategory } from '../shared/api.js';
import { adfToText, appendBlocks, hasAcceptanceSection, lossyNodes, markdownToAdf, narrowAdf, richOf } from './adf.js';
import { acceptanceMarkdown, descriptionMarkdown, sectionBlocks, withoutSection } from './issue-text.js';
import { ApiError } from './errors.js';
import type { JiraHttp } from './jira-http.js';
import { arr, num, obj, str } from './narrow.js';

/** At most this many cards on a board: Jira's own board stops being useful long before. */
export const MAX_CARDS = 1000;
const PAGE = 100;
/** How much of a description the text filter searches. */
const TEXT_KEEP = 3000;
/** How long the site's fields and statuses are kept before they are read again. */
const META_MS = 10 * 60_000;

const JIRA_KEY = /^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/;

export function checkKey(key: string): string {
  if (!JIRA_KEY.test(key)) throw new ApiError('bad_key', `${key.slice(0, 40)} is not an issue key`);
  return key;
}

/** The site's fields jiraffe has a place for, found by their names (their ids differ from site to site). */
export interface SiteFields {
  names: ReadonlyMap<string, string>;
  /** Story points, by the names Jira gives it on company- and team-managed projects. */
  estimate: string | null;
  acceptance: { id: string; rich: boolean } | null;
  sprint: string | null;
  flagged: string | null;
}

export function parseFields(json: unknown): SiteFields {
  const names = new Map<string, string>();
  let estimate: string | null = null;
  let estimateRank = 0;
  let acceptance: SiteFields['acceptance'] = null;
  let sprint: string | null = null;
  let flagged: string | null = null;
  for (const f of arr(json)) {
    const o = obj(f);
    const id = str(o['id']);
    const name = str(o['name']);
    if (!id || !name) continue;
    names.set(id, name);
    const custom = str(obj(o['schema'])['custom']);
    const lower = name.toLowerCase();
    const rank = lower === 'story points' ? 3 : lower === 'story point estimate' ? 2 : /^story ?points?$/.test(lower) ? 1 : 0;
    if (rank > estimateRank) {
      estimate = id;
      estimateRank = rank;
    }
    if (!acceptance && /^(acceptance criteria|acceptance criterion|критерії приймання)$/i.test(name)) acceptance = { id, rich: custom.endsWith(':textarea') || str(obj(o['schema'])['type']) === 'doc' };
    if (!sprint && custom.endsWith(':gh-sprint')) sprint = id;
    if (!flagged && lower === 'flagged') flagged = id;
  }
  return { names, estimate, acceptance, sprint, flagged };
}

const CATEGORY: Readonly<Record<string, StatusCategory>> = { new: 'todo', indeterminate: 'progress', done: 'done' };

export function parseStatus(v: unknown): Status | null {
  const o = obj(v);
  const id = str(o['id']);
  if (!id) return null;
  return { id, name: str(o['name']) || id, category: CATEGORY[str(obj(o['statusCategory'])['key'])] ?? 'todo' };
}

export function parsePerson(v: unknown): Person | null {
  const o = obj(v);
  const accountId = str(o['accountId']);
  return accountId ? { accountId, name: str(o['displayName']) || 'Someone' } : null;
}

const names = (v: unknown, key = 'name'): string[] => arr(v).map((x) => str(obj(x)[key])).filter(Boolean);

/** An estimate as a number of points; the original time estimate (seconds) as hours. */
function estimateOf(fields: Record<string, unknown>, field: string | null): number | null {
  if (!field) return null;
  const v = num(fields[field]);
  return v === null ? null : field === 'timeoriginalestimate' ? Math.round((v / 3600) * 10) / 10 : v;
}

export interface CardContext {
  site: SiteFields;
  /** The board's estimate field, else the site's story points. */
  estimate: string | null;
}

export function cardFields(ctx: CardContext): string[] {
  return ['summary', 'status', 'issuetype', 'priority', 'assignee', 'reporter', 'labels', 'components', 'parent', 'updated', 'created', 'description', 'subtasks', 'fixVersions', 'duedate', ...[ctx.estimate, ctx.site.acceptance?.id, ctx.site.flagged].filter((x): x is string => Boolean(x))];
}

export function parseCard(raw: unknown, ctx: CardContext): Card | null {
  const o = obj(raw);
  const key = str(o['key']);
  const f = obj(o['fields']);
  const status = parseStatus(f['status']);
  if (!key || !status) return null;
  const description = narrowAdf(f['description']);
  const acceptance = ctx.site.acceptance ? richOf(f[ctx.site.acceptance.id]) : null;
  const type = obj(f['issuetype']);
  const parent = obj(f['parent']);
  const subtasks = arr(f['subtasks']);
  const estimate = estimateOf(f, ctx.estimate);
  const card: Card = {
    key,
    summary: str(f['summary']),
    type: { name: str(type['name']) || 'Issue', subtask: type['subtask'] === true },
    status,
    priority: str(obj(f['priority'])['name']) || null,
    assignee: parsePerson(f['assignee']),
    reporter: parsePerson(f['reporter']),
    labels: arr(f['labels']).map(str).filter(Boolean),
    components: names(f['components']),
    estimate,
    parent: str(parent['key']) ? { key: str(parent['key']), summary: str(obj(parent['fields'])['summary']) } : null,
    subtasks: { done: subtasks.filter((s) => parseStatus(obj(obj(s)['fields'])['status'])?.category === 'done').length, total: subtasks.length },
    flagged: ctx.site.flagged ? arr(f[ctx.site.flagged]).length > 0 : false,
    updated: str(f['updated']),
    created: str(f['created']),
    text: description ? adfToText(description).replace(/\s+/g, ' ').trim().slice(0, TEXT_KEEP) : '',
    filled: {
      description: Boolean(description && adfToText(description).trim()),
      acceptance: ctx.site.acceptance ? acceptance !== null : hasAcceptanceSection(description),
      estimate: estimate !== null,
      components: arr(f['components']).length > 0,
      labels: arr(f['labels']).length > 0,
      assignee: Boolean(f['assignee']),
      priority: Boolean(f['priority']),
      fixVersions: arr(f['fixVersions']).length > 0,
      dueDate: Boolean(str(f['duedate'])),
      parent: Boolean(str(parent['key'])),
    },
  };
  return card;
}

export function parseBoards(json: unknown): BoardRef[] {
  return arr(obj(json)['values']).flatMap((b): BoardRef[] => {
    const o = obj(b);
    const id = num(o['id']);
    if (id === null) return [];
    const loc = obj(o['location']);
    const type = str(o['type']);
    const key = str(loc['projectKey']);
    return [{ id, name: str(o['name']) || `Board ${id}`, type: type === 'scrum' || type === 'kanban' ? type : 'simple', project: key ? { key, name: str(loc['projectName']) || str(loc['displayName']) || key } : null }];
  });
}

/** A board's columns with their statuses' names; a column of no status is one Jira shows empty, kept so. */
export function parseColumns(config: unknown, statuses: ReadonlyMap<string, Status>): { columns: Column[]; estimate: string | null } {
  const c = obj(config);
  const columns = arr(obj(c['columnConfig'])['columns']).map((col) => {
    const o = obj(col);
    return { name: str(o['name']) || 'Column', statuses: arr(o['statuses']).flatMap((s) => statuses.get(str(obj(s)['id'])) ?? []) };
  });
  const estimate = str(obj(obj(c['estimation'])['field'])['fieldId']) || null;
  return { columns, estimate };
}

/** For your issues across projects: a column per status category, as Jira's own groups them. */
export function categoryColumns(statuses: ReadonlyMap<string, Status>): Column[] {
  const all = [...statuses.values()];
  return [
    { name: 'To Do', statuses: all.filter((s) => s.category === 'todo') },
    { name: 'In Progress', statuses: all.filter((s) => s.category === 'progress') },
    { name: 'Done', statuses: all.filter((s) => s.category === 'done') },
  ];
}

const HIDDEN = new Set(['summary', 'description', 'status', 'issuetype', 'priority', 'assignee', 'reporter', 'labels', 'components', 'parent', 'updated', 'created', 'subtasks', 'fixVersions', 'duedate', 'comment', 'attachment', 'issuelinks', 'project', 'resolution', 'environment', 'watches', 'votes', 'lastViewed', 'statuscategorychangedate', 'statusCategory', 'worklog', 'aggregateprogress', 'aggregatetimeestimate', 'aggregatetimeoriginalestimate', 'aggregatetimespent', 'progress', 'workratio', 'thumbnail', 'issuerestriction', 'timeestimate', 'timespent', 'security', 'issuekey']);
const NOISE = /^(rank|development|\[chart\].*|vulnerability|team \(deprecated\))$/i;

/** A value of any field in words: names, versions, options, users, documents; '' for what has none. */
export function valueText(v: unknown, depth = 0): string {
  if (depth > 4 || v === null || v === undefined) return '';
  if (typeof v === 'string') return v.startsWith('{') ? '' : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map((x) => valueText(x, depth + 1)).filter(Boolean).join(', ');
  const o = obj(v);
  if (str(o['type']) === 'doc') {
    const doc = narrowAdf(o);
    return doc ? adfToText(doc).trim() : '';
  }
  for (const k of ['displayName', 'name', 'value', 'key']) {
    if (typeof o[k] === 'string' && o[k]) {
      const child = valueText(o['child'], depth + 1);
      return child ? `${String(o[k])} → ${child}` : String(o[k]);
    }
  }
  return Object.entries(o)
    .filter(([k, x]) => typeof x === 'string' && x && !k.toLowerCase().includes('self') && !/seconds$/i.test(k))
    .map(([k, x]) => `${k}: ${String(x)}`)
    .join(', ');
}

function linksOf(v: unknown): IssueLink[] {
  return arr(v).flatMap((l): IssueLink[] => {
    const o = obj(l);
    const t = obj(o['type']);
    const out = obj(o['outwardIssue']);
    const inw = obj(o['inwardIssue']);
    const other = str(out['key']) ? out : inw;
    const key = str(other['key']);
    if (!key) return [];
    const of = obj(other['fields']);
    return [{ relation: str(str(out['key']) ? t['outward'] : t['inward']) || 'relates to', key, summary: str(of['summary']), status: parseStatus(of['status']) }];
  });
}

function commentOf(v: unknown): Comment | null {
  const o = obj(v);
  const id = str(o['id']);
  if (!id) return null;
  return { id, author: parsePerson(o['author']), body: richOf(o['body']) ?? { type: 'doc', content: [] }, created: str(o['created']), updated: str(o['updated']) };
}

function historyOf(v: unknown): Change[] {
  return arr(obj(v)['histories'])
    .map((h) => {
      const o = obj(h);
      return {
        author: parsePerson(o['author']),
        created: str(o['created']),
        items: arr(o['items']).map((i) => {
          const it = obj(i);
          return { field: str(it['field']), from: str(it['fromString']) || '', to: str(it['toString']) || '' };
        }),
      };
    })
    .sort((a, b) => b.created.localeCompare(a.created));
}

export function parseIssue(raw: unknown, ctx: CardContext & { url: string }): Issue {
  const card = parseCard(raw, ctx);
  if (!card) throw new Error('Jira answered with an issue without a key or status');
  const f = obj(obj(raw)['fields']);
  const project = obj(f['project']);
  const known = new Set([ctx.estimate, ctx.site.acceptance?.id, ctx.site.sprint, ctx.site.flagged].filter(Boolean));
  const others: OtherField[] = Object.entries(f).flatMap(([id, v]): OtherField[] => {
    if (HIDDEN.has(id) || known.has(id)) return [];
    const name = ctx.site.names.get(id) ?? id;
    if (NOISE.test(name)) return [];
    const text = valueText(v).trim();
    return text ? [{ id, name, text: text.slice(0, 2000) }] : [];
  });
  others.sort((a, b) => a.name.localeCompare(b.name));
  const sprints = ctx.site.sprint ? arr(f[ctx.site.sprint]).map((s) => obj(s)) : [];
  const sprint = sprints.find((s) => str(s['state']) === 'active') ?? sprints[sprints.length - 1];
  return {
    ...card,
    url: ctx.url,
    project: { key: str(project['key']), name: str(project['name']) },
    description: narrowAdf(f['description']),
    acceptance: ctx.site.acceptance ? richOf(f[ctx.site.acceptance.id]) : null,
    fixVersions: names(f['fixVersions']),
    sprint: sprint ? str(sprint['name']) || null : null,
    dueDate: str(f['duedate']) || null,
    resolution: str(obj(f['resolution'])['name']) || null,
    environment: richOf(f['environment']),
    subtaskList: arr(f['subtasks']).map((s) => {
      const o = obj(s);
      const sf = obj(o['fields']);
      return { key: str(o['key']), summary: str(sf['summary']), status: parseStatus(sf['status']), type: str(obj(sf['issuetype'])['name']) };
    }),
    links: linksOf(f['issuelinks']),
    attachments: arr(f['attachment']).flatMap((a): Attachment[] => {
      const o = obj(a);
      const id = str(o['id']);
      return id ? [{ id, filename: str(o['filename']), size: num(o['size']) ?? 0, mimeType: str(o['mimeType']), author: parsePerson(o['author']), created: str(o['created']) }] : [];
    }),
    comments: arr(obj(f['comment'])['comments']).flatMap((c) => commentOf(c) ?? []),
    history: historyOf(obj(raw)['changelog']),
    others,
    watchers: num(obj(f['watches'])['watchCount']) ?? 0,
    edit: { description: '', acceptance: '', acceptanceField: false, lossy: [] },
  };
}

export function parseTransitions(json: unknown): IssueMeta['transitions'] {
  return arr(obj(json)['transitions']).flatMap((t) => {
    const o = obj(t);
    const to = parseStatus(o['to']);
    const id = str(o['id']);
    return id && to ? [{ id, name: str(o['name']) || to.name, to }] : [];
  });
}

export function parseEditMeta(json: unknown, ctx: CardContext): Omit<IssueMeta, 'transitions'> {
  const fields = obj(obj(json)['fields']);
  const has = (id: string | null | undefined): boolean => Boolean(id && fields[id]);
  const allowed = (id: string): unknown[] => arr(obj(fields[id])['allowedValues']);
  return {
    editable: {
      summary: has('summary'),
      description: has('description'),
      acceptance: has(ctx.site.acceptance?.id) || has('description'),
      estimate: has(ctx.estimate) || ctx.estimate !== null,
      labels: has('labels'),
      components: has('components'),
      priority: has('priority'),
      fixVersions: has('fixVersions'),
      dueDate: has('duedate'),
      assignee: true,
    },
    components: names(allowed('components')),
    priorities: names(allowed('priority')),
    versions: allowed('fixVersions').filter((v) => obj(v)['archived'] !== true).map((v) => str(obj(v)['name'])).filter(Boolean),
  };
}

/** JQL's own quoting for a value: a person's text never ends the string it is put in. */
export function jqlString(v: string): string {
  return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export interface Me {
  person: Person;
}

/** Labels Jira takes: no spaces, at most 255 characters. */
const label = (l: string): string => l.trim().replace(/\s+/g, '-').slice(0, 255);

export class Jira {
  readonly #http: JiraHttp;
  #fields: { at: number; value: Promise<SiteFields> } | null = null;
  #statuses: { at: number; value: Promise<Map<string, Status>> } | null = null;
  readonly #now: () => number;

  constructor(http: JiraHttp, now: () => number = Date.now) {
    this.#http = http;
    this.#now = now;
  }

  get site(): string {
    return this.#http.site;
  }

  url(key: string): string {
    return `${this.#http.site}/browse/${key}`;
  }

  async me(): Promise<Person> {
    const p = parsePerson(await this.#http.get('/rest/api/3/myself'));
    if (!p) throw new ApiError('jira_auth', 'Jira did not say who the token belongs to');
    return p;
  }

  fields(refresh = false): Promise<SiteFields> {
    if (refresh || !this.#fields || this.#now() - this.#fields.at > META_MS) {
      const value = this.#http.get('/rest/api/3/field').then(parseFields);
      value.catch(() => (this.#fields = null));
      this.#fields = { at: this.#now(), value };
    }
    return this.#fields.value;
  }

  statuses(refresh = false): Promise<Map<string, Status>> {
    if (refresh || !this.#statuses || this.#now() - this.#statuses.at > META_MS) {
      const value = this.#http.get('/rest/api/3/status').then((json) => new Map(arr(json).flatMap((s) => (parseStatus(s) ? [[parseStatus(s)!.id, parseStatus(s)!] as const] : []))));
      value.catch(() => (this.#statuses = null));
      this.#statuses = { at: this.#now(), value };
    }
    return this.#statuses.value;
  }

  async boards(query: string): Promise<BoardRef[]> {
    const q = query.trim().slice(0, 100);
    return parseBoards(await this.#http.get('/rest/agile/1.0/board', { maxResults: 50, ...(q && { name: q }) }));
  }

  /** The board's estimate field, else the site's story points: what a card's estimate is read from and written to. */
  async estimateField(boardId: number | null): Promise<string | null> {
    const site = await this.fields();
    if (boardId === null) return site.estimate;
    const config = await this.#http.get(`/rest/agile/1.0/board/${boardId}/configuration`);
    return parseColumns(config, new Map()).estimate ?? site.estimate;
  }

  async board({ source, jql, oldDone, refresh }: { source: Source; jql: string; oldDone: boolean; refresh: boolean }): Promise<Board> {
    const [site, statuses] = await Promise.all([this.fields(refresh), this.statuses(refresh)]);
    const extra = jql.trim() ? ` AND (${jql.trim()})` : '';
    const recent = oldDone ? '' : ' AND (statusCategory != Done OR updated >= -14d)';
    if (source.kind === 'mine') {
      const ctx: CardContext = { site, estimate: site.estimate };
      const { cards, truncated } = await this.#search(`assignee = currentUser()${recent}${extra} ORDER BY updated DESC`, ctx);
      return this.#assemble({ source, name: 'My work', columns: categoryColumns(statuses), cards, truncated, sprints: [], ctx });
    }
    const id = source.id;
    const [info, config] = await Promise.all([this.#http.get(`/rest/agile/1.0/board/${id}`), this.#http.get(`/rest/agile/1.0/board/${id}/configuration`)]);
    const { columns, estimate } = parseColumns(config, statuses);
    const ctx: CardContext = { site, estimate: estimate ?? site.estimate };
    const type = str(obj(info)['type']);
    let sprints: string[] = [];
    let scope = recent;
    if (type === 'scrum') {
      const open = await this.#http.get(`/rest/agile/1.0/board/${id}/sprint`, { state: 'active', maxResults: 50 });
      sprints = arr(obj(open)['values']).map((s) => str(obj(s)['name'])).filter(Boolean);
      if (!sprints.length) return this.#assemble({ source, name: str(obj(info)['name']), columns, cards: [], truncated: false, sprints, ctx });
      scope = ' AND sprint in openSprints()';
    }
    const fields = cardFields(ctx).join(',');
    const query = `${`statusCategory is not EMPTY${scope}${extra}`}`;
    const page = (startAt: number): Promise<unknown> => this.#http.get(`/rest/agile/1.0/board/${id}/issue`, { jql: query, fields, startAt, maxResults: PAGE });
    const first = obj(await page(0));
    const total = num(first['total']) ?? 0;
    const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(Math.min(total, MAX_CARDS) / PAGE) - 1) }, (_, i) => page((i + 1) * PAGE)));
    const cards = [first, ...rest.map(obj)].flatMap((p) => arr(p['issues'])).flatMap((r) => parseCard(r, ctx) ?? []);
    return this.#assemble({ source, name: str(obj(info)['name']), columns, cards, truncated: total > MAX_CARDS, sprints, ctx });
  }

  async #search(jql: string, ctx: CardContext): Promise<{ cards: Card[]; truncated: boolean }> {
    const cards: Card[] = [];
    let token = '';
    for (;;) {
      const page = obj(await this.#http.post('/rest/api/3/search/jql', { jql, fields: cardFields(ctx), maxResults: PAGE, ...(token && { nextPageToken: token }) }));
      cards.push(...arr(page['issues']).flatMap((r) => parseCard(r, ctx) ?? []));
      token = str(page['nextPageToken']);
      if (!token || page['isLast'] === true) return { cards, truncated: false };
      if (cards.length >= MAX_CARDS) return { cards, truncated: true };
    }
  }

  #assemble({ source, name, columns, cards, truncated, sprints, ctx }: { source: Source; name: string; columns: Column[]; cards: Card[]; truncated: boolean; sprints: string[]; ctx: CardContext }): Board {
    const mapped = new Set(columns.flatMap((c) => c.statuses.map((s) => s.id)));
    const shown = cards.filter((c) => mapped.has(c.status.id));
    return {
      source,
      name: name || 'Board',
      columns,
      cards: shown,
      unmapped: cards.length - shown.length,
      truncated,
      sprints,
      estimate: ctx.estimate ? { field: ctx.estimate, name: ctx.site.names.get(ctx.estimate) ?? 'Estimate' } : null,
      acceptanceField: ctx.site.acceptance !== null,
      at: new Date(this.#now()).toISOString(),
    };
  }

  async issue(key: string, boardId: number | null = null): Promise<Issue> {
    checkKey(key);
    const [site, estimate] = await Promise.all([this.fields(), this.estimateField(boardId)]);
    const raw = obj(await this.#http.get(`/rest/api/3/issue/${key}`, { fields: '*all', expand: 'changelog' }));
    const comment = obj(obj(raw['fields'])['comment']);
    const total = num(comment['total']) ?? 0;
    if (total > arr(comment['comments']).length) {
      // Jira gives some of the comments with the issue; the newest hundred come from their own list.
      const page = obj(await this.#http.get(`/rest/api/3/issue/${key}/comment`, { startAt: Math.max(0, total - 100), maxResults: 100, orderBy: 'created' }));
      comment['comments'] = page['comments'];
    }
    const issue = parseIssue(raw, { site, estimate, url: this.url(key) });
    const field = site.acceptance !== null;
    issue.edit = { description: descriptionMarkdown(issue, field), acceptance: acceptanceMarkdown(issue, field), acceptanceField: field, lossy: lossyNodes(issue.description) };
    return issue;
  }

  async meta(key: string, boardId: number | null = null): Promise<IssueMeta> {
    checkKey(key);
    const [site, estimate, edit, transitions] = await Promise.all([this.fields(), this.estimateField(boardId), this.#http.get(`/rest/api/3/issue/${key}/editmeta`), this.#http.get(`/rest/api/3/issue/${key}/transitions`)]);
    return { ...parseEditMeta(edit, { site, estimate }), transitions: parseTransitions(transitions) };
  }

  async users(key: string, query: string): Promise<Person[]> {
    checkKey(key);
    const json = await this.#http.get('/rest/api/3/user/assignable/search', { issueKey: key, query: query.slice(0, 100), maxResults: 20 });
    return arr(json).flatMap((u) => parsePerson(u) ?? []);
  }

  async transition(key: string, id: string): Promise<Status> {
    checkKey(key);
    const options = parseTransitions(await this.#http.get(`/rest/api/3/issue/${key}/transitions`));
    const t = options.find((o) => o.id === id);
    if (!t) throw new ApiError('no_transition', `${key} cannot go that way from its status now`);
    await this.#http.post(`/rest/api/3/issue/${key}/transitions`, { transition: { id } });
    return t.to;
  }

  /** Into a column: the first transition that ends in one of its statuses, in the column's order. */
  async move(key: string, statuses: readonly string[]): Promise<Status> {
    checkKey(key);
    const options = parseTransitions(await this.#http.get(`/rest/api/3/issue/${key}/transitions`));
    for (const s of statuses) {
      const t = options.find((o) => o.to.id === s);
      if (t) {
        await this.#http.post(`/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
        return t.to;
      }
    }
    throw new ApiError('no_transition', `${key}'s workflow has no transition from its status into that column`);
  }

  async comment(key: string, markdown: string): Promise<Comment> {
    checkKey(key);
    const c = commentOf(await this.#http.post(`/rest/api/3/issue/${key}/comment`, { body: markdownToAdf(markdown) }));
    if (!c) throw new Error(`Jira kept the comment on ${key} but did not say which it is`);
    return c;
  }

  /**
   * The fields in one write, the assignee and an estimate Jira keeps off the edit screen in writes of their own;
   * each part's outcome is reported, so a refused one never hides the others.
   */
  async update(key: string, edits: readonly FieldEdit[], boardId: number | null = null): Promise<Outcome[]> {
    checkKey(key);
    const [site, estimate, edit] = await Promise.all([this.fields(), this.estimateField(boardId), this.#http.get(`/rest/api/3/issue/${key}/editmeta`)]);
    const onScreen = obj(obj(edit)['fields']);
    const fields: Record<string, unknown> = {};
    const words: string[] = [];
    const outcomes: Outcome[] = [];
    let acceptanceInto: string | null = null;
    let descriptionMd: string | null = null;
    const later: (() => Promise<Outcome>)[] = [];
    for (const e of edits) {
      switch (e.field) {
        case 'summary':
          fields['summary'] = e.value.trim().slice(0, 255);
          words.push('summary');
          break;
        case 'description':
          descriptionMd = e.markdown;
          words.push('description');
          break;
        case 'acceptance':
          if (site.acceptance && onScreen[site.acceptance.id]) {
            fields[site.acceptance.id] = site.acceptance.rich ? markdownToAdf(e.markdown) : e.markdown;
            words.push('acceptance criteria');
          } else acceptanceInto = e.markdown;
          break;
        case 'estimate': {
          if (!estimate) {
            outcomes.push({ what: 'estimate', ok: false, message: 'this board has no estimate field' });
            break;
          }
          if (estimate === 'timeoriginalestimate') {
            fields['timetracking'] = { originalEstimate: e.value === null ? '' : `${e.value}h` };
            words.push('original estimate');
          } else if (onScreen[estimate]) {
            fields[estimate] = e.value;
            words.push('estimate');
          } else if (boardId !== null) {
            const value = e.value;
            later.push(async () => {
              await this.#http.put(`/rest/agile/1.0/issue/${key}/estimation`, { value: value === null ? null : String(value) }, { boardId });
              return { what: 'estimate', ok: true, message: `estimate set to ${value ?? 'none'}` };
            });
          } else outcomes.push({ what: 'estimate', ok: false, message: 'the estimate is not on this issue\'s edit screen: open it from its board' });
          break;
        }
        case 'labels':
          fields['labels'] = [...new Set(e.value.map(label).filter(Boolean))];
          words.push('labels');
          break;
        case 'components':
          fields['components'] = e.value.map((name) => ({ name }));
          words.push('components');
          break;
        case 'fixVersions':
          fields['fixVersions'] = e.value.map((name) => ({ name }));
          words.push('fix versions');
          break;
        case 'priority':
          fields['priority'] = { name: e.value };
          words.push('priority');
          break;
        case 'dueDate':
          if (e.value !== null && !/^\d{4}-\d{2}-\d{2}$/.test(e.value)) throw new ApiError('bad_params', 'a due date is YYYY-MM-DD');
          fields['duedate'] = e.value;
          words.push('due date');
          break;
        case 'assignee': {
          const accountId = e.accountId;
          later.push(async () => {
            await this.#http.put(`/rest/api/3/issue/${key}/assignee`, { accountId });
            return { what: 'assignee', ok: true, message: accountId ? 'assigned' : 'unassigned' };
          });
          break;
        }
        default: {
          const never: never = e;
          throw new ApiError('bad_params', `unknown field ${String((never as { field?: unknown }).field)}`);
        }
      }
    }
    const current = async (): Promise<Adf | null> => narrowAdf(obj(obj(await this.#http.get(`/rest/api/3/issue/${key}`, { fields: 'description' }))['fields'])['description']);
    if (acceptanceInto !== null) {
      // No Acceptance criteria field on this site: they become a section of the description, as teams write them.
      const section = markdownToAdf(`## Acceptance criteria\n\n${acceptanceInto}`).content ?? [];
      const base = descriptionMd !== null ? markdownToAdf(descriptionMd) : await current();
      fields['description'] = appendBlocks(withoutSection(base), section);
      words.push('acceptance criteria (in the description)');
    } else if (descriptionMd !== null) {
      // A new description keeps the criteria section of the old one: they are not part of what was rewritten.
      const kept = site.acceptance ? [] : sectionBlocks(await current());
      fields['description'] = appendBlocks(withoutSection(markdownToAdf(descriptionMd)), kept);
    }
    if (Object.keys(fields).length) {
      try {
        await this.#http.put(`/rest/api/3/issue/${key}`, { fields });
        outcomes.push({ what: words.join(', '), ok: true, message: `${words.join(', ')} saved` });
      } catch (e) {
        outcomes.push({ what: words.join(', '), ok: false, message: e instanceof Error ? e.message : String(e) });
      }
    }
    for (const run of later) {
      try {
        outcomes.push(await run());
      } catch (e) {
        outcomes.push({ what: 'field', ok: false, message: e instanceof Error ? e.message : String(e) });
      }
    }
    return outcomes;
  }

  /** Sub-tasks of an issue, each created on its own: one that Jira refuses does not stop the next. */
  async createSubtasks(key: string, drafts: readonly { summary: string; description: string }[]): Promise<Outcome[]> {
    checkKey(key);
    const parent = obj(await this.#http.get(`/rest/api/3/issue/${key}`, { fields: 'project,issuetype' }));
    const pf = obj(parent['fields']);
    if (obj(pf['issuetype'])['subtask'] === true) return [{ what: 'sub-tasks', ok: false, message: `${key} is a sub-task: Jira gives sub-tasks none of their own` }];
    const project = str(obj(pf['project'])['key']);
    const types = obj(await this.#http.get(`/rest/api/3/issue/createmeta/${project}/issuetypes`, { maxResults: 50 }));
    const type = [...arr(types['issueTypes']), ...arr(types['values'])].map(obj).find((t) => t['subtask'] === true);
    if (!type) return [{ what: 'sub-tasks', ok: false, message: `project ${project} has no sub-task type` }];
    const outcomes: Outcome[] = [];
    for (const d of drafts) {
      try {
        const made = obj(await this.#http.post('/rest/api/3/issue', { fields: { project: { key: project }, parent: { key }, issuetype: { id: str(type['id']) }, summary: d.summary.slice(0, 255), ...(d.description.trim() && { description: markdownToAdf(d.description) }) } }));
        outcomes.push({ what: `sub-task ${str(made['key'])}`, ok: true, message: `${str(made['key'])} ${d.summary}` });
      } catch (e) {
        outcomes.push({ what: `sub-task "${d.summary}"`, ok: false, message: e instanceof Error ? e.message : String(e) });
      }
    }
    return outcomes;
  }

  /** Estimated issues of the project, newest first: the scale an agent estimates on. */
  async estimated(project: string, field: string | null): Promise<{ summary: string; estimate: number }[]> {
    if (!field || !/^[A-Z][A-Z0-9_]*$/.test(project)) return [];
    const site = await this.fields();
    const clause = field === 'timeoriginalestimate' ? 'originalEstimate is not EMPTY' : /^customfield_\d+$/.test(field) ? `cf[${field.slice(12)}] is not EMPTY` : '';
    if (!clause) return [];
    const page = obj(await this.#http.post('/rest/api/3/search/jql', { jql: `project = ${jqlString(project)} AND ${clause} ORDER BY updated DESC`, fields: ['summary', field], maxResults: 25 }));
    return arr(page['issues']).flatMap((r) => {
      const c = parseCard(r, { site, estimate: field });
      return c && c.estimate !== null ? [{ summary: c.summary, estimate: c.estimate }] : [];
    });
  }

  /** Labels the project's issues use, the most used first. */
  async labels(project: string): Promise<string[]> {
    if (!/^[A-Z][A-Z0-9_]*$/.test(project)) return [];
    const page = obj(await this.#http.post('/rest/api/3/search/jql', { jql: `project = ${jqlString(project)} AND labels is not EMPTY ORDER BY updated DESC`, fields: ['labels'], maxResults: 100 }));
    const count = new Map<string, number>();
    for (const r of arr(page['issues'])) for (const l of arr(obj(obj(r)['fields'])['labels']).map(str)) if (l) count.set(l, (count.get(l) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l).slice(0, 60);
  }
}

/** The checks a card fails, of those you require. */
export function missingOf(card: Pick<Card, 'filled'>, required: readonly Check[] = DEFAULT_REQUIRED): Check[] {
  return required.filter((c) => !card.filled[c]);
}
