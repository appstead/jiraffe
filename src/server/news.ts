// What jiraffe has for you, for Claudestrator's side rail, its Home and the phone: proposals to look at, then your
// cards that are ready to start. It is asked every minute, so Jira is read once in a few.
import type { Card, Check, IssueTask, News, NewsItem, Run } from '../shared/api.js';
import { plural, proposalWords, readyToStart } from '../shared/words.js';

const FRESH_MS = 5 * 60_000;
const MOST = 5;

export interface NewsDeps {
  runs: () => Promise<Run[]>;
  tasks: () => Promise<IssueTask[]>;
  /** The issues assigned to you. */
  mine: () => Promise<Card[]>;
  /** What a card must have. */
  required: () => Promise<readonly Check[]>;
  now?: () => number;
}

const proposal = (r: Run): NewsItem => ({ page: 'board', id: `run:${r.id}`, title: `${r.issue.key} has a proposal`, text: `${proposalWords(r.proposal?.changes ?? [])}: ${r.issue.summary}`, action: 'Look' });
const ready = (c: Card): NewsItem => ({ page: 'mine', id: c.key, title: c.summary, text: [c.key, 'ready to start', c.estimate !== null && plural(c.estimate, 'point')].filter(Boolean).join(' · '), action: 'Open' });

export class NewsReader {
  readonly #d: NewsDeps;
  #mine: { at: number; value: Card[] } | null = null;

  constructor(deps: NewsDeps) {
    this.#d = deps;
  }

  /** An issue was changed here, or another account signed in: Jira is read again at the next question. */
  forget(): void {
    this.#mine = null;
  }

  async #cards(): Promise<Card[]> {
    const now = (this.#d.now ?? Date.now)();
    if (this.#mine && now - this.#mine.at < FRESH_MS) return this.#mine.value;
    // Not signed in, or no network: a proposal is news all the same, and the page itself says what is wrong.
    const value = await this.#d.mine().catch(() => null);
    this.#mine = value && { at: now, value };
    return value ?? [];
  }

  /** Null: nothing to say. */
  async read(): Promise<News | null> {
    const [runs, tasks, cards, required] = await Promise.all([this.#d.runs(), this.#d.tasks(), this.#cards(), this.#d.required()]);
    const proposals = runs.filter((r) => r.state === 'proposal');
    const started = new Set(tasks.map((t) => t.key));
    const open = cards.filter((c) => readyToStart(c, required) && !started.has(c.key));
    const items = [...proposals.map(proposal), ...open.map(ready)].slice(0, MOST);
    if (proposals.length) return { title: `${plural(proposals.length, 'proposal')} to look at`, count: proposals.length, tone: 'you', items };
    if (open.length) return { title: `${plural(open.length, 'card')} of yours ready to start`, count: open.length, tone: 'plain', items };
    const working = runs.filter((r) => r.engine === 'claude' && (r.state === 'running' || r.state === 'queued'));
    if (working.length) return { title: working.length === 1 ? `An agent works on ${working[0]!.issue.key}` : `${working.length} agents at work`, count: working.length, tone: 'run', items: [] };
    return null;
  }
}
