// Agents on issues. A suggestion is Claude Code run by jiraffe: it reads the issue (and, grounded, the workspace's
// code, read-only) and answers with proposed changes; nothing reaches Jira until the page applies them. A task is a
// Claudestrator scenario started on the issue, followed here by its state.
import { randomUUID } from 'node:crypto';

import type { Check, IssueTask, Outcome, Proposed, Run, RunState, Scenario, SuggestRequest } from '../shared/api.js';
import { AGENT_CHECKS } from '../shared/agents.js';
import { missing } from '../shared/words.js';
import { checkOptions, claudeArgs, readEvent, READ_TOOLS } from './claude.js';
import type { Claudestrator, TaskState } from './claudestrator.js';
import { ApiError } from './errors.js';
import { limit, type Spawner } from './exec.js';
import { checkKey, type Jira } from './jira.js';
import { allowedFields, checkChanges, parseProposal, splitChanges, SUGGEST_SCHEMA, systemPrompt, userPrompt, type PromptContext } from './suggest.js';

const LOG_KEEP = 512 * 1024;
const KEEP_FINISHED = 100;
/** A plain proposal is one answer; a grounded one reads code first. */
const PLAIN_MS = 5 * 60_000;
const GROUNDED_MS = 20 * 60_000;
/** Claude Code sessions at once: a bulk fill of a column queues the rest. */
const AT_ONCE = 3;
/** How often Claudestrator is asked for its tasks' states, at most. */
const POLL_MS = 3000;
/** Most cards one bulk fill takes. */
export const MAX_BULK = 50;

interface Entry {
  run: Run;
  log: string;
  dropped: number;
  abort: AbortController;
  task: Promise<void>;
  /** What the proposal was made from: the board and the issue's last change then. */
  board: number | null;
  updated: string;
}

export interface AgentsDeps {
  jira: () => Promise<Jira>;
  spawner: Spawner;
  claudestrator: Pick<Claudestrator, 'scenarios' | 'start' | 'tasks' | 'stop'> | null;
  /** The `claude` command. */
  claude: string;
  /** The workspace a grounded run reads. */
  root: string;
  timeouts?: { plain: number; grounded: number };
  /** How often Claudestrator is asked for its tasks' states, at most; default 3 s. */
  pollMs?: number;
  now?: () => Date;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class Agents {
  readonly #d: AgentsDeps;
  readonly #now: () => Date;
  readonly #runs = new Map<string, Entry>();
  readonly #slot = limit(AT_ONCE);
  #tasks: { at: number; value: Promise<Map<string, IssueTask> | null> } | null = null;

  constructor(deps: AgentsDeps) {
    this.#d = deps;
    this.#now = deps.now ?? (() => new Date());
  }

  async scenarios(): Promise<Scenario[]> {
    return this.#d.claudestrator ? this.#d.claudestrator.scenarios() : [];
  }

  #entry(run: Omit<Run, 'id' | 'startedAt' | 'state' | 'status'> & { state?: RunState; status?: string }, board: number | null): Entry {
    const full: Run = { id: randomUUID().slice(0, 8), state: 'queued', status: 'waiting for a free agent', startedAt: this.#now().toISOString(), ...run };
    const e: Entry = { run: full, log: '', dropped: 0, abort: new AbortController(), task: Promise.resolve(), board, updated: '' };
    this.#runs.set(full.id, e);
    return e;
  }

  #say(e: Entry, line: string): void {
    e.log += `${line}\n`;
    if (e.log.length > LOG_KEEP) {
      const cut = e.log.length - LOG_KEEP;
      e.log = e.log.slice(cut);
      e.dropped += cut;
    }
  }

