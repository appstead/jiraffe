// The agents' runs, at the bottom of the page: their state, a log that follows them, the proposals to review. The
// latest list is shared with the board, which marks the cards an agent works on.
import { useEffect, useRef, useState } from 'preact/hooks';

import type { Run } from '../shared/api';
import { call, embedded, openLink } from './api';
import { ProposalDialog } from './agent';
import { ago, attempt, channel, confirm, Icon, issueChanged, openIssue, runStarted } from './components';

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
      return (
        <span class="badge info plain">
          <span class="spinner tiny" />
          running
        </span>
      );
    case 'proposal':
      return <span class="badge warn">to review</span>;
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

export function Runs() {
  const [runs, setRuns] = useState<Run[]>(latest);
  const [open, setOpen] = useState(false);
  const [watched, setWatched] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);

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
        latest = r;
        setRuns(r);
        feed.emit(r);
        // A proposal just ready, or a task just over, changes nothing in Jira yet; an applied one does.
        for (const x of r) if (x.state === 'applied' && before.get(x.id) !== 'applied') issueChanged.emit(x.issue.key);
      }
      const busy = (r ?? []).some((x) => x.state === 'running' || x.state === 'queued');
      t = setTimeout(() => void load(), busy ? 2000 : 15_000);
    };
    const shown = (): void => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    document.addEventListener('visibilitychange', shown);
    const offStarted = runStarted.on((id) => {
      setOpen(true);
      setWatched(id);
      void load();
    });
    const offReview = reviewRun.on((id) => setReviewing(id));
    return () => {
      stop = true;
      clearTimeout(t);
      document.removeEventListener('visibilitychange', shown);
      offStarted();
      offReview();
    };
  }, []);

  const shownReview = runs.find((r) => r.id === reviewing);
  const review = shownReview && <ProposalDialog run={shownReview} onClose={() => setReviewing(null)} onApplied={(key) => issueChanged.emit(key)} />;
  if (!runs.length) return review ?? null;
  const active = runs.filter((r) => r.state === 'running' || r.state === 'queued').length;
  const toReview = runs.filter((r) => r.state === 'proposal').length;

  const dismiss = async (r: Run): Promise<void> => {
    if (r.state === 'proposal' && !(await confirm({ title: 'Discard this proposal?', body: <p>Nothing of it was written to Jira; dismissing it forgets it.</p>, ok: 'Discard', danger: true }))) return;
    await attempt(() => call('dismissRun', { id: r.id }));
    if (watched === r.id) setWatched(null);
  };
  const openTask = (r: Run): void => {
    if (embedded && r.taskId) window.parent.postMessage({ type: 'claudestrator:open-task', taskId: r.taskId }, '*');
  };

  return (
    <section class="runs" aria-label="Agent runs">
      <div class="runs-head" onClick={() => setOpen(!open)}>
        <Icon name="spark" />
        <b>Agents</b>
        <span class="muted small">
          {active ? `${active} working` : 'none working'}
          {toReview ? ` · ${toReview} to review` : ''} · {runs.length} in this session
        </span>
        <span class="grow" />
        <Icon name={open ? 'down' : 'chevron'} />
      </div>
      {open && (
        <div class="runs-list">
          {runs.map((r) => (
            <div key={r.id}>
              <div class="run">
                <StateBadge run={r} />
                <div class="what">
                  <div class="ellipsis">
                    <b>{r.kind === 'task' ? `Claudestrator · ${r.scenario ?? ''}` : KIND[r.mode ?? 'fill']}</b>{' '}
                    <a onClick={() => openIssue.emit(r.issue.key)}>{r.issue.key}</a> <span class="muted">{r.issue.summary}</span>
                  </div>
                  <div class="small muted ellipsis" title={r.status}>
                    {r.engine === 'claudestrator' ? `task ${r.taskId ?? ''} · ` : 'Claude Code · '}
                    {r.status} · {ago(r.startedAt)}
                  </div>
                </div>
                {(r.state === 'proposal' || ((r.state === 'done' || r.state === 'applied') && r.proposal)) && (
                  <button class={`btn sm ${r.state === 'proposal' ? 'primary' : ''}`} onClick={() => setReviewing(r.id)}>
                    {r.state === 'proposal' ? 'Review…' : 'Notes'}
                  </button>
                )}
                {r.engine === 'claudestrator' && embedded && r.taskId && (
                  <button class="btn sm" onClick={() => openTask(r)}>
                    Open task
                  </button>
                )}
                {r.engine === 'claude' && (
                  <button class="btn ghost sm" aria-pressed={watched === r.id} onClick={() => setWatched(watched === r.id ? null : r.id)}>
                    {watched === r.id ? 'Hide log' : 'Log'}
                  </button>
                )}
                <button class="btn ghost sm icon" title="Open in Jira" aria-label="Open in Jira" onClick={() => openLink(r.issue.url)}>
                  <Icon name="external" size={14} />
                </button>
                {r.state === 'running' || r.state === 'queued' ? (
                  <button class="btn ghost sm" onClick={() => void attempt(() => call('stopRun', { id: r.id }))}>
                    <Icon name="stop" size={13} />
                    Stop
                  </button>
                ) : (
                  <button class="btn ghost sm icon" title="Dismiss" aria-label="Dismiss" onClick={() => void dismiss(r)}>
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
              {watched === r.id && r.engine === 'claude' && <Log id={r.id} live={r.state === 'running' || r.state === 'queued'} />}
            </div>
          ))}
        </div>
      )}
      {review}
    </section>
  );
}
