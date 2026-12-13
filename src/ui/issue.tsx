// An issue opened from the board: everything Jira has of it, its fields set in place, and its agents.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

import { AGENT_CHECKS, CHECKS } from '../shared/agents';
import type { Card, FieldEdit, Issue, IssueMeta, Person, Scenario, SuggestMode } from '../shared/api';
import { Rich } from './adf';
import { AgentDialog } from './agent';
import { call, openLink } from './api';
import { ago, attempt, Avatar, confirm, copy, Icon, issueChanged, Menu, MenuItem, openIssue, runStarted, toast } from './components';
import { missing } from './filter';
import { usePrefs } from './prefs';
import { reviewRun, useRuns } from './runs';

const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : '—');
const size = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const list = (v: string): string[] => v.split(',').map((x) => x.trim()).filter(Boolean);

function Side({ label, children, onEdit }: { label: string; children: ComponentChildren; onEdit?: (() => void) | undefined }) {
  return (
    <div class="side-row">
      <span class="side-label">{label}</span>
      <span class="side-value">
        {children}
        {onEdit && (
          <button class="btn ghost sm icon edit-btn" aria-label={`Edit ${label}`} title={`Edit ${label}`} onClick={onEdit}>
            <Icon name="edit" size={12} />
          </button>
        )}
      </span>
    </div>
  );
}

function AssigneePicker({ issue, onPick }: { issue: Issue; onPick: (p: Person | null) => void }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    const t = setTimeout(() => void call('users', { key: issue.key, query }).then(setPeople, () => setPeople([])), 250);
    return () => clearTimeout(t);
  }, [query, issue.key]);
  return (
    <Menu label={<span>Change</span>}>
      {(close) => (
        <>
          <div class="menu-search">
            <input class="input sm" placeholder="Find a person" value={query} onInput={(e) => setQuery(e.currentTarget.value)} autoFocus />
          </div>
          <div class="menu-scroll">
            <MenuItem
              title="Unassigned"
              onClick={() => {
                close();
                onPick(null);
              }}
            />
            {people.map((p) => (
              <MenuItem
                key={p.accountId}
                title={p.name}
                onClick={() => {
                  close();
                  onPick(p);
                }}
              />
            ))}
          </div>
        </>
      )}
    </Menu>
  );
}

/** One rich text and its editor: Markdown, which the server turns into Jira's format. */
function RichEdit({ title, markdown, lossy, onSave, onCancel }: { title: string; markdown: string; lossy: string[]; onSave: (md: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(markdown);
  const [busy, setBusy] = useState(false);
  return (
    <div class="rich-edit">
      {lossy.length > 0 && <div class="banner">This {title.toLowerCase()} holds what Markdown cannot keep ({lossy.join(', ')}): saving replaces it with the text below.</div>}
      <textarea class="input wide mono-text" rows={Math.min(24, Math.max(6, text.split('\n').length + 2))} value={text} onInput={(e) => setText(e.currentTarget.value)} autoFocus />
      <div class="row">
        <span class="small faint">Markdown: headings, lists, **bold**, `code`, links, tables.</span>
        <span class="grow" />
        <button class="btn ghost sm" onClick={onCancel}>
          Cancel
        </button>
        <button
          class="btn primary sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onSave(text);
            setBusy(false);
          }}
        >
          Save
        </button>
      </div>
    </div>
  );
}

type Editing = 'summary' | 'description' | 'acceptance' | 'labels' | 'components' | 'estimate' | 'fixVersions' | 'dueDate' | null;

