// Asking an agent about issues, and reviewing what it proposes: each change shown beside what is there now, picked
// and edited by the person, written to Jira only by Apply.
import { useState } from 'preact/hooks';

import { AGENT_CHECKS, CHECKS, EFFORTS, MODELS } from '../shared/agents';
import type { Card, Check, Effort, Outcome, Proposed, Run, SuggestMode } from '../shared/api';
import { call } from './api';
import { attempt, Dialog, runStarted, toast } from './components';
import { missing } from './filter';
import { usePrefs } from './prefs';

export function ModelPicker() {
  const [prefs, setPrefs] = usePrefs();
  return (
    <div class="row model-picker">
      <select class="input sm" aria-label="Model" value={prefs.agent.model} onChange={(e) => setPrefs({ ...prefs, agent: { ...prefs.agent, model: e.currentTarget.value } })}>
        {MODELS.map((m) => (
          <option value={m.id} key={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      <select class="input sm" aria-label="Effort" value={prefs.agent.effort} onChange={(e) => setPrefs({ ...prefs, agent: { ...prefs.agent, effort: e.currentTarget.value as Effort } })}>
        {EFFORTS.map((x) => (
          <option value={x} key={x}>
            {x}
          </option>
        ))}
      </select>
      <label class="check" title="The agent reads the code of the workspace (read-only) before it proposes: slower, closer to how things are">
        <input type="checkbox" checked={prefs.grounded} onChange={(e) => setPrefs({ ...prefs, grounded: e.currentTarget.checked })} />
        Read the code
      </label>
    </div>
  );
}

const MODES: { id: SuggestMode; label: string; hint: string }[] = [
  { id: 'fill', label: 'Fill empty fields', hint: 'Writes what the cards lack: description, acceptance criteria, estimate, components, labels, priority' },
  { id: 'ask', label: 'Ask the agent', hint: 'Say what to change: rewrite the description, add edge cases to the criteria, ask the reporter…' },
  { id: 'split', label: 'Split into sub-tasks', hint: 'Proposes sub-tasks that together deliver the issue' },
];

/** What the agent is asked: for one card, or for many (fill only). */
export function AgentDialog({ cards, board, initial = 'fill', onClose }: { cards: Card[]; board: number | null; initial?: SuggestMode; onClose: () => void }) {
  const [prefs] = usePrefs();
  const many = cards.length > 1;
  const [mode, setMode] = useState<SuggestMode>(many ? 'fill' : initial);
  const lacking = [...new Set(cards.flatMap((c) => missing(c, AGENT_CHECKS)))];
  const [fields, setFields] = useState<Check[]>(lacking.length ? lacking : ['description', 'acceptance']);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const can = mode === 'ask' ? instruction.trim().length > 0 : mode === 'fill' ? fields.length > 0 : true;

  const start = async (): Promise<void> => {
    setBusy(true);
    const request = { mode, fields: mode === 'fill' ? fields : [], instruction, grounded: prefs.grounded, board, options: prefs.agent };
    const first = cards[0]!;
    const runs = await attempt(async () => (many ? call('suggestMany', { keys: cards.map((c) => c.key), request }) : [await call('suggest', { key: first.key, ...request })]));
    setBusy(false);
    if (!runs) return;
    toast('ok', runs.length === 1 ? `The agent works on ${runs[0]!.issue.key}` : `${runs.length} agents queued`);
    if (runs[0]) runStarted.emit(runs[0].id);
    onClose();
  };

  return (
    <Dialog
      title={many ? `Agents for ${cards.length} cards` : `Agent for ${cards[0]?.key ?? ''}`}
      wide
      onClose={onClose}
      actions={
        <>
          <ModelPicker />
          <span class="grow" />
          <button class="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button class="btn primary" disabled={!can || busy} onClick={() => void start()}>
            {busy ? 'Starting…' : 'Start'}
          </button>
        </>
      }
    >
      {!many && (
        <div class="segments" role="tablist">
          {MODES.map((m) => (
            <button class="segment" role="tab" aria-selected={mode === m.id} key={m.id} onClick={() => setMode(m.id)} title={m.hint}>
              {m.label}
            </button>
          ))}
        </div>
      )}
      <p class="muted">{MODES.find((m) => m.id === mode)?.hint}. Nothing is written to Jira until you review the proposal and apply it.</p>
      {mode === 'fill' && (
        <div class="check-grid">
          {CHECKS.filter((c) => AGENT_CHECKS.includes(c.id)).map((c) => (
            <label class="check" key={c.id}>
              <input type="checkbox" checked={fields.includes(c.id)} onChange={(e) => setFields(e.currentTarget.checked ? [...fields, c.id] : fields.filter((f) => f !== c.id))} />
              {c.label}
              {lacking.includes(c.id) && <span class="badge warn plain">empty</span>}
            </label>
          ))}
        </div>
      )}
      {many && <p class="small faint">Each card gets only the fields it lacks of these; cards that lack none are skipped.</p>}
      <textarea
        class="input"
        rows={mode === 'ask' ? 5 : 3}
        placeholder={mode === 'ask' ? 'What should the agent do with this issue?' : 'Anything the agent should know (optional)'}
        value={instruction}
        onInput={(e) => setInstruction(e.currentTarget.value)}
        autoFocus={mode === 'ask'}
      />
    </Dialog>
  );
}

const LABEL: Record<Proposed['field'], string> = { summary: 'Summary', description: 'Description', acceptance: 'Acceptance criteria', estimate: 'Estimate', labels: 'Labels', components: 'Components', priority: 'Priority', comment: 'Comment', subtasks: 'Sub-tasks' };

const listText = (v: readonly string[]): string => v.join(', ');
const parseList = (v: string): string[] => v.split(',').map((x) => x.trim()).filter(Boolean);

function Before({ change }: { change: Proposed }) {
  switch (change.field) {
    case 'summary':
    case 'description':
    case 'acceptance':
      return <pre class="before">{change.before || '(empty)'}</pre>;
    case 'estimate':
      return <span class="faint">{change.before ?? 'none'}</span>;
    case 'labels':
    case 'components':
      return <span class="faint">{listText(change.before) || 'none'}</span>;
    case 'priority':
      return <span class="faint">{change.before ?? 'none'}</span>;
    case 'comment':
    case 'subtasks':
      return null;
    default: {
      const never: never = change;
      return <>{String(never)}</>;
    }
  }
}

function Editor({ change, set }: { change: Proposed; set: (c: Proposed) => void }) {
  switch (change.field) {
    case 'summary':
      return <input class="input wide" value={change.after} onInput={(e) => set({ ...change, after: e.currentTarget.value })} />;
    case 'description':
    case 'acceptance':
    case 'comment':
      return <textarea class="input wide mono-text" rows={Math.min(18, Math.max(4, change.after.split('\n').length + 1))} value={change.after} onInput={(e) => set({ ...change, after: e.currentTarget.value })} />;
    case 'estimate':
      return <input class="input" type="number" min={0} step="0.5" value={change.after} onInput={(e) => set({ ...change, after: Number(e.currentTarget.value) })} />;
    case 'labels':
    case 'components':
      return <input class="input wide" value={listText(change.after)} onInput={(e) => set({ ...change, after: parseList(e.currentTarget.value) })} />;
    case 'priority':
      return <input class="input" value={change.after} onInput={(e) => set({ ...change, after: e.currentTarget.value })} />;
    case 'subtasks':
      return (
        <div class="subtask-drafts">
          {change.after.map((s, i) => (
            <div class="subtask-draft" key={i}>
              <input class="input wide" value={s.summary} placeholder="Summary" onInput={(e) => set({ ...change, after: change.after.map((x, j) => (j === i ? { ...x, summary: e.currentTarget.value } : x)) })} />
              <textarea class="input wide" rows={2} value={s.description} placeholder="Description" onInput={(e) => set({ ...change, after: change.after.map((x, j) => (j === i ? { ...x, description: e.currentTarget.value } : x)) })} />
              <button class="btn ghost sm" onClick={() => set({ ...change, after: change.after.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          ))}
        </div>
      );
    default: {
      const never: never = change;
      return <>{String(never)}</>;
    }
  }
}

/** A run's proposal, for review: pick, edit, apply. */
export function ProposalDialog({ run, onClose, onApplied }: { run: Run; onClose: () => void; onApplied?: (key: string) => void }) {
  const proposal = run.proposal;
  const [changes, setChanges] = useState<Proposed[]>(proposal?.changes ?? []);
  const [picked, setPicked] = useState<Set<string>>(new Set((proposal?.changes ?? []).map((c) => c.field)));
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  if (!proposal) return null;
  const canApply = run.state === 'proposal' && picked.size > 0 && !busy;

  const apply = async (): Promise<void> => {
    setBusy(true);
    const r = await attempt(() => call('applyRun', { id: run.id, changes: changes.filter((c) => picked.has(c.field)), confirmed: true }));
    setBusy(false);
    if (!r) return;
    setOutcomes(r.outcomes);
    const bad = r.outcomes.filter((o) => !o.ok);
    toast(bad.length ? 'bad' : 'ok', bad.length ? `${run.issue.key}: ${bad.length} of ${r.outcomes.length} not saved` : `${run.issue.key}: saved in Jira`, bad.map((o) => o.message));
    onApplied?.(run.issue.key);
    if (!bad.length) onClose();
  };

  return (
    <Dialog
      title={`${run.issue.key}: what the agent proposes`}
      wide
      onClose={onClose}
      actions={
        <>
          <span class="grow small faint">{run.state === 'proposal' ? 'Only the picked changes are written to Jira.' : run.status}</span>
          <button class="btn ghost" onClick={onClose}>
            {run.state === 'proposal' ? 'Later' : 'Close'}
          </button>
          {run.state === 'proposal' && (
            <button class="btn primary" disabled={!canApply} onClick={() => void apply()}>
              {busy ? 'Applying…' : `Apply ${picked.size} to Jira`}
            </button>
          )}
        </>
      }
    >
      <p class="issue-title">{run.issue.summary}</p>
      {proposal.notes && <div class="notes">{proposal.notes}</div>}
      {outcomes && (
        <ul class="outcomes">
          {outcomes.map((o, i) => (
            <li key={i} class={o.ok ? 'ok' : 'bad'}>
              {o.ok ? '✓' : '✗'} {o.message}
            </li>
          ))}
        </ul>
      )}
      {!changes.length && <p class="faint">Nothing to change.</p>}
      {changes.map((c) => (
        <section class="change" key={c.field}>
          <label class="change-head">
            <input
              type="checkbox"
              checked={picked.has(c.field)}
              disabled={run.state !== 'proposal'}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.currentTarget.checked) next.add(c.field);
                else next.delete(c.field);
                setPicked(next);
              }}
            />
            <b>{LABEL[c.field]}</b>
          </label>
          <div class="change-body">
            {c.field !== 'comment' && c.field !== 'subtasks' && (
              <div class="change-before">
                <span class="small faint">Now</span>
                <Before change={c} />
              </div>
            )}
            <div class="change-after">
              <span class="small faint">{c.field === 'comment' ? 'Posted as a comment' : c.field === 'subtasks' ? 'Created as sub-tasks' : 'Proposed'}</span>
              <Editor change={c} set={(next) => setChanges(changes.map((x) => (x.field === c.field ? next : x)))} />
            </div>
          </div>
        </section>
      ))}
    </Dialog>
  );
}
