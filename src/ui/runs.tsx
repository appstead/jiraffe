// The agents' runs, at the bottom of the page: the proposal to look at next, or who works; all of them in a list, each
// with its log. The latest list is shared with the board, which marks the cards an agent works on.
import { useEffect, useRef, useState } from 'preact/hooks';

import type { Run } from '../shared/api';
import { plural, proposalWords } from '../shared/words';
import { ProposalDialog } from './agent';
import { call, embedded, openLink, startItem } from './api';
import { ago, attempt, channel, confirm, Icon, issueChanged, openIssue, runStarted } from './components';
import { newsChanged } from './host';
import { openTask } from './task';

const LOG_KEEP = 300_000;
const feed = channel<Run[]>();
let latest: Run[] = [];

/** The runs as the panel last read them. */
export function useRuns(): Run[] {
  const [runs, setRuns] = useState(latest);
  useEffect(() => feed.on(setRuns), []);
  return runs;
}

const KIND: Record<string, string> = { fill: 'Fill fields', ask: 'Ask', split: 'Split' };

function StateBadge({ run }: { run: Run }) {
  switch (run.state) {
    case 'queued':
      return <span class="badge">queued</span>;
    case 'running':
      if (run.engine === 'claudestrator' && run.status.startsWith('waits for you')) return <span class="badge you">waits for you</span>;
      return (
        <span class="badge info">
          <span class="spinner tiny" />
          running
        </span>
      );
    case 'proposal':
      return <span class="badge you">to look at</span>;
    case 'applied':
      return <span class="badge ok">applied</span>;
    case 'done':
      return <span class="badge ok">done</span>;
    case 'failed':
      return <span class="badge bad">failed</span>;
    case 'stopped':
      return <span class="badge">stopped</span>;
    default: {
      const never: never = run.state;
      return <span class="badge">{String(never)}</span>;
    }
  }
}

function Log({ id, live }: { id: string; live: boolean }) {
  const [text, setText] = useState('');
  const next = useRef(0);
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => {
    next.current = 0;
    setText('');
    let stop = false;
    const read = async (): Promise<void> => {
      const part = await call('runLog', { id, from: next.current }).catch(() => null);
      if (stop || !part) return;
      next.current = part.next;
      if (part.text) setText((t) => (t + part.text).slice(-LOG_KEEP));
    };
    void read();
    const t = live ? setInterval(() => void read(), 1000) : null;
    return () => {
      stop = true;
      if (t) clearInterval(t);
    };
  }, [id, live]);
  useEffect(() => {
    const el = pre.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 60) el.scrollTop = el.scrollHeight;
  }, [text]);
  return (
    <pre class="log" ref={pre}>
      {text || 'Nothing yet.'}
    </pre>
  );
}

export const reviewRun = channel<string>();
/** A run was changed here: the list is read again at once. */
const runsChanged = channel<void>();

const isActive = (r: Run): boolean => r.state === 'running' || r.state === 'queued';

async function dismiss(r: Run): Promise<void> {
  if (r.state === 'proposal' && !(await confirm({ title: 'Discard this proposal?', body: <p>Nothing of it was written to Jira; dismissing it forgets it.</p>, ok: 'Discard', danger: true }))) return;
  await attempt(() => call('dismissRun', { id: r.id }));
  runsChanged.emit();
}

