// Claudestrator's tasks on issues: started from a card or the open issue once you say so, and shown on the card while
// they last.
import { useEffect, useState } from 'preact/hooks';

import type { IssueTask, Scenario, TaskStep } from '../shared/api';
import { plural } from '../shared/words';
import { call, embedded, openLink } from './api';
import { attempt, confirm, Icon, runStarted, toast } from './components';

/** The scenarios every Claudestrator workspace has, as its dashboard names them: what a card offers. */
export const CARD_SCENARIOS: readonly Scenario[] = [
  { id: 'deliver', label: 'Deliver', description: 'Plan → your approval → code and tests per repo → review → draft PRs.' },
  { id: 'readiness', label: 'Check readiness', description: 'Finds the work for the issue and checks every acceptance criterion. Changes nothing.' },
];

/** Asks, then starts the task: true when Claudestrator took it. */
export async function startTask(key: string, s: Scenario): Promise<boolean> {
  if (!(await confirm({ title: `Start ${s.label} on ${key}?`, body: <p>{s.description || 'A Claudestrator task on this issue.'} The task runs in Claudestrator and stops at its checkpoints for you.</p>, ok: 'Start' }))) return false;
  const r = await attempt(() => call('startTask', { key, scenario: s.id }));
  if (!r) return false;
  toast('ok', `${key}: ${r.status}`);
  runStarted.emit(r.id);
  return true;
}

export const openTask = (taskId: string): void => window.parent.postMessage({ type: 'claudestrator:open-task', taskId }, '*');

const atWork = (t: IssueTask): boolean => t.state === 'running' || t.state === 'waiting';

/** The issues' tasks by key, read again while the page is looked at; none without Claudestrator. */
export function useIssueTasks(on: boolean): Map<string, IssueTask> {
  const [tasks, setTasks] = useState<Map<string, IssueTask>>(new Map());
  useEffect(() => {
    if (!on) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const load = async (): Promise<void> => {
      clearTimeout(t);
      const list = document.visibilityState === 'visible' ? await call('tasks', {}).catch(() => null) : null;
      if (stop) return;
      if (list) setTasks(new Map(list.map((x) => [x.key, x])));
      // Each reading starts Claudestrator's command: often only while a task moves.
      t = setTimeout(() => void load(), (list ?? []).some(atWork) ? 6000 : 30_000);
    };
    const shown = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    document.addEventListener('visibilitychange', shown);
    const off = runStarted.on(() => void load());
    return () => {
      stop = true;
      clearTimeout(t);
      document.removeEventListener('visibilitychange', shown);
      off();
    };
  }, [on]);
  return tasks;
}

/** Claudestrator's names of its checkpoints, as a card says that they wait. */
const WAITS: Record<string, string> = { 'Plan approval': 'Plan waits for you', 'Confirm push': 'Push waits for you', 'Your approval': 'Waits for your approval', 'Post the review': 'Review waits for you', 'Sub-tasks': 'Sub-tasks wait for you' };

/** What its running agents are, in a few words: "2 developers at work". */
function working(t: IssueTask): string {
  const agents = t.steps.filter((s) => s.status === 'running' && s.agent);
  const names = [...new Set(agents.map((s) => s.agent.replaceAll('-', ' ')))];
  const name = names[0];
  if (!name) return t.status;
  if (names.length > 1) return `${agents.length} agents at work`;
  return agents.length > 1 ? `${plural(agents.length, name)} at work` : `${name.charAt(0).toUpperCase()}${name.slice(1)} at work`;
}

/** A pull request as people say it: `web #218`. */
const prName = (repo: string, url: string): string => {
  const n = /\/(\d+)\/?$/.exec(url)?.[1];
  return n ? `${repo} #${n}` : repo;
};

export interface TaskLook {
  tone: 'you' | 'run' | 'bad' | 'plain';
  icon: string;
  text: string;
}

/** What a card says of its task; null: nothing worth a line (it is over, and opened no pull request). */
export function taskLook(t: IssueTask): TaskLook | null {
  switch (t.state) {
    case 'waiting':
      return { tone: 'you', icon: 'hand', text: WAITS[t.status] ?? (t.status || 'Waits for you') };
    case 'running':
      return t.status === 'Asks your permission' ? { tone: 'you', icon: 'hand', text: t.status } : { tone: 'run', icon: 'working', text: working(t) };
    case 'failed':
      return { tone: 'bad', icon: 'failed', text: t.status || 'Failed' };
    case 'stopped':
      return { tone: 'plain', icon: 'paused', text: t.status || 'Stopped' };
    case 'done': {
      const prs = Object.entries(t.prs);
      return prs.length ? { tone: 'plain', icon: 'pull', text: prs.map(([repo, url]) => prName(repo, url)).join(', ') } : null;
    }
    default: {
      const never: never = t.state;
      return never;
    }
  }
}

/** The steps as the marks of a way: an agent at work in several repositories at once is one place with a mark for each. */
export function lanesOf(steps: readonly TaskStep[]): TaskStep[][] {
  const lanes: TaskStep[][] = [];
  for (const s of steps) {
    const lane = lanes.at(-1);
    if (s.repo && lane && lane.length < 3 && lane[0]!.agent === s.agent && lane.every((x) => x.repo && x.repo !== s.repo)) lane.push(s);
    else lanes.push([s]);
  }
  return lanes;
}

const MARK: Record<string, string> = { done: 'ok', skipped: 'ok', running: 'run', waiting: 'you', failed: 'bad' };

/** The task of a card's issue: what it is at, and how far. A click opens it, not the card. */
export function CardTask({ task }: { task: IssueTask }) {
  const look = taskLook(task);
  if (!look) return null;
  const [pr] = Object.values(task.prs);
  const line = (
    <>
      <span class={`task-line ${look.tone}`}>
        <Icon name={look.icon} size={14} />
        <span>{look.text}</span>
      </span>
      {task.state !== 'done' && task.steps.length > 0 && (
        <span class="way" aria-hidden="true">
          {lanesOf(task.steps).map((lane, i) => (
            <span class={lane.some((s) => s.status === 'running' || s.status === 'waiting') ? 'now' : ''} key={i}>
              {lane.map((s, j) => (
                <i class={MARK[s.status] ?? ''} key={j} />
              ))}
            </span>
          ))}
        </span>
      )}
    </>
  );
  const open = embedded ? () => openTask(task.taskId) : pr ? () => openLink(pr) : null;
  if (!open) return <div class="jcard-task">{line}</div>;
  return (
    <button class="jcard-task" title={embedded ? 'Open the task' : 'Open the pull request'} onClick={(e) => (e.stopPropagation(), open())} onKeyDown={(e) => e.stopPropagation()}>
      {line}
    </button>
  );
}
