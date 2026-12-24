// Words the page and Claudestrator's Home share for the same things: what a card lacks, what a proposal holds.
import type { Card, Check, Proposed } from './api.js';

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** `a`, `a and b`, `a, b and c`. */
export const listed = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

export function missing(card: Pick<Card, 'filled'>, required: readonly Check[]): Check[] {
  return required.filter((c) => !card.filled[c]);
}

/** Nobody began it, and it has all a card must have: work on it can start. */
export const readyToStart = (card: Pick<Card, 'filled' | 'status'>, required: readonly Check[]): boolean => required.length > 0 && card.status.category === 'todo' && missing(card, required).length === 0;

/** How many criteria a text lists; 0: it is prose. */
const criteria = (text: string): number => text.split('\n').filter((l) => /^\s*([-*+]|\d+[.)])\s+\S/.test(l)).length;

function changeWords(c: Proposed): string {
  switch (c.field) {
    case 'summary':
      return 'a new summary';
    case 'description':
      return c.before ? 'a rewritten description' : 'a description';
    case 'acceptance':
      return criteria(c.after) ? `${criteria(c.after)} acceptance ${criteria(c.after) === 1 ? 'criterion' : 'criteria'}` : 'acceptance criteria';
    case 'estimate':
      return `an estimate of ${plural(c.after, 'point')}`;
    case 'labels':
      return plural(c.after.length, 'label');
    case 'components':
      return plural(c.after.length, 'component');
    case 'priority':
      return `priority ${c.after}`;
    case 'comment':
      return 'a comment';
    case 'subtasks':
      return plural(c.after.length, 'sub-task');
    default: {
      const never: never = c;
      return String(never);
    }
  }
}

/** What a proposal holds, in a sentence: "4 acceptance criteria and an estimate of 3 points". */
export function proposalWords(changes: readonly Proposed[]): string {
  const said = listed(changes.map(changeWords));
  return said.charAt(0).toUpperCase() + said.slice(1);
}