export function IssueView({ issueKey, board, me, onClose }: { issueKey: string; board: number | null; me: Person | null; onClose: () => void }) {
  const [prefs, setPrefs] = usePrefs();
  const [issue, setIssue] = useState<Issue | null>(null);
  const [meta, setMeta] = useState<IssueMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [draft, setDraft] = useState('');
  const [comment, setComment] = useState('');
  const [tab, setTab] = useState<'comments' | 'history'>('comments');
  const [agent, setAgent] = useState<SuggestMode | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null);
  const runs = useRuns();

  const load = async (): Promise<void> => {
    try {
      const [i, m] = await Promise.all([call('issue', { key: issueKey, board }), call('issueMeta', { key: issueKey, board }).catch(() => null)]);
      setIssue(i);
      setMeta(m);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    setIssue(null);
    setEditing(null);
    void load();
    const off = issueChanged.on((k) => k === issueKey && void load());
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('.backdrop')) onClose();
    };
    document.addEventListener('keydown', esc);
    return () => {
      off();
      document.removeEventListener('keydown', esc);
    };
  }, [issueKey]);

  const save = async (edits: FieldEdit[]): Promise<boolean> => {
    const r = await attempt(() => call('update', { key: issueKey, board, edits }));
    if (!r) return false;
    const bad = r.filter((o) => !o.ok);
    if (bad.length) toast('bad', `${issueKey}: not saved`, bad.map((o) => o.message));
    else toast('ok', `${issueKey}: ${r.map((o) => o.message).join(', ')}`);
    setEditing(null);
    issueChanged.emit(issueKey);
    return !bad.length;
  };

  const transition = async (id: string): Promise<void> => {
    const r = await attempt(() => call('transition', { key: issueKey, id }));
    if (r) {
      toast('ok', `${issueKey} → ${r.status.name}`);
      issueChanged.emit(issueKey);
    }
  };

  const postComment = async (): Promise<void> => {
    const r = await attempt(() => call('comment', { key: issueKey, markdown: comment }));
    if (r) {
      setComment('');
      issueChanged.emit(issueKey);
    }
  };

  const startTask = async (s: Scenario): Promise<void> => {
    if (!(await confirm({ title: `Start ${s.label} on ${issueKey}?`, body: <p>{s.description || 'A Claudestrator task on this issue.'} The task runs in Claudestrator and stops at its checkpoints for you.</p>, ok: 'Start' }))) return;
    const r = await attempt(() => call('startTask', { key: issueKey, scenario: s.id }));
    if (r) {
      setPrefs({ ...prefs, scenario: s.id });
      toast('ok', `${issueKey}: ${r.status}`);
      runStarted.emit(r.id);
    }
  };

  const mine = runs.filter((r) => r.issue.key === issueKey);
  const pending = mine.find((r) => r.state === 'proposal');
  const working = mine.find((r) => r.state === 'running' || r.state === 'queued');

  return (
    <div class="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class="drawer" role="dialog" aria-modal="true" aria-label={issueKey}>
        <header class="drawer-head">
          <span class="crumbs">
            {issue?.parent && (
              <>
                <a onClick={() => openIssue.emit(issue.parent!.key)}>{issue.parent.key}</a> /{' '}
              </>
            )}
            <a onClick={() => copy(issueKey)} title="Copy the key">
              {issueKey}
            </a>
          </span>
          {issue && <span class="faint small">{issue.type.name}</span>}
          <span class="grow" />
          {working && (
            <span class="badge info plain">
              <span class="spinner tiny" />
              agent working
            </span>
          )}
          {pending && (
            <button class="btn sm primary" onClick={() => reviewRun.emit(pending.id)}>
              Review proposal
            </button>
          )}
          {issue && (
            <Menu
              label={
                <>
                  <Icon name="spark" size={14} />
                  Agents
                </>
              }
            >
              {(close) => (
                <>
                  <h6>Claude Code · nothing is written before you apply</h6>
                  <MenuItem title="Fill empty fields…" hint={`${missing(issue, AGENT_CHECKS).length ? `Empty now: ${missing(issue, AGENT_CHECKS).map((c) => CHECKS.find((x) => x.id === c)?.label).join(', ')}` : 'Nothing empty: pick the fields to rewrite'}`} onClick={() => (close(), setAgent('fill'))} />
                  <MenuItem title="Ask the agent…" hint="Say what to change, in your words" onClick={() => (close(), setAgent('ask'))} />
                  <MenuItem title="Split into sub-tasks…" hint="Sub-tasks that together deliver it" disabled={issue.type.subtask} onClick={() => (close(), setAgent('split'))} />
                  <hr />
                  <h6>Claudestrator</h6>
                  {scenarios === null ? (
                    <MenuItem title="Show scenarios" hint="Implement, check readiness, groom: a task in Claudestrator" onClick={() => void call('scenarios', {}).then(setScenarios, (e: unknown) => toast('bad', e instanceof Error ? e.message : String(e)))} />
                  ) : scenarios.length ? (
                    scenarios.map((s) => <MenuItem key={s.id} title={`${s.id === prefs.scenario ? '★ ' : ''}${s.label}`} hint={s.description} onClick={() => (close(), void startTask(s))} />)
                  ) : (
                    <p class="small faint menu-note">Claudestrator is not installed, or lists no scenario for issues.</p>
                  )}
                </>
              )}
            </Menu>
          )}
          {issue && (
            <button class="btn sm" onClick={() => openLink(issue.url)}>
              <Icon name="external" size={14} />
              Jira
            </button>
          )}
          <button class="btn ghost sm icon" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </header>
        {error && <div class="banner bad">{error}</div>}
        {!issue && !error && (
          <div class="drawer-loading">
            <span class="spinner" />
          </div>
        )}
        {issue && (
          <div class="drawer-body">
            <div class="drawer-main">
              {editing === 'summary' ? (
                <form
                  class="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save([{ field: 'summary', value: draft }]);
                  }}
                >
                  <input class="input wide summary-input" value={draft} onInput={(e) => setDraft(e.currentTarget.value)} autoFocus />
                  <button class="btn primary sm" type="submit" disabled={!draft.trim()}>
                    Save
                  </button>
                  <button class="btn ghost sm" type="button" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <h2 class="issue-summary" onDblClick={() => meta?.editable.summary && (setDraft(issue.summary), setEditing('summary'))} title={meta?.editable.summary ? 'Double-click to edit' : undefined}>
                  {issue.summary}
                  {meta?.editable.summary && (
                    <button class="btn ghost sm icon edit-btn" aria-label="Edit summary" onClick={() => (setDraft(issue.summary), setEditing('summary'))}>
                      <Icon name="edit" size={13} />
                    </button>
                  )}
                </h2>
              )}
              {missing(issue, prefs.required).length > 0 && (
                <div class="missing-bar">
                  <span>
                    Empty: <b>{missing(issue, prefs.required).map((c) => CHECKS.find((x) => x.id === c)?.label).join(', ')}</b>
                  </span>
                  <span class="grow" />
                  <button class="btn sm primary" onClick={() => setAgent('fill')}>
                    <Icon name="spark" size={13} />
                    Fill with an agent
                  </button>
                </div>
              )}
              <section class="block">
                <h4>
                  Description
                  {meta?.editable.description && editing !== 'description' && (
                    <button class="btn ghost sm icon edit-btn" aria-label="Edit description" onClick={() => setEditing('description')}>
                      <Icon name="edit" size={13} />
                    </button>
                  )}
                </h4>
                {editing === 'description' ? <RichEdit title="Description" markdown={issue.edit.description} lossy={issue.edit.lossy} onCancel={() => setEditing(null)} onSave={async (md) => void (await save([{ field: 'description', markdown: md }]))} /> : <Rich doc={issue.description} empty="No description" />}
              </section>
              <section class="block">
                <h4>
                  Acceptance criteria {!issue.edit.acceptanceField && <span class="faint small">(a section of the description)</span>}
                  {meta?.editable.acceptance && editing !== 'acceptance' && (
                    <button class="btn ghost sm icon edit-btn" aria-label="Edit acceptance criteria" onClick={() => setEditing('acceptance')}>
                      <Icon name="edit" size={13} />
                    </button>
                  )}
                </h4>
                {editing === 'acceptance' ? <RichEdit title="Acceptance criteria" markdown={issue.edit.acceptance} lossy={[]} onCancel={() => setEditing(null)} onSave={async (md) => void (await save([{ field: 'acceptance', markdown: md }]))} /> : issue.edit.acceptanceField ? <Rich doc={issue.acceptance} empty="No acceptance criteria" /> : issue.filled.acceptance ? <p class="faint small">In the description above.</p> : <p class="faint">No acceptance criteria</p>}
              </section>
              {issue.environment && (
                <section class="block">
                  <h4>Environment</h4>
                  <Rich doc={issue.environment} />
                </section>
              )}
              {issue.subtaskList.length > 0 && (
                <section class="block">
                  <h4>
                    Sub-tasks <span class="faint small">{issue.subtasks.done}/{issue.subtasks.total} done</span>
                  </h4>
                  <ul class="issue-list">
                    {issue.subtaskList.map((s) => (
                      <li key={s.key}>
                        <a onClick={() => openIssue.emit(s.key)}>{s.key}</a> {s.summary}
                        <span class="grow" />
                        {s.status && <span class={`status-pill ${s.status.category}`}>{s.status.name}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {issue.links.length > 0 && (
                <section class="block">
                  <h4>Linked issues</h4>
                  <ul class="issue-list">
                    {issue.links.map((l, i) => (
                      <li key={`${l.key}-${i}`}>
                        <span class="faint small link-rel">{l.relation}</span>
                        <a onClick={() => openIssue.emit(l.key)}>{l.key}</a> {l.summary}
                        <span class="grow" />
                        {l.status && <span class={`status-pill ${l.status.category}`}>{l.status.name}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {issue.attachments.length > 0 && (
                <section class="block">
                  <h4>Attachments</h4>
                  <ul class="issue-list">
                    {issue.attachments.map((a) => (
                      <li key={a.id}>
                        <Icon name="clip" size={13} />
                        <a onClick={() => openLink(`${new URL(issue.url).origin}/secure/attachment/${a.id}/${encodeURIComponent(a.filename)}`)}>{a.filename}</a>
                        <span class="faint small">
                          {size(a.size)} · {a.author?.name ?? ''} · {ago(a.created)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section class="block">
                <div class="segments small-seg" role="tablist">
                  <button class="segment" role="tab" aria-selected={tab === 'comments'} onClick={() => setTab('comments')}>
                    Comments <span class="count">{issue.comments.length}</span>
                  </button>
                  <button class="segment" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
                    History <span class="count">{issue.history.length}</span>
                  </button>
                </div>
                {tab === 'comments' && (
                  <>
                    <div class="comment-new">
                      <Avatar name={me?.name ?? null} size={28} />
                      <div class="grow">
                        <textarea class="input wide" rows={comment ? 4 : 2} placeholder="Add a comment (Markdown)" value={comment} onInput={(e) => setComment(e.currentTarget.value)} />
                        {comment.trim() && (
                          <div class="row" style={{ marginTop: '6px' }}>
                            <span class="grow" />
                            <button class="btn ghost sm" onClick={() => setComment('')}>
                              Cancel
                            </button>
                            <button class="btn primary sm" onClick={() => void postComment()}>
                              Comment
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    {[...issue.comments].reverse().map((c) => (
                      <div class="comment" key={c.id}>
                        <Avatar name={c.author?.name ?? null} size={28} />
                        <div class="grow">
                          <div class="comment-head">
                            <b>{c.author?.name ?? 'Someone'}</b> <span class="faint small" title={when(c.created)}>{ago(c.created)}</span>
                            {c.updated && c.updated !== c.created && <span class="faint small"> · edited</span>}
                          </div>
                          <Rich doc={c.body} />
                        </div>
                      </div>
                    ))}
                  </>
                )}
                {tab === 'history' &&
                  issue.history.map((h, i) => (
                    <div class="change-row" key={i}>
                      <Avatar name={h.author?.name ?? null} size={22} />
                      <div class="grow">
                        <b>{h.author?.name ?? 'Someone'}</b> <span class="faint small">{ago(h.created)}</span>
                        {h.items.map((it, j) => (
                          <div class="small" key={j}>
                            <span class="muted">{it.field}</span>: <s class="faint">{it.from || '—'}</s> → {it.to || '—'}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
              </section>
            </div>
            <div class="drawer-side">
              <div class="status-row">
                {meta && meta.transitions.length ? (
                  <select class={`input status-select ${issue.status.category}`} value="" onChange={(e) => e.currentTarget.value && void transition(e.currentTarget.value)} aria-label="Status">
                    <option value="">{issue.status.name} ▾</option>
                    {meta.transitions.map((t) => (
                      <option value={t.id} key={t.id}>
                        {t.name}
                        {t.name !== t.to.name ? ` → ${t.to.name}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span class={`status-pill big ${issue.status.category}`}>{issue.status.name}</span>
                )}
                {issue.resolution && <span class="faint small">{issue.resolution}</span>}
              </div>
              <div class="side">
                <Side label="Assignee">
                  <Avatar name={issue.assignee?.name ?? null} />
                  <span>{issue.assignee?.name ?? 'Unassigned'}</span>
                  <span class="grow" />
                  {me && issue.assignee?.accountId !== me.accountId && (
                    <button class="btn ghost sm" onClick={() => void save([{ field: 'assignee', accountId: me.accountId }])}>
                      Me
                    </button>
                  )}
                  <AssigneePicker issue={issue} onPick={(p) => void save([{ field: 'assignee', accountId: p?.accountId ?? null }])} />
                </Side>
                <Side label="Reporter">
                  <Avatar name={issue.reporter?.name ?? null} />
                  <span>{issue.reporter?.name ?? '—'}</span>
                </Side>
                <Side label="Priority">
                  {meta?.editable.priority && meta.priorities.length ? (
                    <select class="input sm" value={issue.priority ?? ''} onChange={(e) => void save([{ field: 'priority', value: e.currentTarget.value }])} aria-label="Priority">
                      {!issue.priority && <option value="">—</option>}
                      {meta.priorities.map((p) => (
                        <option value={p} key={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span>{issue.priority ?? '—'}</span>
                  )}
                </Side>
                <ListSide label="Labels" field="labels" values={issue.labels} editable={meta?.editable.labels ?? false} editing={editing} setEditing={setEditing} draft={draft} setDraft={setDraft} save={save} />
                {editing === 'components' && meta ? (
                  <Side label="Components">
                    <MultiPick options={meta.components} value={issue.components} onSave={(v) => void save([{ field: 'components', value: v }])} onCancel={() => setEditing(null)} />
                  </Side>
                ) : (
                  <Side label="Components" onEdit={meta?.editable.components ? () => setEditing('components') : undefined}>
                    {issue.components.length ? issue.components.map((c) => <span class="label" key={c}>{c}</span>) : <span class="faint">None</span>}
                  </Side>
                )}
                <Side label="Estimate" onEdit={meta?.editable.estimate && editing !== 'estimate' ? () => (setDraft(issue.estimate === null ? '' : String(issue.estimate)), setEditing('estimate')) : undefined}>
                  {editing === 'estimate' ? (
                    <form
                      class="row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void save([{ field: 'estimate', value: draft.trim() === '' ? null : Number(draft) }]);
                      }}
                    >
                      <input class="input sm" type="number" min={0} step="0.5" value={draft} onInput={(e) => setDraft(e.currentTarget.value)} autoFocus style={{ width: '80px' }} />
                      <button class="btn primary sm" type="submit">
                        Save
                      </button>
                      <button class="btn ghost sm" type="button" onClick={() => setEditing(null)}>
                        ✕
                      </button>
                    </form>
                  ) : issue.estimate !== null ? (
                    <span class="points">{issue.estimate}</span>
                  ) : (
                    <span class="faint">None</span>
                  )}
                </Side>
                {editing === 'fixVersions' && meta ? (
                  <Side label="Fix versions">
                    <MultiPick options={meta.versions} value={issue.fixVersions} onSave={(v) => void save([{ field: 'fixVersions', value: v }])} onCancel={() => setEditing(null)} />
                  </Side>
                ) : (
                  <Side label="Fix versions" onEdit={meta?.editable.fixVersions ? () => setEditing('fixVersions') : undefined}>
                    {issue.fixVersions.length ? issue.fixVersions.join(', ') : <span class="faint">None</span>}
                  </Side>
                )}
                <Side label="Sprint">{issue.sprint ?? <span class="faint">None</span>}</Side>
                <Side label="Parent">{issue.parent ? <a onClick={() => openIssue.emit(issue.parent!.key)}>{`${issue.parent.key} ${issue.parent.summary}`}</a> : <span class="faint">None</span>}</Side>
                <Side label="Due date">
                  {meta?.editable.dueDate ? <input class="input sm" type="date" value={issue.dueDate ?? ''} onChange={(e) => void save([{ field: 'dueDate', value: e.currentTarget.value || null }])} aria-label="Due date" /> : (issue.dueDate ?? <span class="faint">None</span>)}
                </Side>
                <Side label="Project">{`${issue.project.key} ${issue.project.name}`}</Side>
                {issue.others.map((o) => (
                  <Side label={o.name} key={o.id}>
                    <span class="other-value">{o.text}</span>
                  </Side>
                ))}
                <Side label="Watchers">{issue.watchers}</Side>
              </div>
              <div class="dates small faint">
                <div>Created {when(issue.created)}</div>
                <div>Updated {when(issue.updated)}</div>
              </div>
            </div>
          </div>
        )}
        {agent && issue && <AgentDialog cards={[issue as Card]} board={board} initial={agent} onClose={() => setAgent(null)} />}
      </div>
    </div>
  );
}

function ListSide({ label, field, values, editable, editing, setEditing, draft, setDraft, save }: { label: string; field: 'labels'; values: string[]; editable: boolean; editing: Editing; setEditing: (e: Editing) => void; draft: string; setDraft: (s: string) => void; save: (e: FieldEdit[]) => Promise<boolean> }) {
  if (editing === field) {
    return (
      <Side label={label}>
        <form
          class="row grow"
          onSubmit={(e) => {
            e.preventDefault();
            void save([{ field, value: list(draft) }]);
          }}
        >
          <input class="input sm grow" value={draft} placeholder="comma, separated" onInput={(e) => setDraft(e.currentTarget.value)} autoFocus />
          <button class="btn primary sm" type="submit">
            Save
          </button>
          <button class="btn ghost sm" type="button" onClick={() => setEditing(null)}>
            ✕
          </button>
        </form>
      </Side>
    );
  }
  return (
    <Side label={label} onEdit={editable ? () => (setDraft(values.join(', ')), setEditing(field)) : undefined}>
      {values.length ? values.map((v) => <span class="label" key={v}>{v}</span>) : <span class="faint">None</span>}
    </Side>
  );
}

function MultiPick({ options, value, onSave, onCancel }: { options: string[]; value: string[]; onSave: (v: string[]) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState(new Set(value));
  const all = [...new Set([...options, ...value])];
  return (
    <div class="multi-pick">
      {!all.length && <span class="faint small">Jira offers none here</span>}
      {all.map((o) => (
        <label class="check menu-check" key={o}>
          <input
            type="checkbox"
            checked={picked.has(o)}
            onChange={(e) => {
              const next = new Set(picked);
              if (e.currentTarget.checked) next.add(o);
              else next.delete(o);
              setPicked(next);
            }}
          />
          {o}
        </label>
      ))}
      <div class="row">
        <button class="btn primary sm" onClick={() => onSave([...picked])}>
          Save
        </button>
        <button class="btn ghost sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
