// The board's filters, applied on the page to the cards it has: each keystroke filters at once, Jira is not asked.
import type { Card, Check, Person } from '../shared/api';

export interface Filters {
  /** Words that must all be in the key, summary, description or labels; case does not matter. */
  text: string;
  /** '' anyone, 'me', 'none' (unassigned), or an account id. */
  assignee: string;
  /** '' anyone, 'me', or an account id. */
  reporter: string;
  /** Status ids; none: every status. */
  statuses: string[];
  /** Issue type's name; '' every type. */
  type: string;
  /** Only cards that miss a required part. */
  incomplete: boolean;
}

export const NO_FILTERS: Filters = { text: '', assignee: '', reporter: '', statuses: [], type: '', incomplete: false };

export function active(f: Filters): boolean {
  return Boolean(f.text.trim() || f.assignee || f.reporter || f.statuses.length || f.type || f.incomplete);
}

export function missing(card: Pick<Card, 'filled'>, required: readonly Check[]): Check[] {
  return required.filter((c) => !card.filled[c]);
}

function person(want: string, who: Person | null, me: string | null): boolean {
  if (!want) return true;
  if (want === 'none') return who === null;
  if (want === 'me') return who !== null && who.accountId === me;
  return who?.accountId === want;
}

/** Each card once, lower-cased, so a keystroke does not redo it for every card. */
const haystacks = new WeakMap<Card, string>();
function haystack(c: Card): string {
  let h = haystacks.get(c);
  if (h === undefined) {
    h = `${c.key} ${c.summary} ${c.text} ${c.labels.join(' ')}`.toLowerCase();
    haystacks.set(c, h);
  }
  return h;
}

export function filterCards(cards: readonly Card[], f: Filters, { required, me }: { required: readonly Check[]; me: string | null }): Card[] {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  const statuses = new Set(f.statuses);
  return cards.filter(
    (c) =>
      person(f.assignee, c.assignee, me) &&
      person(f.reporter, c.reporter, me) &&
      (!statuses.size || statuses.has(c.status.id)) &&
      (!f.type || c.type.name === f.type) &&
      (!f.incomplete || missing(c, required).length > 0) &&
      words.every((w) => haystack(c).includes(w))
  );
}

/** The people of the cards, for the filters' lists: by name, each once. */
export function peopleOf(cards: readonly Card[], pick: (c: Card) => Person | null): Person[] {
  const byId = new Map<string, Person>();
  for (const c of cards) {
    const p = pick(c);
    if (p) byId.set(p.accountId, p);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
