// What the page offers for the agents and the server accepts: one list, so a model added here is offered and taken.
import type { Check, Effort } from './api.js';

export const MODELS: readonly { id: string; label: string }[] = [
  { id: 'fable', label: 'Fable' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
];
export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/** Every check, in the order a card and the settings show them, with its name. */
export const CHECKS: readonly { id: Check; label: string }[] = [
  { id: 'description', label: 'Description' },
  { id: 'acceptance', label: 'Acceptance criteria' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'components', label: 'Components' },
  { id: 'labels', label: 'Labels' },
  { id: 'assignee', label: 'Assignee' },
  { id: 'priority', label: 'Priority' },
  { id: 'fixVersions', label: 'Fix versions' },
  { id: 'dueDate', label: 'Due date' },
  { id: 'parent', label: 'Parent / epic' },
];
export const CHECK_IDS: readonly Check[] = CHECKS.map((c) => c.id);

/** What a card must have unless you pick otherwise. */
export const DEFAULT_REQUIRED: readonly Check[] = ['description', 'acceptance', 'estimate', 'components', 'assignee'];

/** The checks an agent can fill: who works on a card and when it is due are a person's call. */
export const AGENT_CHECKS: readonly Check[] = ['description', 'acceptance', 'estimate', 'components', 'labels', 'priority'];

/** The scenario jiraffe's own library brings: is the ticket ready to start. */
export const GROOM_SCENARIO = 'jiraffe-groom';
