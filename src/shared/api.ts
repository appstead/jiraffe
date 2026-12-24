// What the page may ask the server, and what it gets back. Types only: the page imports them through esbuild, the
// server through tsc, and neither runs this file.
import type { Adf } from './adf.js';
import type { Prefs } from './prefs.js';

export type { Adf } from './adf.js';

/** A Jira user, as much of them as the page shows: no avatar is loaded from Atlassian, the page draws initials. */
export interface Person {
  accountId: string;
  name: string;
}

export type StatusCategory = 'todo' | 'progress' | 'done';

export interface Status {
  id: string;
  name: string;
  category: StatusCategory;
}

/**
 * The parts of a card jiraffe checks for being filled in: the "empty components" a card shows, and an agent may fill.
 * `acceptance` is the Acceptance criteria field when the site has one, else a section of that name in the description.
 */
export type Check = 'description' | 'acceptance' | 'estimate' | 'components' | 'labels' | 'assignee' | 'priority' | 'fixVersions' | 'dueDate' | 'parent';

/** Where a board's cards come from: one of Jira's boards, or the issues assigned to you across projects. */
export type Source = { kind: 'board'; id: number } | { kind: 'mine' };

export interface BoardRef {
  id: number;
  name: string;
  type: 'scrum' | 'kanban' | 'simple';
  /** The project of the board's location; null for a board of a filter across projects. */
  project: { key: string; name: string } | null;
}

export interface Column {
  name: string;
  /** The statuses a card in this column may have; a card is dropped here by a transition to one of them. */
  statuses: Status[];
}

export interface Card {
  key: string;
  summary: string;
  type: { name: string; subtask: boolean };
  status: Status;
  priority: string | null;
  assignee: Person | null;
  reporter: Person | null;
  labels: string[];
  components: string[];
  /** The board's estimate (story points, mostly); null: none. */
  estimate: number | null;
  parent: { key: string; summary: string } | null;
  /** Sub-tasks: done and all. */
  subtasks: { done: number; total: number };
  flagged: boolean;
  /** ISO 8601, UTC. */
  updated: string;
  created: string;
  /** The description as plain text, its start: what the text filter searches beside the summary. */
  text: string;
  /** Which checks the card passes: true when that part is filled in. */
  filled: Record<Check, boolean>;
}

export interface Board {
  source: Source;
  name: string;
  columns: Column[];
  cards: Card[];
  /** Cards whose status is in no column (Jira hides them too). */
  unmapped: number;
  /** More cards matched than jiraffe loads at once (`MAX_CARDS`). */
  truncated: boolean;
  /** For a scrum board: the open sprints the cards are of; empty for others. */
  sprints: string[];
  /** The estimate's field and its name, when the board or the site has one. */
  estimate: { field: string; name: string } | null;
  /** The site has an Acceptance criteria field (else the check looks for a section of the description). */
  acceptanceField: boolean;
  at: string;
}

export interface BoardQuery {
  source: Source;
  /** More JQL, ANDed to the board's own filter. */
  jql: string;
  /** Done cards updated longer ago than two weeks too (a kanban board keeps every done card). */
  oldDone: boolean;
}

export interface Comment {
  id: string;
  author: Person | null;
  body: Adf;
  created: string;
  updated: string;
}

export interface Attachment {
  id: string;
  filename: string;
  size: number;
  mimeType: string;
  author: Person | null;
  created: string;
}

export interface IssueLink {
  /** How this issue relates to the other, in the link's words: "blocks", "is blocked by". */
  relation: string;
  key: string;
  summary: string;
  status: Status | null;
}

export interface Change {
  author: Person | null;
  created: string;
  items: { field: string; from: string; to: string }[];
}

/** A field the page has no place of its own for, shown as its name and its value in words. */
export interface OtherField {
  id: string;
  name: string;
  text: string;
}

