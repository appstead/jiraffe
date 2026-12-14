// A board as Jira shows it: its columns, the cards in them, what each card lacks. Filters work on the page; a card
// dragged to another column goes there by a transition of its workflow; agents fill what cards lack.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { CHECKS } from '../shared/agents';
import type { Board, BoardRef, Card, Check, Column, Person, Source } from '../shared/api';
import { AgentDialog, ModelPicker } from './agent';
import { call, type Page } from './api';
import { ago, attempt, Avatar, Icon, issueChanged, Menu, MenuItem, openIssue, toast } from './components';
import { active, filterCards, missing, NO_FILTERS, peopleOf, type Filters } from './filter';
import { usePrefs } from './prefs';
import { useRuns } from './runs';
import { CARD_SCENARIOS, startTask } from './task';

const MISSING_WORD = Object.fromEntries(CHECKS.map((c) => [c.id, c.missing]));
const TYPE_HUE: Record<string, string> = { bug: 'bad', story: 'ok', task: 'info', epic: 'purple', 'sub-task': 'info', subtask: 'info' };

function TypeMark({ type }: { type: Card['type'] }) {
  const kind = TYPE_HUE[type.name.toLowerCase()] ?? 'plain';
  return (
    <span class={`type-mark ${kind}`} title={type.name}>
      {type.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const PRIORITY_MARK: Record<string, string> = { highest: '⇈', high: '↑', medium: '=', low: '↓', lowest: '⇊' };

/** A card's menu, inside Claudestrator: its scenarios started on the card's issue. A click in it does not open the card. */
function CardMenu({ cardKey }: { cardKey: string }) {
  return (
    <span class="jcard-menu" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Menu compact title={`${cardKey}: Claudestrator`} label={<Icon name="more" size={14} />}>
        {(close) => (
          <>
            <h6>Claudestrator</h6>
            {CARD_SCENARIOS.map((s) => (
              <MenuItem key={s.id} title={`Start ${s.label.toLowerCase()}`} hint={s.description} onClick={() => (close(), void startTask(cardKey, s))} />
            ))}
          </>
        )}
      </Menu>
    </span>
  );
}

function CardView({ card, required, agent, tasks, onDragStart }: { card: Card; required: readonly Check[]; agent: 'running' | 'proposal' | null; tasks: boolean; onDragStart: (key: string) => void }) {
  const lacks = missing(card, required);
  return (
    <article
      class={`jcard ${lacks.length ? 'incomplete' : ''} ${card.flagged ? 'flagged' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer?.setData('text/plain', card.key);
        onDragStart(card.key);
      }}
      onClick={() => openIssue.emit(card.key)}
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && openIssue.emit(card.key)}
      data-key={card.key}
    >
      <div class="jcard-summary">{card.summary || <span class="faint">No summary</span>}</div>
      {(card.labels.length > 0 || card.parent) && (
        <div class="jcard-tags">
          {card.parent && (
            <span class="epic" title={`${card.parent.key} ${card.parent.summary}`}>
              {card.parent.summary || card.parent.key}
            </span>
          )}
          {card.labels.slice(0, 3).map((l) => (
            <span class="label" key={l}>
              {l}
            </span>
          ))}
        </div>
      )}
      {lacks.length > 0 && (
        <div class="jcard-missing" title="Empty: an agent can fill these">
          {lacks.map((c) => (
            <span class="miss" key={c}>
              {MISSING_WORD[c]}
            </span>
          ))}
        </div>
      )}
      <div class="jcard-foot">
        <TypeMark type={card.type} />
        <span class="jcard-key">{card.key}</span>
        {card.flagged && (
          <span class="flag" title="Flagged">
            <Icon name="flag" size={12} />
          </span>
        )}
        {agent && <span class={`agent-dot ${agent}`} title={agent === 'running' ? 'An agent works on it' : 'An agent proposal waits for your review'} />}
        <span class="grow" />
        {card.subtasks.total > 0 && (
          <span class="small faint" title="Sub-tasks done">
            {card.subtasks.done}/{card.subtasks.total}
          </span>
        )}
        {card.priority && (
          <span class={`prio p-${card.priority.toLowerCase()}`} title={`Priority: ${card.priority}`}>
            {PRIORITY_MARK[card.priority.toLowerCase()] ?? '•'}
          </span>
        )}
        {card.estimate !== null && (
          <span class="points" title="Estimate">
            {card.estimate}
          </span>
        )}
        <Avatar name={card.assignee?.name ?? null} />
        {tasks && <CardMenu cardKey={card.key} />}
      </div>
    </article>
  );
}

function ColumnView({ column, cards, total, required, agents, tasks, dragging, onDrop, onDragStart, onFill }: { column: Column; cards: Card[]; total: number; required: readonly Check[]; agents: Map<string, 'running' | 'proposal'>; tasks: boolean; dragging: string | null; onDrop: (column: Column, key: string) => void; onDragStart: (key: string) => void; onFill: (cards: Card[]) => void }) {
  const [over, setOver] = useState(false);
  const incomplete = cards.filter((c) => missing(c, required).length > 0);
  return (
    <section
      class={`column ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const key = e.dataTransfer?.getData('text/plain') || dragging;
        if (key) onDrop(column, key);
      }}
      aria-label={column.name}
    >
      <header class="column-head">
        <span class="column-name">{column.name}</span>
        <span class="count">{cards.length === total ? total : `${cards.length} of ${total}`}</span>
        <span class="grow" />
        {incomplete.length > 0 && (
          <button class="btn ghost sm miss-btn" title="Agents fill what these cards lack" onClick={() => onFill(incomplete)}>
            <Icon name="spark" size={13} />
            {incomplete.length}
          </button>
        )}
      </header>
      <div class="column-cards">
        {cards.map((c) => (
          <CardView card={c} key={c.key} required={required} agent={agents.get(c.key) ?? null} tasks={tasks} onDragStart={onDragStart} />
        ))}
        {!cards.length && <div class="column-empty">{total ? 'No card matches' : 'No cards'}</div>}
      </div>
    </section>
  );
}

function PersonSelect({ label, value, people, me, unassigned, onChange }: { label: string; value: string; people: Person[]; me: string | null; unassigned: boolean; onChange: (v: string) => void }) {
  return (
    <div class="field">
      <label>{label}</label>
      <select class="input" value={value} onChange={(e) => onChange(e.currentTarget.value)} aria-label={label}>
        <option value="">Anyone</option>
        {me && <option value="me">Me</option>}
        {unassigned && <option value="none">Unassigned</option>}
        {people.map((p) => (
          <option value={p.accountId} key={p.accountId}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function BoardPicker({ current, onPick }: { current: number | null; onPick: (b: BoardRef) => void }) {
  const [query, setQuery] = useState('');
  const [boards, setBoards] = useState<BoardRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      call('boards', { query }).then(
        (b) => {
          setBoards(b);
          setError(null);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e))
      );
    }, 250);
    return () => clearTimeout(t);
  }, [query]);
  return (
    <Menu label={<span>Boards</span>} title="Pick a board">
      {(close) => (
        <>
          <div class="menu-search">
            <input class="input sm" placeholder="Find a board" value={query} onInput={(e) => setQuery(e.currentTarget.value)} autoFocus />
          </div>
          {error && <p class="small bad-text menu-note">{error}</p>}
          {!boards && !error && <p class="small faint menu-note">Loading…</p>}
          {boards && !boards.length && <p class="small faint menu-note">No board found</p>}
          <div class="menu-scroll">
            {boards?.map((b) => (
              <MenuItem
                key={b.id}
                title={`${b.id === current ? '✓ ' : ''}${b.name}`}
                hint={`${b.type}${b.project ? ` · ${b.project.key} ${b.project.name}` : ''}`}
                onClick={() => {
                  close();
                  onPick(b);
                }}
              />
            ))}
          </div>
        </>
      )}
    </Menu>
  );
}

function StatusFilter({ columns, value, onChange }: { columns: Column[]; value: string[]; onChange: (v: string[]) => void }) {
  const statuses = columns.flatMap((c) => c.statuses);
  return (
    <div class="field">
      <label>Status</label>
      <Menu label={<span>{value.length ? `${value.length} picked` : 'Any status'}</span>}>
        {() => (
          <div class="menu-scroll">
            {statuses.map((s) => (
              <label class="check menu-check" key={s.id}>
                <input type="checkbox" checked={value.includes(s.id)} onChange={(e) => onChange(e.currentTarget.checked ? [...value, s.id] : value.filter((x) => x !== s.id))} />
                <span class={`status-dot ${s.category}`} />
                {s.name}
              </label>
            ))}
            {value.length > 0 && <MenuItem title="Any status" onClick={() => onChange([])} />}
          </div>
        )}
      </Menu>
    </div>
  );
}

function RequiredMenu() {
  const [prefs, setPrefs] = usePrefs();
  return (
    <Menu label={<Icon name="filter" size={14} />} title="What a card must have, and the agents' model">
      {() => (
        <>
          <h6>A card must have</h6>
          <div class="menu-scroll">
            {CHECKS.map((c) => (
              <label class="check menu-check" key={c.id}>
                <input type="checkbox" checked={prefs.required.includes(c.id)} onChange={(e) => setPrefs({ ...prefs, required: e.currentTarget.checked ? [...prefs.required, c.id] : prefs.required.filter((x) => x !== c.id) })} />
                {c.label}
              </label>
            ))}
          </div>
          <hr />
          <h6>Agents</h6>
          <div class="menu-pad">
            <ModelPicker />
          </div>
        </>
      )}
    </Menu>
  );
}

const FILTERS_KEY = 'jiraffe-filters';

function loadFilters(source: string): Filters {
  try {
    const all = JSON.parse(sessionStorage.getItem(FILTERS_KEY) ?? '{}') as Record<string, Filters>;
    return { ...NO_FILTERS, ...(all[source] ?? {}) };
  } catch {
    return NO_FILTERS;
  }
}

function saveFilters(source: string, f: Filters): void {
  let all: Record<string, Filters> = {};
  try {
    all = JSON.parse(sessionStorage.getItem(FILTERS_KEY) ?? '{}') as Record<string, Filters>;
  } catch {
    /* start again */
  }
  all[source] = f;
  sessionStorage.setItem(FILTERS_KEY, JSON.stringify(all));
}

/** `tasks`: inside Claudestrator, each card's menu starts its scenarios on the card's issue. */
export function BoardPage({ page, me, tasks, onBoard }: { page: Page; me: Person | null; tasks: boolean; onBoard: (id: number | null) => void }) {
  const [prefs, setPrefs] = usePrefs();
  const source: Source | null = page === 'mine' ? { kind: 'mine' } : prefs.board ? { kind: 'board', id: prefs.board } : null;
  const sourceKey = source ? (source.kind === 'mine' ? 'mine' : `board-${source.id}`) : 'none';
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(() => loadFilters(sourceKey));
  const [jql, setJql] = useState('');
  const [jqlOpen, setJqlOpen] = useState(false);
  const [oldDone, setOldDone] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [filling, setFilling] = useState<Card[] | null>(null);
  const runs = useRuns();
  const seq = useRef(0);

  useEffect(() => {
    setFilters(loadFilters(sourceKey));
    setBoard(null);
    onBoard(source?.kind === 'board' ? source.id : null);
  }, [sourceKey]);
  useEffect(() => saveFilters(sourceKey, filters), [sourceKey, filters]);

  const load = async (refresh: boolean): Promise<void> => {
    if (!source) return;
    const mine = ++seq.current;
    setLoading(true);
    try {
      const b = await call('board', { source, jql, oldDone, refresh });
      if (mine !== seq.current) return;
      setBoard(b);
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, [sourceKey, oldDone, jql]);
  useEffect(() => {
    // Jira changes under the page: read again every minute while it is shown, and when it is shown again.
    const t = setInterval(() => document.visibilityState === 'visible' && void load(false), 60_000);
    const shown = (): void => {
      if (document.visibilityState === 'visible') void load(false);
    };
    const off = issueChanged.on(() => void load(false));
    const key = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      if (!typing && e.key === 'r' && !e.metaKey && !e.ctrlKey && !document.querySelector('.backdrop, .drawer')) void load(true);
    };
    document.addEventListener('visibilitychange', shown);
    document.addEventListener('keydown', key);
    return () => {
      clearInterval(t);
      off();
      document.removeEventListener('visibilitychange', shown);
      document.removeEventListener('keydown', key);
    };
  }, [sourceKey, oldDone, jql]);

  const agents = useMemo(() => {
    const m = new Map<string, 'running' | 'proposal'>();
    for (const r of runs) {
      if (r.state === 'running' || r.state === 'queued') m.set(r.issue.key, 'running');
      else if (r.state === 'proposal' && !m.has(r.issue.key)) m.set(r.issue.key, 'proposal');
    }
    return m;
  }, [runs]);

  const shown = useMemo(() => (board ? filterCards(board.cards, filters, { required: prefs.required, me: me?.accountId ?? null }) : []), [board, filters, prefs.required, me]);
  const assignees = useMemo(() => (board ? peopleOf(board.cards, (c) => c.assignee) : []), [board]);
  const reporters = useMemo(() => (board ? peopleOf(board.cards, (c) => c.reporter) : []), [board]);
  const types = useMemo(() => (board ? [...new Set(board.cards.map((c) => c.type.name))].sort() : []), [board]);
  const incomplete = shown.filter((c) => missing(c, prefs.required).length > 0);

  const drop = async (column: Column, key: string): Promise<void> => {
    setDragging(null);
    if (!board) return;
    const card = board.cards.find((c) => c.key === key);
    if (!card || column.statuses.some((s) => s.id === card.status.id)) return;
    if (!column.statuses.length) return toast('bad', `${column.name} has no status: Jira puts no card there`);
    const before = board;
    // Moved at once, put back if Jira refuses: a workflow may not allow that step.
    setBoard({ ...board, cards: board.cards.map((c) => (c.key === key ? { ...c, status: column.statuses[0]! } : c)) });
    const r = await attempt(() => call('move', { key, statuses: column.statuses.map((s) => s.id) }));
    if (!r) return setBoard(before);
    setBoard((b) => (b ? { ...b, cards: b.cards.map((c) => (c.key === key ? { ...c, status: r.status } : c)) } : b));
    toast('ok', `${key} → ${r.status.name}`);
  };

  if (!source) {
    return (
      <div class="empty-state">
        <Icon name="jira" size={32} />
        <h2>Pick a board</h2>
        <p class="muted">jiraffe shows a board of your Jira as its columns and cards.</p>
        <BoardPicker current={null} onPick={(b) => setPrefs({ ...prefs, board: b.id })} />
      </div>
    );
  }

  const set = (f: Partial<Filters>): void => setFilters({ ...filters, ...f });

  return (
    <div class="board-page">
      <div class="head">
        <h1>{board?.name ?? (page === 'mine' ? 'My work' : 'Board')}</h1>
        {board && board.sprints.length > 0 && <span class="badge info plain">{board.sprints.join(', ')}</span>}
        {page === 'board' && <BoardPicker current={prefs.board} onPick={(b) => setPrefs({ ...prefs, board: b.id })} />}
        <span class="grow" />
        {board && <span class="updated">updated {ago(board.at)}</span>}
        <button class="btn sm icon" title="Refresh (r)" aria-label="Refresh" onClick={() => void load(true)} disabled={loading}>
          {loading ? <span class="spinner" /> : <Icon name="refresh" size={14} />}
        </button>
        <RequiredMenu />
      </div>
      <div class="filters">
        <div class="field">
          <label>Text</label>
          <input class="input search" data-search placeholder="Title, description, key, label  ( / )" value={filters.text} onInput={(e) => set({ text: e.currentTarget.value })} />
        </div>
        <PersonSelect label="Assignee" value={filters.assignee} people={assignees} me={me?.accountId ?? null} unassigned onChange={(v) => set({ assignee: v })} />
        <PersonSelect label="Reporter" value={filters.reporter} people={reporters} me={me?.accountId ?? null} unassigned={false} onChange={(v) => set({ reporter: v })} />
        {board && <StatusFilter columns={board.columns} value={filters.statuses} onChange={(v) => set({ statuses: v })} />}
        <div class="field">
          <label>Type</label>
          <select class="input" value={filters.type} onChange={(e) => set({ type: e.currentTarget.value })} aria-label="Type">
            <option value="">Any type</option>
            {types.map((t) => (
              <option value={t} key={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <label class="check boxed">
          <input type="checkbox" checked={filters.incomplete} onChange={(e) => set({ incomplete: e.currentTarget.checked })} />
          Only incomplete
        </label>
        <label class="check" title="A kanban board keeps every done card; without this only those of the last two weeks show">
          <input type="checkbox" checked={oldDone} onChange={(e) => setOldDone(e.currentTarget.checked)} />
          Older done
        </label>
        <button class={`btn sm ghost ${jql ? 'on' : ''}`} onClick={() => setJqlOpen(!jqlOpen)} aria-expanded={jqlOpen}>
          JQL{jql ? ' ✓' : ''}
        </button>
        {active(filters) && (
          <button class="btn sm ghost" onClick={() => setFilters(NO_FILTERS)}>
            Clear filters
          </button>
        )}
        <span class="grow" />
        {incomplete.length > 0 && (
          <button class="btn sm primary" onClick={() => setFilling(incomplete.slice(0, 50))} title="Agents propose what these cards lack; you review each proposal">
            <Icon name="spark" size={14} />
            Fill {Math.min(incomplete.length, 50)} incomplete
          </button>
        )}
      </div>
      {jqlOpen && (
        <form
          class="jql-row"
          onSubmit={(e) => {
            e.preventDefault();
            setJql(((e.currentTarget.elements.namedItem('jql') as HTMLInputElement | null)?.value ?? '').trim());
          }}
        >
          <input class="input mono grow" name="jql" placeholder='More JQL, ANDed to the board: fixVersion = "1.2" AND priority = High' defaultValue={jql} />
          <button class="btn sm" type="submit">
            Apply
          </button>
          {jql && (
            <button class="btn sm ghost" type="button" onClick={() => setJql('')}>
              Remove
            </button>
          )}
        </form>
      )}
      {error && <div class="banner bad">{error}</div>}
      {board && board.truncated && <div class="banner">More cards match than jiraffe shows at once (1000): narrow the board with JQL.</div>}
      {board && board.columns.length > 0 && board.sprints.length === 0 && board.cards.length === 0 && source.kind === 'board' && !loading && <p class="muted">No cards here{jql ? ' for this JQL' : ''}. A scrum board shows its active sprint: start one in Jira.</p>}
      {!board && loading && (
        <div class="columns">
          {[0, 1, 2, 3].map((i) => (
            <section class="column skeleton-col" key={i} />
          ))}
        </div>
      )}
      {board && (
        <div class="columns">
          {board.columns.map((col) => {
            const ids = new Set(col.statuses.map((s) => s.id));
            return <ColumnView key={col.name} column={col} cards={shown.filter((c) => ids.has(c.status.id))} total={board.cards.filter((c) => ids.has(c.status.id)).length} required={prefs.required} agents={agents} tasks={tasks} dragging={dragging} onDrop={(c, k) => void drop(c, k)} onDragStart={setDragging} onFill={(cards) => setFilling(cards.slice(0, 50))} />;
          })}
        </div>
      )}
      {board && (
        <p class="foot">
          {shown.length} of {board.cards.length} cards{board.unmapped ? ` · ${board.unmapped} in statuses of no column, hidden as Jira does` : ''}
          {board.estimate ? ` · estimate: ${board.estimate.name}` : ''}
        </p>
      )}
      {filling && <AgentDialog cards={filling} board={source.kind === 'board' ? source.id : null} onClose={() => setFilling(null)} />}
    </div>
  );
}
