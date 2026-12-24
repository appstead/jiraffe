// A board as Jira shows it: its columns, the cards in them, what each card lacks and how far its task is. Filters work on
// the page; a card dragged to another column goes there by a transition of its workflow; agents fill what cards lack.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { CHECKS } from '../shared/agents';
import type { Board, Card, Check, Column, IssueTask, Person, Source } from '../shared/api';
import { missing, readyToStart } from '../shared/words';
import { AgentDialog, ModelPicker } from './agent';
import { call, type Page } from './api';
import { ago, attempt, Avatar, Icon, issueChanged, Menu, MenuItem, openIssue, reload, toast } from './components';
import { active, filterCards, NO_FILTERS, peopleOf, type Filters } from './filter';
import { usePrefs } from './prefs';
import { useRuns } from './runs';
import { CARD_SCENARIOS, CardTask, startTask, useIssueTasks } from './task';

const LABEL = Object.fromEntries(CHECKS.map((c) => [c.id, c.label]));
const TYPE_ICON: Record<string, string> = { bug: 'bug', story: 'story', epic: 'epic', 'sub-task': 'subtask', subtask: 'subtask' };

function TypeMark({ type }: { type: Card['type'] }) {
  const icon = TYPE_ICON[type.name.toLowerCase()] ?? 'task';
  return (
    <span class={`type-mark ${icon}`} title={type.name}>
      <Icon name={icon} size={13} />
    </span>
  );
}

const PRIORITY_MARK: Record<string, string> = { highest: '⇈', high: '↑', critical: '⇈', blocker: '⇈', low: '↓', lowest: '⇊' };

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

interface CardLook {
  required: readonly Check[];
  /** Whether an agent of jiraffe works on it, or its proposal waits. */
  agents: Map<string, 'running' | 'proposal'>;
  /** Claudestrator's tasks by the issue's key. */
  tasks: Map<string, IssueTask>;
  /** Its menu starts Claudestrator's scenarios. */
  starts: boolean;
}

function CardView({ card, look, onDragStart }: { card: Card; look: CardLook; onDragStart: (key: string) => void }) {
  const lacks = missing(card, look.required);
  const agent = look.agents.get(card.key);
  const task = look.tasks.get(card.key);
  const about = [card.parent && (card.parent.summary || card.parent.key), ...card.labels.slice(0, 3)].filter(Boolean).join(' · ');
  return (
    <article
      class={`jcard ${card.flagged ? 'flagged' : ''}`}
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
      {about && (
        <div class="jcard-about" title={about}>
          {about}
        </div>
      )}
      {task && <CardTask task={task} />}
      {lacks.length > 0 && (
        <div class="jcard-missing" title="Empty: an agent can fill these">
          {lacks.map((c) => (
            <span class="miss" key={c}>
              {LABEL[c]}
            </span>
          ))}
        </div>
      )}
      {!task && !agent && readyToStart(card, look.required) && (
        <span class="badge ok">
          <Icon name="ready" size={13} />
          Ready to start
        </span>
      )}
      {agent && (
        <span class={`task-line ${agent === 'running' ? 'run' : 'you'}`}>
          <Icon name={agent === 'running' ? 'working' : 'proposal'} size={14} />
          <span>{agent === 'running' ? 'An agent fills it' : 'A proposal to look at'}</span>
        </span>
      )}
      <div class="jcard-foot">
        <TypeMark type={card.type} />
        <span class="jcard-key">{card.key}</span>
        {card.flagged && (
          <span class="flag" title="Flagged">
            <Icon name="flag" size={12} />
          </span>
        )}
        {look.starts && <CardMenu cardKey={card.key} />}
        <span class="grow" />
        {card.subtasks.total > 0 && (
          <span class="small faint" title="Sub-tasks done">
            {card.subtasks.done}/{card.subtasks.total}
          </span>
        )}
        {card.priority && PRIORITY_MARK[card.priority.toLowerCase()] && (
          <span class={`prio p-${card.priority.toLowerCase()}`} title={`Priority: ${card.priority}`}>
            {PRIORITY_MARK[card.priority.toLowerCase()]}
          </span>
        )}
        {card.estimate !== null && (
          <span class="points" title="Estimate">
            {card.estimate}
          </span>
        )}
        <Avatar name={card.assignee?.name ?? null} />
      </div>
    </article>
  );
}

