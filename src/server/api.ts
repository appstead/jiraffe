// The page's requests: each method's params narrowed from the request body, then answered by the modules.
import { CHECK_IDS } from '../shared/agents.js';
import type { AgentOptions, Check, FieldEdit, Method, Methods, Source, SuggestMode, SuggestRequest, Tools } from '../shared/api.js';
import { narrowPrefs } from '../shared/prefs.js';
import type { Account } from './account.js';
import type { Agents } from './agents.js';
import { ApiError } from './errors.js';
import { checkKey } from './jira.js';
import { arr, obj } from './narrow.js';
import type { NewsReader } from './news.js';
import type { PrefsStore } from './prefs.js';

export type Handlers = { [M in Method]: (params: unknown) => Promise<Methods[M]['result']> };

function str(p: Record<string, unknown>, key: string, max = 300): string {
  const v = p[key];
  if (typeof v !== 'string' || !v || v.length > max) throw new ApiError('bad_params', `${key} is missing`);
  return v;
}
/** A text the page wrote: may be empty when `empty`, never longer than `max`. */
function text(p: Record<string, unknown>, key: string, { max, empty = false }: { max: number; empty?: boolean }): string {
  const v = p[key];
  if (typeof v !== 'string' || v.length > max || (!empty && !v.trim())) throw new ApiError('bad_params', `${key} is missing or too long`);
  return v;
}
const bool = (p: Record<string, unknown>, key: string): boolean => p[key] === true;
/** What an agent proposed is written to Jira only with the page's `confirmed: true`: refused here, before any module runs. */
function confirmed(p: Record<string, unknown>, what: string): void {
  if (p['confirmed'] !== true) throw new ApiError('needs_confirmation', `${what} needs your confirmation`);
}
function oneOf<T extends string>(p: Record<string, unknown>, key: string, allowed: readonly T[]): T {
  const v = p[key];
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw new ApiError('bad_params', `${key} is not one of ${allowed.join(', ')}`);
  return v as T;
}
function boardId(p: Record<string, unknown>): number | null {
  const v = p['board'];
  if (v === null || v === undefined) return null;
  if (!Number.isInteger(v) || (v as number) <= 0) throw new ApiError('bad_params', 'board is not a board id');
  return v as number;
}
function source(v: unknown): Source {
  const o = obj(v);
  if (o['kind'] === 'mine') return { kind: 'mine' };
  const id = o['id'];
  if (o['kind'] !== 'board' || !Number.isInteger(id) || (id as number) <= 0) throw new ApiError('bad_params', 'source is not a board');
  return { kind: 'board', id: id as number };
}
function options(v: unknown): AgentOptions {
  const o = obj(v);
  return { model: str(o, 'model'), effort: oneOf(o, 'effort', ['low', 'medium', 'high', 'xhigh', 'max'] as const) };
}
function stringList(v: unknown, max = 200): string[] {
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== 'string' || !x.trim() || x.length > 255)) throw new ApiError('bad_params', 'not a list of names');
  return (v as string[]).map((x) => x.trim());
}

const EDIT_FIELDS = ['summary', 'description', 'acceptance', 'estimate', 'labels', 'components', 'priority', 'fixVersions', 'dueDate', 'assignee'] as const;

export function fieldEdits(v: unknown): FieldEdit[] {
  const list = arr(v);
  if (!list.length || list.length > EDIT_FIELDS.length) throw new ApiError('bad_params', 'edits is not a list of field edits');
  return list.map((raw): FieldEdit => {
    const o = obj(raw);
    const field = oneOf(o, 'field', EDIT_FIELDS);
    switch (field) {
      case 'summary':
        return { field, value: text(o, 'value', { max: 255 }).split('\n')[0]!.trim() };
      case 'description':
      case 'acceptance':
        return { field, markdown: text(o, 'markdown', { max: 60_000, empty: true }) };
      case 'estimate': {
        const n = o['value'];
        if (n !== null && (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1000)) throw new ApiError('bad_params', 'the estimate is not a number from 0 to 1000');
        return { field, value: n };
      }
      case 'labels':
      case 'components':
      case 'fixVersions':
        return { field, value: stringList(o['value']) };
      case 'priority':
        return { field, value: str(o, 'value', 100) };
      case 'dueDate': {
        const d = o['value'];
        if (d !== null && (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d))) throw new ApiError('bad_params', 'a due date is YYYY-MM-DD');
        return { field, value: d };
      }
      case 'assignee': {
        const id = o['accountId'];
        if (id !== null && (typeof id !== 'string' || !/^[\w:-]{1,128}$/.test(id))) throw new ApiError('bad_params', 'accountId is not an account id');
        return { field, accountId: id };
      }
      default: {
        const never: never = field;
        throw new ApiError('bad_params', `unknown field ${String(never)}`);
      }
    }
  });
}

