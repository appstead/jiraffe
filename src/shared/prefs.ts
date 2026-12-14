// What the person picked: the agents' model and effort, reading the code, the checks a card must pass, the last board,
// the Claudestrator scenario. The server keeps them and the page shows them: both read them through `narrowPrefs`.
import { CHECK_IDS, DEFAULT_REQUIRED, EFFORTS, MODELS } from './agents.js';
import type { AgentOptions, Check, Effort } from './api.js';

export interface Prefs {
  agent: AgentOptions;
  /** Agents read the workspace's code before they propose. */
  grounded: boolean;
  required: Check[];
  board: number | null;
  scenario: string | null;
}

const model = (v: unknown, or: string): string => (typeof v === 'string' && MODELS.some((m) => m.id === v) ? v : or);
const effort = (v: unknown, or: Effort): Effort => (EFFORTS.includes(v as Effort) ? (v as Effort) : or);
const o = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Whatever was kept, as prefs: a value of another type, or one no longer offered, reads as its default. */
export function narrowPrefs(v: unknown): Prefs {
  const p = o(v);
  const a = o(p['agent']);
  const required = Array.isArray(p['required']) ? [...new Set((p['required'] as unknown[]).filter((c): c is Check => (CHECK_IDS as readonly unknown[]).includes(c)))] : [...DEFAULT_REQUIRED];
  const board = p['board'];
  const scenario = p['scenario'];
  return {
    agent: { model: model(a['model'], 'sonnet'), effort: effort(a['effort'], 'medium') },
    grounded: p['grounded'] === true,
    required,
    board: Number.isSafeInteger(board) && (board as number) > 0 ? (board as number) : null,
    scenario: typeof scenario === 'string' && scenario.length > 0 && scenario.length <= 100 ? scenario : null,
  };
}