function ColumnView({ column, cards, total, look, dragging, onDrop, onDragStart, onFill }: { column: Column; cards: Card[]; total: number; look: CardLook; dragging: string | null; onDrop: (column: Column, key: string) => void; onDragStart: (key: string) => void; onFill: (cards: Card[]) => void }) {
  const [over, setOver] = useState(false);
  const incomplete = cards.filter((c) => missing(c, look.required).length > 0);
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
          <button class="btn ghost sm fill-column" title={`Agents fill what the incomplete cards of ${column.name} lack`} onClick={() => onFill(incomplete)}>
            <Icon name="spark" size={13} />
            {incomplete.length}
          </button>
        )}
      </header>
      {cards.map((c) => (
        <CardView card={c} key={c.key} look={look} onDragStart={onDragStart} />
      ))}
      {!cards.length && <div class="column-empty">{total ? 'No card matches' : 'No cards'}</div>}
    </section>
  );
}

const ANY = [{ id: '', name: 'Everyone' }, { id: 'me', name: 'Me' }];

/** A filter that is a list to pick one of, its button saying what is picked. */
function PickMenu({ icon, title, options, value, onPick }: { icon: string; title: string; options: { id: string; name: string }[]; value: string; onPick: (id: string) => void }) {
  return (
    <Menu
      look="btn line"
      title={title}
      label={
        <>
          <Icon name={icon} size={15} />
          <span class="ellipsis">{options.find((o) => o.id === value)?.name ?? options[0]!.name}</span>
        </>
      }
    >
      {(close) => (
        <div class="menu-scroll">
          {options.map((o) => (
            <MenuItem key={o.id} title={o.name} on={o.id === value} onClick={() => (close(), onPick(o.id))} />
          ))}
        </div>
      )}
    </Menu>
  );
}