  #end(e: Entry, state: RunState, status: string): void {
    if (e.run.state !== 'running' && e.run.state !== 'queued') return;
    e.run.state = state;
    e.run.status = status;
    if (state !== 'proposal') e.run.endedAt = this.#now().toISOString();
    this.#say(e, state === 'failed' ? `✗ ${status}` : `· ${status}`);
    this.#forgetOld();
  }

  #forgetOld(): void {
    const finished = [...this.#runs.values()].filter((e) => ['applied', 'done', 'failed', 'stopped'].includes(e.run.state));
    for (const e of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) this.#runs.delete(e.run.id);
  }

  async suggest(req: SuggestRequest): Promise<Run> {
    checkKey(req.key);
    checkOptions(req.options);
    if (req.mode === 'ask' && !req.instruction.trim()) throw new ApiError('bad_params', 'say what you ask the agent to do');
    const jira = await this.#d.jira();
    const issue = await jira.issue(req.key, req.board);
    const fields: Check[] = req.mode === 'fill' ? (req.fields.length ? req.fields : missing(issue, AGENT_CHECKS)) : [];
    const allowed = allowedFields(req.mode, fields);
    if (req.mode === 'fill' && allowed.size <= 1) throw new ApiError('nothing_to_fill', `${req.key} has nothing empty an agent fills: ask it in words instead`);
    const e = this.#entry({ kind: 'suggest', engine: 'claude', issue: { key: issue.key, summary: issue.summary, url: issue.url }, mode: req.mode }, req.board);
    e.updated = issue.updated;
    e.task = this.#slot(async () => {
      if (e.abort.signal.aborted) return;
      e.run.state = 'running';
      e.run.status = 'reading the issue';
      const [meta, labels, estimate, board] = await Promise.all([
        jira.meta(issue.key, req.board),
        jira.labels(issue.project.key).catch(() => []),
        jira.estimateField(req.board),
        jira.fields(),
      ]);
      const estimated = allowed.has('estimate') ? await jira.estimated(issue.project.key, estimate).catch(() => []) : [];
      const ctx: PromptContext = { issue, meta, labels, estimated, estimateName: estimate ? (board.names.get(estimate) ?? 'Estimate') : null, acceptanceField: board.acceptance !== null };
      if (!estimate) allowed.delete('estimate');
      e.run.status = req.grounded ? 'reading the code and the issue' : 'writing its proposal';
      const answer = await this.#claude(e, { system: systemPrompt({ grounded: req.grounded }), prompt: userPrompt({ mode: req.mode, instruction: req.instruction, allowed, ctx }), grounded: req.grounded, options: req.options });
      const proposal = parseProposal(answer, { allowed, ctx });
      e.run.proposal = proposal;
      if (!proposal.changes.length) this.#end(e, 'done', 'nothing to change: see its notes');
      else this.#end(e, 'proposal', `${proposal.changes.length} change${proposal.changes.length === 1 ? '' : 's'} to review`);
    }).catch((err: unknown) => this.#end(e, e.abort.signal.aborted ? 'stopped' : 'failed', e.abort.signal.aborted ? 'stopped' : message(err)));
    return e.run;
  }

  async suggestMany(keys: readonly string[], req: Omit<SuggestRequest, 'key'>): Promise<Run[]> {
    if (!keys.length || keys.length > MAX_BULK) throw new ApiError('bad_params', `pick 1 to ${MAX_BULK} cards`);
    const runs: Run[] = [];
    const failed: string[] = [];
    for (const key of [...new Set(keys)]) {
      try {
        runs.push(await this.suggest({ ...req, key }));
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'nothing_to_fill')) failed.push(`${key}: ${message(err)}`);
      }
    }
    if (!runs.length && failed.length) throw new ApiError('suggest_failed', failed.join('; '));
    return runs;
  }

  #claude(e: Entry, { system, prompt, grounded, options }: { system: string; prompt: string; grounded: boolean; options: SuggestRequest['options'] }): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timeoutMs = grounded ? (this.#d.timeouts?.grounded ?? GROUNDED_MS) : (this.#d.timeouts?.plain ?? PLAIN_MS);
      const live = this.#d.spawner.spawn(this.#d.claude, claudeArgs({ options, tools: grounded ? READ_TOOLS : [], system, schema: SUGGEST_SCHEMA }), { cwd: this.#d.root, timeoutMs, input: prompt, signal: e.abort.signal });
      let answer: unknown;
      let error = '';
      live.onLine((line) => {
        const ev = readEvent(line);
        ev.log.forEach((l) => this.#say(e, l));
        if (ev.answer !== undefined) answer = ev.answer;
        if (ev.error) error = ev.error;
      });
      live.onExit(({ code, timedOut }) => {
        if (answer !== undefined) resolve(answer);
        else if (timedOut) reject(new ApiError('ai_failed', `Claude Code took more than ${Math.round(timeoutMs / 60_000)} minutes`));
        else reject(new ApiError('ai_failed', error ? `Claude Code: ${error}` : `Claude Code ended (exit code ${code}) without a proposal`));
      });
    });
  }

  async startTask({ key, scenario }: { key: string; scenario: string }): Promise<Run> {
    checkKey(key);
    const cs = this.#d.claudestrator;
    if (!cs) throw new ApiError('no_claudestrator', 'Claudestrator is not installed on this machine');
    if (!(await cs.scenarios()).some((s) => s.id === scenario)) throw new ApiError('bad_params', `Claudestrator has no scenario ${scenario} for issues`);
    const jira = await this.#d.jira();
    const issue = await jira.issue(key);
    const started = await cs.start({ url: issue.url, scenario });
    this.#tasks = null;
    const e = this.#entry({ kind: 'task', engine: 'claudestrator', issue: { key: issue.key, summary: issue.summary, url: issue.url }, scenario, taskId: started.taskId, state: 'running', status: `${started.running ? 'goes on' : 'started'} in Claudestrator (${scenario})` }, null);
    return e.run;
  }

  /** Claudestrator's tasks, asked for at most every few seconds; null: it did not say. */
  #readTasks(): Promise<Map<string, IssueTask> | null> {
    if (!this.#tasks || Date.now() - this.#tasks.at >= (this.#d.pollMs ?? POLL_MS)) this.#tasks = { at: Date.now(), value: this.#d.claudestrator?.tasks().catch(() => null) ?? Promise.resolve(null) };
    return this.#tasks.value;
  }

  /** One task an issue: the one at work or waiting for you, else the one that changed last. */
  async tasks(): Promise<IssueTask[]> {
    const byKey = new Map<string, IssueTask>();
    const atWork = (t: IssueTask): boolean => t.state === 'waiting' || t.state === 'running';
    for (const t of (await this.#readTasks())?.values() ?? []) {
      const had = byKey.get(t.key);
      if (t.key && (!had || (atWork(t) && !atWork(had)))) byKey.set(t.key, t);
    }
    return [...byKey.values()];
  }

  /** The runs, Claudestrator's tasks among them with their state there. */
  async list(): Promise<Run[]> {
    const watched = [...this.#runs.values()].filter((e) => e.run.engine === 'claudestrator' && e.run.state === 'running');
    if (watched.length) {
      const tasks = await this.#readTasks();
      for (const e of watched) {
        const t = tasks?.get(e.run.taskId ?? '');
        if (!t) continue;
        const ends: Partial<Record<TaskState, RunState>> = { done: 'done', failed: 'failed', stopped: 'stopped' };
        const end = ends[t.state];
        if (end) this.#end(e, end, t.status || t.state);
        else e.run.status = t.state === 'waiting' ? `waits for you in Claudestrator${t.status ? `: ${t.status}` : ''}` : t.status || 'running in Claudestrator';
      }
    }
    return [...this.#runs.values()].map((e) => e.run).reverse();
  }

  #get(id: string): Entry {
    const e = this.#runs.get(id);
    if (!e) throw new ApiError('no_run', 'that run is no longer here');
    return e;
  }

  log(id: string, from: number): { text: string; next: number } {
    const e = this.#get(id);
    const at = Math.max(0, from - e.dropped);
    return { text: e.log.slice(at), next: e.dropped + e.log.length };
  }

  async stop(id: string): Promise<void> {
    const e = this.#get(id);
    if (e.run.engine === 'claudestrator') {
      if (e.run.taskId && e.run.state === 'running') await this.#d.claudestrator?.stop(e.run.taskId);
      this.#end(e, 'stopped', 'stopped');
      return;
    }
    e.abort.abort();
    this.#end(e, 'stopped', 'stopped');
  }

  dismiss(id: string): void {
    const e = this.#get(id);
    e.abort.abort();
    this.#runs.delete(id);
  }

  /**
   * The proposal's changes the page picked (and maybe edited), written to Jira. A text an agent rewrote is not written
   * over a change someone made in Jira since it read the issue: that needs a fresh proposal.
   */
  async apply(id: string, sent: unknown): Promise<{ run: Run; outcomes: Outcome[] }> {
    const e = this.#get(id);
    if (e.run.state !== 'proposal' || !e.run.proposal) throw new ApiError('not_a_proposal', 'this run has nothing to apply');
    const changes: Proposed[] = checkChanges(sent, e.run.proposal);
    const jira = await this.#d.jira();
    const key = e.run.issue.key;
    const texts = changes.some((c) => c.field === 'summary' || c.field === 'description' || c.field === 'acceptance');
    if (texts) {
      const now = await jira.issue(key, e.board);
      if (now.updated !== e.updated) throw new ApiError('stale', `${key} changed in Jira after the agent read it: ask the agent again so nothing written since is lost`);
    }
    const { edits, comment, subtasks } = splitChanges(changes);
    const outcomes: Outcome[] = [];
    if (edits.length) outcomes.push(...(await jira.update(key, edits, e.board)));
    if (comment) {
      try {
        await jira.comment(key, comment);
        outcomes.push({ what: 'comment', ok: true, message: 'comment posted' });
      } catch (err) {
        outcomes.push({ what: 'comment', ok: false, message: message(err) });
      }
    }
    if (subtasks.length) outcomes.push(...(await jira.createSubtasks(key, subtasks)));
    const ok = outcomes.filter((o) => o.ok).length;
    if (ok) {
      e.run.state = 'applied';
      e.run.endedAt = this.#now().toISOString();
      e.run.status = ok === outcomes.length ? 'applied in Jira' : `applied in part: ${outcomes.filter((o) => !o.ok).map((o) => o.message).join('; ')}`;
      this.#say(e, `· ${e.run.status}`);
      this.#forgetOld();
    } else e.run.status = `nothing saved: ${outcomes.map((o) => o.message).join('; ')}`;
    return { run: e.run, outcomes };
  }

  /** Every Claude Code session ends with jiraffe; Claudestrator's tasks go on in Claudestrator. */
  async shutdown(): Promise<void> {
    for (const e of this.#runs.values()) e.abort.abort();
    await Promise.allSettled([...this.#runs.values()].map((e) => e.task));
  }
}
