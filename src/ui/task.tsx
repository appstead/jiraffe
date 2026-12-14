// A Claudestrator task on an issue, started from its card or from the open issue once you say so.
import type { Scenario } from '../shared/api';
import { call } from './api';
import { attempt, confirm, runStarted, toast } from './components';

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
