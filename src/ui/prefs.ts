// What the person picked, kept in the browser and shared by every component that shows it: the agents' model and
// effort, the checks a card must pass, the last board, the Claudestrator scenario.
import { useEffect, useState } from 'preact/hooks';

import { CHECK_IDS, DEFAULT_REQUIRED, EFFORTS, MODELS } from '../shared/agents';
import type { AgentOptions, Check, Effort } from '../shared/api';

export interface Prefs {
  agent: AgentOptions;
  /** Agents read the workspace's code before they propose. */
  grounded: boolean;
  required: Check[];
  board: number | null;
  scenario: string | null;
}

const KEY = 'jiraffe-prefs';
const model = (v: unknown, or: string): string => (typeof v === 'string' && MODELS.some((m) => m.id === v) ? v : or);
const effort = (v: unknown, or: Effort): Effort => (EFFORTS.includes(v as Effort) ? (v as Effort) : or);
const o = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function load(raw: string | null): Prefs {
  let p: Record<string, unknown> = {};
  try {
    p = o(JSON.parse(raw ?? '{}'));
  } catch {
    /* none kept */
  }
  const a = o(p['agent']);
  const required = Array.isArray(p['required']) ? (p['required'] as unknown[]).filter((c): c is Check => (CHECK_IDS as readonly unknown[]).includes(c)) : [...DEFAULT_REQUIRED];
  return {
    agent: { model: model(a['model'], 'sonnet'), effort: effort(a['effort'], 'medium') },
    grounded: p['grounded'] === true,
    required,
    board: Number.isInteger(p['board']) ? (p['board'] as number) : null,
    scenario: typeof p['scenario'] === 'string' ? p['scenario'] : null,
  };
}

let current = load(localStorage.getItem(KEY));
const listeners = new Set<(p: Prefs) => void>();

export function usePrefs(): [Prefs, (p: Prefs) => void] {
  const [p, setP] = useState(current);
  useEffect(() => {
    listeners.add(setP);
    return () => void listeners.delete(setP);
  }, []);
  const set = (next: Prefs): void => {
    current = next;
    localStorage.setItem(KEY, JSON.stringify(next));
    listeners.forEach((l) => l(next));
  };
  return [p, set];
}