/** Everything of an issue the detail shows, as Jira has it now. */
export interface Issue extends Card {
  url: string;
  project: { key: string; name: string };
  description: Adf | null;
  /** The Acceptance criteria field, when the site has one: rich text, or plain text in a paragraph. */
  acceptance: Adf | null;
  fixVersions: string[];
  sprint: string | null;
  dueDate: string | null;
  resolution: string | null;
  environment: Adf | null;
  subtaskList: { key: string; summary: string; status: Status | null; type: string }[];
  links: IssueLink[];
  attachments: Attachment[];
  comments: Comment[];
  /** The newest first. */
  history: Change[];
  others: OtherField[];
  watchers: number;
  /** What the editor starts from: the description and the criteria as Markdown, and what of it Markdown would lose. */
  edit: { description: string; acceptance: string; acceptanceField: boolean; lossy: string[] };
}

/** What the issue's fields may be set to: Jira's edit screen for it. */
export interface IssueMeta {
  editable: Partial<Record<EditField, boolean>>;
  components: string[];
  priorities: string[];
  versions: string[];
  transitions: { id: string; name: string; to: Status }[];
}

export type EditField = 'summary' | 'description' | 'acceptance' | 'estimate' | 'labels' | 'components' | 'priority' | 'fixVersions' | 'dueDate' | 'assignee';

/** One field set to a value by the page. Rich texts travel as Markdown and become Jira's document format on the server. */
export type FieldEdit =
  | { field: 'summary'; value: string }
  | { field: 'description' | 'acceptance'; markdown: string }
  | { field: 'estimate'; value: number | null }
  | { field: 'labels' | 'components' | 'fixVersions'; value: string[] }
  | { field: 'priority'; value: string }
  | { field: 'dueDate'; value: string | null }
  | { field: 'assignee'; accountId: string | null };

export interface SubtaskDraft {
  summary: string;
  description: string;
}

/** A change an agent proposes for an issue: what it is now, what it would be. Nothing is written before Apply. */
export type Proposed =
  | { field: 'summary'; before: string; after: string }
  | { field: 'description' | 'acceptance'; before: string; after: string }
  | { field: 'estimate'; before: number | null; after: number }
  | { field: 'labels' | 'components'; before: string[]; after: string[] }
  | { field: 'priority'; before: string | null; after: string }
  | { field: 'comment'; after: string }
  | { field: 'subtasks'; after: SubtaskDraft[] };

export type ProposedField = Proposed['field'];

export interface Proposal {
  /** What the agent says of its proposal: its reasons, what it could not tell. */
  notes: string;
  changes: Proposed[];
}

/** What an agent is asked to do with an issue. */
export type SuggestMode = 'fill' | 'ask' | 'split';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AgentOptions {
  model: string;
  effort: Effort;
}

export interface SuggestRequest {
  key: string;
  mode: SuggestMode;
  /** For `fill`: the parts to fill; empty: every one the card lacks. */
  fields: Check[];
  /** What you ask of it, in your words: required for `ask`, optional otherwise. */
  instruction: string;
  /** It reads the code of the workspace (read-only) to ground its answer: slower, closer to the truth. */
  grounded: boolean;
  /** The board it was asked from: its estimate field and scale. */
  board: number | null;
  options: AgentOptions;
}

export type RunState = 'queued' | 'running' | 'proposal' | 'applied' | 'done' | 'failed' | 'stopped';

/** An agent's work on an issue: a proposal by Claude Code, or a task of Claudestrator. */
export interface Run {
  id: string;
  kind: 'suggest' | 'task';
  engine: 'claude' | 'claudestrator';
  issue: { key: string; summary: string; url: string };
  mode?: SuggestMode;
  /** The Claudestrator scenario, for a task. */
  scenario?: string;
  taskId?: string;
  state: RunState;
  /** What it is doing or what came of it, in a line. */
  status: string;
  proposal?: Proposal;
  startedAt: string;
  endedAt?: string;
}

/** A step of a Claudestrator task, done or to come: an agent's (in a repository), or yours. */
export interface TaskStep {
  kind: string;
  status: string;
  agent: string;
  repo: string;
}