/** The filters asked for less often: the reporter, the statuses, the done cards of long ago, and JQL of your own. */
function MoreFilters({ filters, set, columns, reporters, oldDone, setOldDone, jql, setJql }: { filters: Filters; set: (f: Partial<Filters>) => void; columns: Column[]; reporters: Person[]; oldDone: boolean; setOldDone: (on: boolean) => void; jql: string; setJql: (jql: string) => void }) {
  const on = Number(Boolean(filters.reporter)) + Number(filters.statuses.length > 0) + Number(oldDone) + Number(Boolean(jql));
  return (
    <Menu
      look="btn line"
      title="More filters"
      label={
        <>
          <Icon name="filter" size={15} />
          {on > 0 && <span class="count">{on}</span>}
        </>
      }
    >
      {() => (
        <>
          <h6>Reporter</h6>
          <div class="menu-pad">
            <select class="input sm wide" value={filters.reporter} onChange={(e) => set({ reporter: e.currentTarget.value })} aria-label="Reporter">
              {ANY.map((o) => (
                <option value={o.id} key={o.id}>
                  {o.name}
                </option>
              ))}
              {reporters.map((p) => (
                <option value={p.accountId} key={p.accountId}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <h6>Status</h6>
          <div class="menu-scroll">
            {columns
              .flatMap((c) => c.statuses)
              .map((s) => (
                <label class="check menu-check" key={s.id}>
                  <input type="checkbox" checked={filters.statuses.includes(s.id)} onChange={(e) => set({ statuses: e.currentTarget.checked ? [...filters.statuses, s.id] : filters.statuses.filter((x) => x !== s.id) })} />
                  {s.name}
                </label>
              ))}
          </div>
          <hr />
          <label class="check menu-check" title="A kanban board keeps every done card; without this only those of the last two weeks show">
            <input type="checkbox" checked={oldDone} onChange={(e) => setOldDone(e.currentTarget.checked)} />
            Done more than two weeks ago too
          </label>
          <hr />
          <h6>JQL, added to the board's own</h6>
          <form
            class="menu-pad jql"
            onSubmit={(e) => {
              e.preventDefault();
              setJql(((e.currentTarget.elements.namedItem('jql') as HTMLInputElement | null)?.value ?? '').trim());
            }}
          >
            <input class="input sm mono wide" name="jql" aria-label="JQL" placeholder='fixVersion = "1.2"' defaultValue={jql} />
            <button class="btn sm" type="submit">
              Apply
            </button>
          </form>
        </>
      )}
    </Menu>
  );
}

/** What a card must have and the agents' model; in Claudestrator, which draws the header, the Jira account too. */
function BoardOptions({ account }: { account: ComponentChildren }) {
  const [prefs, setPrefs] = usePrefs();
  return (
    <Menu look="dots" title="What a card must have, and the agents' model" label={<Icon name="more" size={16} />}>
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
          {account && (
            <>
              <hr />
              {account}
            </>
          )}
        </>
      )}
    </Menu>
  );
}

const FILTERS_KEY = 'jiraffe-filters';
/** How many cards one go of the agents takes, as the server does. */
const MOST_AT_ONCE = 50;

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

export interface BoardPageProps {
  page: Page;
  /** The board picked; My work has none. */
  board: number | null;
  me: Person;
  /** Claudestrator is here: the cards show its tasks. */
  tasks: boolean;
  /** Inside it: a card's menu starts its scenarios. */
  starts: boolean;
  account: ComponentChildren;
  /** What the board is called, once it is read. */
  onName: (name: string) => void;
  onLoading: (on: boolean) => void;
}

export function BoardPage({ page, board: boardId, me, tasks: withTasks, starts, account, onName, onLoading }: BoardPageProps) {
  const [prefs] = usePrefs();
  const source: Source = page === 'mine' || boardId === null ? { kind: 'mine' } : { kind: 'board', id: boardId };
  const sourceKey = source.kind === 'mine' ? 'mine' : `board-${source.id}`;
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(() => loadFilters(sourceKey));
  const [jql, setJql] = useState('');
  const [oldDone, setOldDone] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [filling, setFilling] = useState<Card[] | null>(null);
  const runs = useRuns();
  const tasks = useIssueTasks(withTasks);
  const seq = useRef(0);

  useEffect(() => {
    setFilters(loadFilters(sourceKey));
    setBoard(null);
  }, [sourceKey]);
  useEffect(() => saveFilters(sourceKey, filters), [sourceKey, filters]);
  useEffect(() => onLoading(loading), [loading]);
  useEffect(() => {
    if (board) onName([board.name, ...board.sprints].join(', '));
  }, [board]);

  const load = async (refresh: boolean): Promise<void> => {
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
    const off = [issueChanged.on(() => void load(false)), reload.on(() => void load(true))];
    document.addEventListener('visibilitychange', shown);
    return () => {
      clearInterval(t);
      off.forEach((f) => f());
      document.removeEventListener('visibilitychange', shown);
    };
  }, [sourceKey, oldDone, jql]);

  const agents = useMemo(() => {
    const m = new Map<string, 'running' | 'proposal'>();
    for (const r of runs) {
      // A task of Claudestrator says how it is by itself.
      if (r.engine !== 'claude') continue;
      if (r.state === 'running' || r.state === 'queued') m.set(r.issue.key, 'running');
      else if (r.state === 'proposal' && !m.has(r.issue.key)) m.set(r.issue.key, 'proposal');
    }
    return m;
  }, [runs]);

  // What the other filters leave: "Only incomplete" counts among them, on or off.
  const kept = useMemo(() => (board ? filterCards(board.cards, { ...filters, incomplete: false }, { required: prefs.required, me: me.accountId }) : []), [board, filters, prefs.required, me]);
  const incomplete = useMemo(() => kept.filter((c) => missing(c, prefs.required).length > 0), [kept, prefs.required]);
  const shown = filters.incomplete ? incomplete : kept;
  const assignees = useMemo(() => (board ? peopleOf(board.cards, (c) => c.assignee) : []), [board]);
  const reporters = useMemo(() => (board ? peopleOf(board.cards, (c) => c.reporter) : []), [board]);
  const types = useMemo(() => (board ? [...new Set(board.cards.map((c) => c.type.name))].sort() : []), [board]);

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

  const set = (f: Partial<Filters>): void => setFilters({ ...filters, ...f });
  const people = (list: Person[]): { id: string; name: string }[] => list.map((p) => ({ id: p.accountId, name: p.name }));
  const look: CardLook = { required: prefs.required, agents, tasks, starts };
  const fill = (cards: Card[]): void => setFilling(cards.slice(0, MOST_AT_ONCE));

  return (
    <div class="board-page">
      <div class="toolbar">
        <label class="search">
          <Icon name="search" size={15} />
          <input data-search placeholder="Search cards" aria-label="Search cards" title="Title, description, key, label ( / )" value={filters.text} onInput={(e) => set({ text: e.currentTarget.value })} />
        </label>
        <PickMenu icon="users" title="Whose cards" options={[...ANY, { id: 'none', name: 'Unassigned' }, ...people(assignees)]} value={filters.assignee} onPick={(assignee) => set({ assignee })} />
        <PickMenu icon="shapes" title="Of which type" options={[{ id: '', name: 'All types' }, ...types.map((t) => ({ id: t, name: t }))]} value={filters.type} onPick={(type) => set({ type })} />
        <button class={`btn line sm ${filters.incomplete ? 'warn' : ''}`} aria-pressed={filters.incomplete} title="Only the cards that lack what a card must have" onClick={() => set({ incomplete: !filters.incomplete })}>
          <Icon name="todo" size={15} />
          Only incomplete
          <span class="count">{incomplete.length}</span>
        </button>
        <MoreFilters filters={filters} set={set} columns={board?.columns ?? []} reporters={reporters} oldDone={oldDone} setOldDone={setOldDone} jql={jql} setJql={setJql} />
        {(active(filters) || jql) && (
          <button class="btn ghost sm" onClick={() => (setFilters(NO_FILTERS), setJql(''))}>
            Clear
          </button>
        )}
        <span class="grow" />
        {incomplete.length > 0 && (
          <button class="btn" onClick={() => fill(incomplete)} title="Agents propose what these cards lack; you look at each proposal before it is written">
            <Icon name="spark" size={16} />
            {incomplete.length === 1 ? 'Fill it with an agent' : `Fill the ${Math.min(incomplete.length, MOST_AT_ONCE)} with an agent`}
          </button>
        )}
        <BoardOptions account={account} />
      </div>
      {error && <div class="banner bad">{error}</div>}
      {board && board.truncated && <div class="banner">More cards match than jiraffe shows at once (1000): narrow the board with JQL, under More filters.</div>}
      {board && board.columns.length > 0 && board.sprints.length === 0 && board.cards.length === 0 && source.kind === 'board' && !loading && <p class="muted">No cards here{jql ? ' for this JQL' : ''}. A scrum board shows its active sprint: start one in Jira.</p>}
      {!board && loading && (
        <div class="columns">
          {[0, 1, 2, 3].map((i) => (
            <section class="column skeleton" key={i}>
              <i />
              <i />
            </section>
          ))}
        </div>
      )}
      {board && (
        <div class="columns">
          {board.columns.map((col) => {
            const ids = new Set(col.statuses.map((s) => s.id));
            return <ColumnView key={col.name} column={col} cards={shown.filter((c) => ids.has(c.status.id))} total={board.cards.filter((c) => ids.has(c.status.id)).length} look={look} dragging={dragging} onDrop={(c, k) => void drop(c, k)} onDragStart={setDragging} onFill={fill} />;
          })}
        </div>
      )}
      {board && (
        <p class="foot">
          {shown.length} of {board.cards.length} cards, read {ago(board.at)}
          {board.unmapped ? ` · ${board.unmapped} in statuses of no column, hidden as Jira does` : ''}
          {board.estimate ? ` · the estimate is ${board.estimate.name}` : ''}
        </p>
      )}
      {filling && <AgentDialog cards={filling} board={source.kind === 'board' ? source.id : null} onClose={() => setFilling(null)} />}
    </div>
  );
}