function suggestRequest(v: unknown, key: string): SuggestRequest {
  const o = obj(v);
  const fields = arr(o['fields']);
  if (fields.some((f) => typeof f !== 'string' || !(CHECK_IDS as readonly string[]).includes(f))) throw new ApiError('bad_params', 'fields is not a list of checks');
  return {
    key: checkKey(key),
    mode: oneOf(o, 'mode', ['fill', 'ask', 'split'] as readonly SuggestMode[]),
    fields: fields as Check[],
    instruction: text(o, 'instruction', { max: 4000, empty: true }),
    grounded: bool(o, 'grounded'),
    board: boardId(o),
    options: options(o['options']),
  };
}

export interface HandlerDeps {
  root: string;
  version: string;
  account: Account;
  agents: Agents;
  tools: () => Promise<Tools>;
  prefs: PrefsStore;
  news: Pick<NewsReader, 'forget'>;
}

export function handlers({ root, version, account, agents, tools, prefs, news }: HandlerDeps): Handlers {
  const jira = () => account.jira();
  /** Once it changed something your cards show: they are news no more, or are now. */
  const thenForget = async <T>(change: Promise<T>): Promise<T> => {
    const done = await change;
    news.forget();
    return done;
  };
  return {
    overview: async () => {
      const [t, connection, kept] = await Promise.all([tools(), account.connection(), prefs.load()]);
      return { root, version, tools: t, connection, prefs: kept };
    },
    setPrefs: async (p) => {
      const kept = narrowPrefs(obj(p)['prefs']);
      await prefs.save(kept);
      return kept;
    },
    connect: async (p) => {
      const o = obj(p);
      return thenForget(account.connect({ site: str(o, 'site'), email: str(o, 'email'), token: text(o, 'token', { max: 1000 }) }));
    },
    disconnect: async (p) => {
      confirmed(obj(p), 'disconnecting');
      return thenForget(account.disconnect());
    },
    boards: async (p) => (await jira()).boards(text(obj(p), 'query', { max: 100, empty: true })),
    board: async (p) => {
      const o = obj(p);
      return (await jira()).board({ source: source(o['source']), jql: text(o, 'jql', { max: 2000, empty: true }), oldDone: bool(o, 'oldDone'), refresh: bool(o, 'refresh') });
    },
    issue: async (p) => (await jira()).issue(checkKey(str(obj(p), 'key', 40)), boardId(obj(p))),
    issueMeta: async (p) => (await jira()).meta(checkKey(str(obj(p), 'key', 40)), boardId(obj(p))),
    users: async (p) => {
      const o = obj(p);
      return (await jira()).users(checkKey(str(o, 'key', 40)), text(o, 'query', { max: 100, empty: true }));
    },
    move: async (p) => {
      const o = obj(p);
      return { status: await thenForget((await jira()).move(checkKey(str(o, 'key', 40)), stringList(o['statuses'], 100))) };
    },
    transition: async (p) => {
      const o = obj(p);
      return { status: await thenForget((await jira()).transition(checkKey(str(o, 'key', 40)), str(o, 'id', 40))) };
    },
    update: async (p) => {
      const o = obj(p);
      return thenForget((await jira()).update(checkKey(str(o, 'key', 40)), fieldEdits(o['edits']), boardId(o)));
    },
    comment: async (p) => {
      const o = obj(p);
      return (await jira()).comment(checkKey(str(o, 'key', 40)), text(o, 'markdown', { max: 30_000 }));
    },
    suggest: async (p) => agents.suggest(suggestRequest(p, str(obj(p), 'key', 40))),
    suggestMany: async (p) => {
      const o = obj(p);
      const keys = stringList(o['keys'], 50).map(checkKey);
      const { key: _key, ...request } = suggestRequest(o['request'], keys[0] ?? '');
      return agents.suggestMany(keys, request);
    },
    scenarios: async () => agents.scenarios(),
    startTask: async (p) => {
      const o = obj(p);
      return agents.startTask({ key: checkKey(str(o, 'key', 40)), scenario: str(o, 'scenario', 100) });
    },
    runs: async () => agents.list(),
    tasks: async () => agents.tasks(),
    runLog: async (p) => agents.log(str(obj(p), 'id', 40), Number(obj(p)['from']) || 0),
    stopRun: async (p) => (await agents.stop(str(obj(p), 'id', 40)), null),
    applyRun: async (p) => {
      const o = obj(p);
      confirmed(o, 'writing the agent\'s changes to Jira');
      return thenForget(agents.apply(str(o, 'id', 40), o['changes']));
    },
    dismissRun: async (p) => (agents.dismiss(str(obj(p), 'id', 40)), null),
  };
}
