// What the page offers for the agents and the server accepts: one list, so a model added here is offered and taken.
import type { Check, Effort } from './api.js';

export const MODELS: readonly { id: string; label: string }[] = [
  { id: 'fable', label: 'Fable' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];
export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/** Every check, in the order a card and the settings show them, with its words. */
export const CHECKS: readonly { id: Check; label: string; missing: string }[] = [
  { id: 'description', label: 'Description', missing: 'no description' },
  { id: 'acceptance', label: 'Acceptance criteria', missing: 'no AC' },
  { id: 'estimate', label: 'Estimate', missing: 'no estimate' },
  { id: 'components', label: 'Components', missing: 'no component' },
  { id: 'labels', label: 'Labels', missing: 'no labels' },
  { id: 'assignee', label: 'Assignee', missing: 'unassigned' },
  { id: 'priority', label: 'Priority', missing: 'no priority' },
  { id: 'fixVersions', label: 'Fix versions', missing: 'no fix version' },
  { id: 'dueDate', label: 'Due date', missing: 'no due date' },
  { id: 'parent', label: 'Parent / epic', missing: 'no epic' },
];
export const CHECK_IDS: readonly Check[] = CHECKS.map((c) => c.id);

/** What a card must have unless you pick otherwise. */
export const DEFAULT_REQUIRED: readonly Check[] = ['description', 'acceptance', 'estimate', 'components', 'assignee'];

/** The checks an agent can fill: who works on a card and when it is due are a person's call. */
export const AGENT_CHECKS: readonly Check[] = ['description', 'acceptance', 'estimate', 'components', 'labels', 'priority'];

/** The scenario jiraffe's own library brings: is the ticket ready to start. */
export const GROOM_SCENARIO = 'jiraffe-groom';