/** A Claudestrator task of an issue, whoever started it: its card shows how far it is. */
export interface IssueTask {
  key: string;
  taskId: string;
  state: 'running' | 'waiting' | 'done' | 'failed' | 'stopped';
  /** Its status in Claudestrator's words: "Plan approval", "Running", "PRs opened". */
  status: string;
  steps: TaskStep[];
  /** The pull requests it opened, by repository. */
  prs: Record<string, string>;
}

/** Something the plugin has for you, shown in Claudestrator's Home; `page` and `id` are where it opens. */
export interface NewsItem {
  page: 'board' | 'mine';
  id: string;
  title: string;
  text: string;
  action: string;
}

/** The answer to `GET /claudestrator/news`. `you`: it waits for you; `run`: an agent is at it. */
export interface News {
  title: string;
  count: number;
  tone: 'you' | 'run' | 'plain';
  items: NewsItem[];
}

export interface Scenario {
  id: string;
  label: string;
  description: string;
}

/** What one write to Jira made of a part of an Apply. */
export interface Outcome {
  what: string;
  ok: boolean;
  message: string;
}

export interface Connection {
  /** The site, `https://acme.atlassian.net`; null: not connected. */
  site: string | null;
  email: string | null;
  /** Where the credentials come from: the environment cannot be changed from the page. */
  from: 'env' | 'file' | null;
  /** The account the token acts as, when Jira took it. */
  me: Person | null;
  error?: string;
}

export interface Tools {
  claude: boolean;
  /** The `claudestrator` command found, and the workspace it would run in; null: not found. */
  claudestrator: { command: string; workspace: string | null } | null;
}

/** Every method: its params and its result. A method that writes to Jira for an agent takes `confirmed: true`. */
export interface Methods {
  /** `prefs`: null when none are kept yet. */
  overview: { params: Record<string, never>; result: { root: string; version: string; tools: Tools; connection: Connection; prefs: Prefs | null } };
  setPrefs: { params: { prefs: Prefs }; result: Prefs };
  connect: { params: { site: string; email: string; token: string }; result: Connection };
  disconnect: { params: { confirmed: boolean }; result: Connection };
  boards: { params: { query: string }; result: BoardRef[] };
  board: { params: BoardQuery & { refresh: boolean }; result: Board };
  issue: { params: { key: string; board: number | null }; result: Issue };
  issueMeta: { params: { key: string; board: number | null }; result: IssueMeta };
  users: { params: { key: string; query: string }; result: Person[] };
  move: { params: { key: string; statuses: string[] }; result: { status: Status } };
  transition: { params: { key: string; id: string }; result: { status: Status } };
  update: { params: { key: string; board: number | null; edits: FieldEdit[] }; result: Outcome[] };
  comment: { params: { key: string; markdown: string }; result: Comment };
  suggest: { params: SuggestRequest; result: Run };
  suggestMany: { params: { keys: string[]; request: Omit<SuggestRequest, 'key'> }; result: Run[] };
  scenarios: { params: Record<string, never>; result: Scenario[] };
  startTask: { params: { key: string; scenario: string }; result: Run };
  runs: { params: Record<string, never>; result: Run[] };
  /** Claudestrator's tasks of issues, one an issue: the one at work, else the last. Empty without Claudestrator. */
  tasks: { params: Record<string, never>; result: IssueTask[] };
  runLog: { params: { id: string; from: number }; result: { text: string; next: number } };
  stopRun: { params: { id: string }; result: null };
  applyRun: { params: { id: string; changes: Proposed[]; confirmed: boolean }; result: { run: Run; outcomes: Outcome[] } };
  dismissRun: { params: { id: string }; result: null };
}

export type Method = keyof Methods;

/** The server's answer: the result, or an error with a stable code the page may branch on. */
export type Reply<M extends Method> = { ok: true; result: Methods[M]['result'] } | { ok: false; code: string; message: string };