function RunRow({ run: r, watched, watch }: { run: Run; watched: boolean; watch: (id: string | null) => void }) {
  return (
    <li>
      <div class="run">
        <StateBadge run={r} />
        <div class="grow">
          <div class="ellipsis">
            <b>{r.kind === 'task' ? `Claudestrator · ${r.scenario ?? ''}` : KIND[r.mode ?? 'fill']}</b> <a onClick={() => openIssue.emit(r.issue.key)}>{r.issue.key}</a> <span class="muted">{r.issue.summary}</span>
          </div>
          <div class="small faint ellipsis" title={r.status}>
            {r.engine === 'claudestrator' ? `task ${r.taskId ?? ''} · ` : ''}
            {r.status} · {ago(r.startedAt)}
          </div>
        </div>
        {r.proposal && (r.state === 'done' || r.state === 'applied') && (
          <button class="btn sm" onClick={() => reviewRun.emit(r.id)}>
            Notes
          </button>
        )}
        {r.engine === 'claudestrator' && embedded && r.taskId && (
          <button class="btn sm" onClick={() => openTask(r.taskId!)}>
            Open the task
          </button>
        )}
        {r.engine === 'claude' && (
          <button class="btn ghost sm" aria-pressed={watched} onClick={() => watch(watched ? null : r.id)}>
            {watched ? 'Hide the log' : 'Log'}
          </button>
        )}
        <button class="btn ghost sm icon" title="Open in Jira" aria-label="Open in Jira" onClick={() => openLink(r.issue.url)}>
          <Icon name="external" size={14} />
        </button>
        {r.state === 'proposal' && (
          <button class="btn sm you" onClick={() => reviewRun.emit(r.id)}>
            Look and apply
          </button>
        )}
        {isActive(r) ? (
          <button class="btn ghost sm" onClick={() => void attempt(() => call('stopRun', { id: r.id })).then(() => runsChanged.emit())}>
            Stop
          </button>
        ) : (
          <button class="btn ghost sm icon" title="Dismiss" aria-label="Dismiss" onClick={() => void dismiss(r)}>
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
      {watched && r.engine === 'claude' && <Log id={r.id} live={isActive(r)} />}
    </li>
  );
}

/** What the bar says without opening it: the proposal to look at next, else who works; null: nothing goes on. */
function Now({ runs, onWatch }: { runs: Run[]; onWatch: ((id: string) => void) | null }) {
  const proposals = runs.filter((r) => r.state === 'proposal');
  const next = proposals.at(-1);
  if (next) {
    return (
      <>
        <span class="run-face">
          <Icon name="proposal" size={18} />
        </span>
        <div class="grow">
          <b>
            {next.issue.key} has a proposal{proposals.length > 1 && <span class="faint">, {proposals.length - 1} more after it</span>}
          </b>
          <span>{proposalWords(next.proposal?.changes ?? [])}. Nothing is written to Jira until you apply it.</span>
        </div>
        <button class="btn ghost" onClick={() => void dismiss(next)}>
          Dismiss
        </button>
        <button class="btn you" onClick={() => reviewRun.emit(next.id)}>
          Look and apply
        </button>
      </>
    );
  }
  const working = runs.filter((r) => r.engine === 'claude' && isActive(r));
  const one = working.at(-1);
  if (!one) return null;
  return (
    <>
      <span class="run-face work">
        <Icon name="working" size={18} />
      </span>
      <div class="grow">
        <b>{working.length === 1 ? `An agent works on ${one.issue.key}` : `${working.length} agents work on your cards`}</b>
        <span>{working.length === 1 ? `${one.status.charAt(0).toUpperCase()}${one.status.slice(1)}` : working.map((r) => r.issue.key).join(', ')}</span>
      </div>
      {onWatch && (
        <button class="btn" onClick={() => onWatch(one.id)}>
          Watch
        </button>
      )}
    </>
  );
}

export function Runs() {
  const [runs, setRuns] = useState<Run[]>(latest);
  const [open, setOpen] = useState(false);
  const [watched, setWatched] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(startItem.startsWith('run:') ? startItem.slice(4) : null);

  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    // Often while an agent works, seldom otherwise, and never in a hidden tab.
    const load = async (): Promise<void> => {
      clearTimeout(t);
      if (stop) return;
      const r = document.visibilityState === 'visible' ? await call('runs', {}).catch(() => null) : null;
      if (stop) return;
      if (r) {
        const before = new Map(latest.map((x) => [x.id, x.state]));
        const proposals = (list: Run[]): number => list.filter((x) => x.state === 'proposal').length;
        if (proposals(r) !== proposals(latest)) newsChanged();
        latest = r;
        setRuns(r);
        feed.emit(r);
        // A proposal just ready, or a task just over, changes nothing in Jira yet; an applied one does.
        for (const x of r) if (x.state === 'applied' && before.has(x.id) && before.get(x.id) !== 'applied') issueChanged.emit(x.issue.key);
      }
      t = setTimeout(() => void load(), (r ?? []).some(isActive) ? 2000 : 15_000);
    };
    const shown = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    document.addEventListener('visibilitychange', shown);
    const off = [runStarted.on(() => void load()), runsChanged.on(() => void load()), reviewRun.on(setReviewing)];
    return () => {
      stop = true;
      clearTimeout(t);
      document.removeEventListener('visibilitychange', shown);
      off.forEach((f) => f());
    };
  }, []);

  const shownReview = runs.find((r) => r.id === reviewing);
  const review = shownReview && <ProposalDialog run={shownReview} onClose={() => (setReviewing(null), runsChanged.emit())} onApplied={(key) => issueChanged.emit(key)} />;
  if (!runs.length) return review ?? null;
  const busy = runs.some((r) => r.state === 'proposal' || (r.engine === 'claude' && isActive(r)));

  return (
    <section class={`dock ${busy || open ? '' : 'quiet'}`} aria-label="Agent runs">
      {open && (
        <ul class="runs-list">
          {runs.map((r) => (
            <RunRow key={r.id} run={r} watched={watched === r.id} watch={setWatched} />
          ))}
        </ul>
      )}
      <div class="dock-row">
        <Now runs={runs} onWatch={open ? null : (id) => (setOpen(true), setWatched(id))} />
        <button class="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide the runs' : plural(runs.length, 'run')}
          <Icon name={open ? 'down' : 'up'} size={14} />
        </button>
      </div>
      {review}
    </section>
  );
}
