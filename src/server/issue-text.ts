// An issue's description and its acceptance criteria apart: on a site without an Acceptance criteria field, they are a
// section of the description, which agents and the editor treat as a field of its own.
import type { Adf, Issue } from '../shared/api.js';
import { adfToMarkdown, asDoc, hasAcceptanceSection } from './adf.js';

/** The description without its acceptance criteria section, so a new one replaces it rather than doubling it. */
export function withoutSection(doc: Adf | null): Adf | null {
  if (!doc) return null;
  const blocks = doc.content ?? [];
  const at = blocks.findIndex((b) => (b.type === 'heading' || b.type === 'paragraph') && hasAcceptanceSection({ type: 'doc', content: [b] }));
  if (at < 0) return asDoc(doc);
  const level = blocks[at]!.type === 'heading' ? Number(blocks[at]!.attrs?.['level']) || 1 : 7;
  const end = blocks.findIndex((b, i) => i > at && b.type === 'heading' && (Number(b.attrs?.['level']) || 1) <= level);
  return asDoc({ ...doc, content: [...blocks.slice(0, at), ...(end < 0 ? [] : blocks.slice(end))] });
}

/** The blocks of the description's acceptance criteria section, its heading included; none when it has none. */
export function sectionBlocks(doc: Adf | null): Adf[] {
  if (!doc) return [];
  const kept = new Set((withoutSection(doc)?.content ?? []).map((b) => JSON.stringify(b)));
  return (doc.content ?? []).filter((b) => !kept.has(JSON.stringify(b)));
}

/** The issue's acceptance criteria as Markdown: its field, or the section of its description without its heading. */
export function acceptanceMarkdown(issue: Pick<Issue, 'acceptance' | 'description'>, field: boolean): string {
  if (field) return adfToMarkdown(issue.acceptance);
  const section: Adf = { type: 'doc', content: sectionBlocks(issue.description) };
  return adfToMarkdown(section).replace(/^#{1,6} .*\n+/, '').replace(/^\*{0,2}(acceptance criteria|ac)\*{0,2}:?\s*\n+/i, '').trim();
}

/** The description without its acceptance criteria section, as Markdown. */
export function descriptionMarkdown(issue: Pick<Issue, 'description'>, field: boolean): string {
  return adfToMarkdown(field ? issue.description : withoutSection(issue.description));
}
