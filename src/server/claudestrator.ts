// Claudestrator, through its command line: its scenarios, a task started on a Jira issue, the state of its tasks.
// jiraffe imports nothing of it; what its `--json` prints is narrowed here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IssueTask, Scenario, TaskStep } from '../shared/api.js';
import { ApiError } from './errors.js';
import { why, type Runner } from './exec.js';
import { arr, obj, str } from './narrow.js';

export interface ClaudestratorCli {
  command: string;
  /** The folder with `.claudestrator/` it runs in; null: the one it finds from the root folder up. */
  workspace: string | null;
}

const exists = (p: string): Promise<boolean> => fs.promises.access(p, fs.constants.X_OK).then(() => true, () => false);

/** `CLAUDESTRATOR_CLI` (Claudestrator sets it for its plugin), then `PATH`, then the launcher's own place. */
export async function findClaudestrator({ env, root }: { env: NodeJS.ProcessEnv; root: string }): Promise<ClaudestratorCli | null> {
  const name = process.platform === 'win32' ? 'claudestrator.cmd' : 'claudestrator';
  const candidates = [
    env['CLAUDESTRATOR_CLI'] ?? '',
    ...(env['PATH'] ?? '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, name)),
    process.platform === 'win32' ? path.join(env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local'), 'claudestrator', name) : path.join(os.homedir(), '.local', 'bin', name),
  ].filter(Boolean);
  for (const c of candidates) {
    if (await exists(c)) {
      const workspace = (await fs.promises.stat(path.join(root, '.claudestrator')).then((s) => s.isDirectory(), () => false)) ? root : null;
      return { command: c, workspace };
    }
  }
  return null;
}

export function parseScenarios(json: unknown): Scenario[] {
  return (Array.isArray(json) ? json : []).flatMap((s): Scenario[] => {
    const o = obj(s);
    // A scenario that only reviews a pull request has nothing to do with an issue; an older build says nothing of it,
    // and its engine refuses a mismatch with its reason.
    if (o['takesPr'] === true) return [];
    const id = str(o['id']);
    return id ? [{ id, label: str(o['label']) || id, description: str(o['description']) }] : [];
  });
}

export interface Started {
  taskId: string;
  /** A task of this issue and scenario runs already: it goes on, no second one starts. */
  running: boolean;
  created: boolean;
}

export function parseStarted(json: unknown): Started {
  const o = obj(json);
  const taskId = str(o['taskId']);
  if (!taskId) throw new Error('claudestrator start gave no task id');
  return { taskId, running: o['skipped'] === 'running', created: o['created'] === true };
}

export type TaskState = IssueTask['state'];

/** An older Claudestrator does not name a task's issue: its id is the key, with the scenario after it (`ACME-1-check`). */
const KEY_OF_ID = /^([A-Z][A-Z0-9_]*-\d+)(-[a-z][a-z0-9-]*)?$/;

const step = (v: unknown): TaskStep => {
  const s = obj(v);
  return { kind: str(s['kind']), status: str(s['status']), agent: str(s['agent']), repo: str(s['repo']) };
};

/** The tasks by their ids, the last changed first: `waiting` for an answer, `running` for anything still under way. */
export function parseTasks(json: unknown): Map<string, IssueTask> {
  const out = new Map<string, IssueTask>();
  for (const t of Array.isArray(json) ? json : []) {
    const o = obj(t);
    const id = str(o['taskId']);
    const raw = str(o['state']);
    const state: TaskState = raw === 'done' || raw === 'failed' || raw === 'stopped' || raw === 'waiting' ? raw : 'running';
    const prs = Object.fromEntries(Object.entries(obj(o['prs'])).filter((e): e is [string, string] => typeof e[1] === 'string'));
    if (id) out.set(id, { key: str(o['issue']) || (KEY_OF_ID.exec(id)?.[1] ?? ''), taskId: id, state, status: str(o['status']), steps: arr(o['steps']).map(step), prs });
  }
  return out;
}

export class Claudestrator {
  readonly #cli: ClaudestratorCli;
  readonly #runner: Runner;
  readonly #cwd: string;

  constructor({ cli, runner, cwd }: { cli: ClaudestratorCli; runner: Runner; cwd: string }) {
    this.#cli = cli;
    this.#runner = runner;
    this.#cwd = cwd;
  }

  get cli(): ClaudestratorCli {
    return this.#cli;
  }

  async #json(args: readonly string[]): Promise<unknown> {
    const ws = this.#cli.workspace ? ['--workspace', this.#cli.workspace] : [];
    const r = await this.#runner.run(this.#cli.command, [...args, ...ws, '--json'], { cwd: this.#cwd, timeoutMs: 60_000 });
    if (r.code !== 0) throw new ApiError('claudestrator_failed', `claudestrator ${args[0] ?? ''}: ${why(r)}`);
    try {
      return JSON.parse(r.stdout.trim().split('\n').pop() ?? '') as unknown;
    } catch (e) {
      throw new Error(`claudestrator ${args[0] ?? ''} gave no JSON`, { cause: e });
    }
  }

  async scenarios(): Promise<Scenario[]> {
    return parseScenarios(await this.#json(['scenarios']));
  }

  async start({ url, scenario }: { url: string; scenario: string }): Promise<Started> {
    return parseStarted(await this.#json(['start', url, '--scenario', scenario]));
  }

  async tasks(): Promise<Map<string, IssueTask>> {
    return parseTasks(await this.#json(['tasks']));
  }

  async stop(taskId: string): Promise<void> {
    await this.#json(['stop', taskId]);
  }
}
