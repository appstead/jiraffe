// Jira's rich text (ADF) narrowed from what Jira sends, and turned into plain text (the filter), Markdown (prompts and
// the page's editor) and back: what an agent or a person writes as Markdown becomes ADF only here.
import type { Adf, AdfAttrs, AdfMark } from '../shared/adf.js';
import { arr, obj, str } from './narrow.js';

/** Deeper than any real document: a nesting past it is dropped, so a crafted one cannot exhaust the stack. */
const MAX_DEPTH = 40;

function attrs(v: unknown): AdfAttrs | undefined {
  const o = obj(v);
  const out: AdfAttrs = {};
  for (const [k, x] of Object.entries(o)) {
    if (typeof x === 'string') out[k] = x.slice(0, 2000);
    else if (typeof x === 'number' || typeof x === 'boolean' || x === null) out[k] = x;
  }
  return Object.keys(out).length ? out : undefined;
}

/** What Jira sent, as ADF the page may draw: known keys, primitive attributes, bounded depth. Null: not a document. */
export function narrowAdf(v: unknown, depth = 0): Adf | null {
  const o = obj(v);
  const type = str(o['type']);
  if (!type || depth > MAX_DEPTH) return null;
  const node: Adf = { type };
  if (typeof o['text'] === 'string') node.text = o['text'];
  const a = attrs(o['attrs']);
  if (a) node.attrs = a;
  const marks = arr(o['marks']).flatMap((m): AdfMark[] => {
    const t = str(obj(m)['type']);
    if (!t) return [];
    const ma = attrs(obj(m)['attrs']);
    return [ma ? { type: t, attrs: ma } : { type: t }];
  });
  if (marks.length) node.marks = marks;
  const content = arr(o['content']).flatMap((c) => narrowAdf(c, depth + 1) ?? []);
  if (content.length) node.content = content;
  return node;
}

/** A field that holds rich text on one site and plain text on another: ADF either way. */
export function richOf(v: unknown): Adf | null {
  if (typeof v === 'string') return v.trim() ? markdownToAdf(v) : null;
  const doc = narrowAdf(v);
  return doc && adfToText(doc).trim() ? doc : doc && hasMedia(doc) ? doc : null;
}

function hasMedia(n: Adf): boolean {
  return n.type === 'media' || n.type === 'mediaInline' || (n.content ?? []).some(hasMedia);
}

const BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'blockquote', 'tableRow', 'panel', 'rule', 'taskItem', 'decisionItem', 'mediaSingle', 'expand']);

/** Its words: text, mentions, emoji, links' addresses, one line per block. */
export function adfToText(n: Adf): string {
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  if (n.type === 'mention') return String(n.attrs?.['text'] ?? '');
  if (n.type === 'emoji') return String(n.attrs?.['text'] ?? n.attrs?.['shortName'] ?? '');
  if (n.type === 'inlineCard' || n.type === 'blockCard') return String(n.attrs?.['url'] ?? '');
  if (n.type === 'status') return String(n.attrs?.['text'] ?? '');
  if (n.type === 'date') return dateOf(n.attrs?.['timestamp']);
  const inner = (n.content ?? []).map(adfToText).join(n.type === 'tableRow' ? ' | ' : '');
  return BLOCKS.has(n.type) ? `${inner}\n` : inner;
}

function dateOf(ts: unknown): string {
  const ms = Number(ts);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : '';
}

const SECTION = /^(acceptance criteria|acceptance|ac|definition of done|dod|критерії (приймання|прийняття|готовності)|критерії|критерии (приемки|приёмки))\s*:?$/i;

/** The description has a section of acceptance criteria: a heading, or a line of its own, of that name. */
export function hasAcceptanceSection(doc: Adf | null): boolean {
  if (!doc) return false;
  return (doc.content ?? []).some((b) => {
    if (b.type !== 'heading' && b.type !== 'paragraph') return false;
    const line = adfToText(b).trim().replace(/[*_]/g, '');
    return SECTION.test(line);
  });
}

function inline(nodes: readonly Adf[]): string {
  return nodes.map(inlineOne).join('');
}

function inlineOne(n: Adf): string {
  switch (n.type) {
    case 'text': {
      let t = n.text ?? '';
      const marks = n.marks ?? [];
      const code = marks.some((m) => m.type === 'code');
      if (code) t = `\`${t}\``;
      else {
        if (marks.some((m) => m.type === 'strong')) t = `**${t}**`;
        if (marks.some((m) => m.type === 'em')) t = `*${t}*`;
        if (marks.some((m) => m.type === 'strike')) t = `~~${t}~~`;
      }
      const link = marks.find((m) => m.type === 'link');
      const href = link ? str(link.attrs?.['href']) : '';
      return href ? `[${t}](${href})` : t;
    }
    case 'hardBreak':
      return '\n';
    case 'mention':
      return String(n.attrs?.['text'] ?? '@someone');
    case 'emoji':
      return String(n.attrs?.['text'] ?? n.attrs?.['shortName'] ?? '');
    case 'inlineCard':
      return String(n.attrs?.['url'] ?? '');
    case 'status':
      return `[${String(n.attrs?.['text'] ?? '')}]`;
    case 'date':
      return dateOf(n.attrs?.['timestamp']);
    case 'mediaInline':
      return '[attachment]';
    default:
      return inline(n.content ?? []);
  }
}

function indent(text: string, by: string): string {
  return text
    .split('\n')
    .map((l, i) => (i === 0 || !l ? l : by + l))
    .join('\n');
}

function block(n: Adf, depth = 0): string {
  const kids = n.content ?? [];
  switch (n.type) {
    case 'doc':
      return blocks(kids, depth);
    case 'paragraph':
      return inline(kids);
    case 'heading':
      return `${'#'.repeat(Math.min(6, Math.max(1, Number(n.attrs?.['level']) || 1)))} ${inline(kids)}`;
    case 'bulletList':
    case 'orderedList': {
      const start = Number(n.attrs?.['order']) || 1;
      return kids.map((item, i) => {
        const mark = n.type === 'orderedList' ? `${start + i}. ` : '- ';
        return mark + indent(blocks(item.content ?? [], depth + 1, '\n'), ' '.repeat(mark.length));
      }).join('\n');
    }
    case 'taskList':
      return kids.map((item) => `- [${item.attrs?.['state'] === 'DONE' ? 'x' : ' '}] ${inline(item.content ?? [])}`).join('\n');
    case 'decisionList':
      return kids.map((item) => `- ${inline(item.content ?? [])}`).join('\n');
    case 'codeBlock': {
      const lang = str(n.attrs?.['language']);
      return `\`\`\`${lang}\n${kids.map((k) => k.text ?? '').join('')}\n\`\`\``;
    }
    case 'blockquote':
      return blocks(kids, depth).split('\n').map((l) => `> ${l}`).join('\n');
    case 'panel': {
      const kind = str(n.attrs?.['panelType']) || 'info';
      return `> **${kind[0]!.toUpperCase()}${kind.slice(1)}:** ${blocks(kids, depth).split('\n').join('\n> ')}`;
    }
    case 'rule':
      return '---';
    case 'expand':
    case 'nestedExpand':
      return `**${str(n.attrs?.['title']) || 'Details'}**\n\n${blocks(kids, depth)}`;
    case 'table': {
      const rows = kids.map((r) => (r.content ?? []).map((c) => blocks(c.content ?? [], depth).replace(/\n+/g, ' ').replace(/\|/g, '\\|')));
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]): string => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return [line(rows[0]!), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n');
    }
    case 'mediaSingle':
    case 'mediaGroup':
    case 'media':
      return '[attachment]';
    case 'blockCard':
    case 'embedCard':
      return String(n.attrs?.['url'] ?? '');
    default:
      return kids.length ? blocks(kids, depth) : inlineOne(n);
  }
}

function blocks(nodes: readonly Adf[], depth: number, sep = '\n\n'): string {
  return nodes.map((n) => block(n, depth)).filter((t) => t !== '').join(sep);
}

/** The document as Markdown: what an agent reads, and what the page's editor starts from. */
export function adfToMarkdown(doc: Adf | null): string {
  return doc ? block(doc).trim() : '';
}

/** Nodes Markdown has no words for: an edit of a document that holds them as Markdown would lose them. */
export function lossyNodes(doc: Adf | null): string[] {
  const found = new Set<string>();
  const walk = (n: Adf): void => {
    if (['media', 'mediaSingle', 'mediaGroup', 'mediaInline', 'panel', 'expand', 'nestedExpand', 'layoutSection', 'extension', 'bodiedExtension', 'inlineExtension', 'status', 'date', 'mention'].includes(n.type)) found.add(n.type);
    if (n.type === 'table' && (n.content ?? []).some((r) => (r.content ?? []).some((c) => Number(c.attrs?.['colspan']) > 1 || Number(c.attrs?.['rowspan']) > 1))) found.add('merged table cells');
    (n.content ?? []).forEach(walk);
  };
  if (doc) walk(doc);
  return [...found];
}

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

/** Markdown's inline marks as ADF text: bold, italic, strike, code, links (http, https, mailto) and bare addresses. */
export function inlineAdf(text: string): Adf[] {
  const out: Adf[] = [];
  const push = (t: string, marks: AdfMark[] = []): void => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && last.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text = (last.text ?? '') + t;
    else out.push(marks.length ? { type: 'text', text: t, marks } : { type: 'text', text: t });
  };
  const walk = (s: string, marks: AdfMark[]): void => {
    const re = /`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(?!\s)(.+?)\*|(?<![\w])_(?!\s)(.+?)_(?![\w])|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      push(s.slice(at, m.index), marks);
      at = m.index + m[0].length;
      if (m[1] !== undefined) push(m[1], [...marks, { type: 'code' }]);
      else if (m[2] !== undefined || m[3] !== undefined) walk(m[2] ?? m[3]!, [...marks, { type: 'strong' }]);
      else if (m[4] !== undefined) walk(m[4], [...marks, { type: 'strike' }]);
      else if (m[5] !== undefined || m[6] !== undefined) walk(m[5] ?? m[6]!, [...marks, { type: 'em' }]);
      else if (m[7] !== undefined) {
        const href = m[8]!;
        if (SAFE_URL.test(href)) walk(m[7], [...marks, { type: 'link', attrs: { href } }]);
        else push(m[0], marks);
      } else if (m[9] !== undefined) push(m[9], [...marks, { type: 'link', attrs: { href: m[9] } }]);
    }
    push(s.slice(at), marks);
  };
  text.split('\n').forEach((line, i) => {
    if (i > 0) out.push({ type: 'hardBreak' });
    walk(line, []);
  });
  return out;
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function cells(line: string): string[] {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function paragraph(text: string): Adf {
  const content = inlineAdf(text);
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
}

/** A list from its lines: nested by indentation, its items' own paragraphs kept. */
function list(lines: readonly string[]): Adf {
  const first = LIST_ITEM.exec(lines[0]!)!;
  const base = first[1]!.length;
  const ordered = /\d/.test(first[2]!);
  const items: string[][] = [];
  for (const l of lines) {
    const m = LIST_ITEM.exec(l);
    if (m && m[1]!.length <= base) items.push([m[3]!]);
    else items[items.length - 1]?.push(l.slice(Math.min(base + 2, l.length - l.trimStart().length)));
  }
  const node: Adf = {
    type: ordered ? 'orderedList' : 'bulletList',
    content: items.map((item) => {
      const [head, ...rest] = item;
      const checkbox = /^\[( |x|X)\]\s+/.exec(head!);
      const lead = checkbox ? `${checkbox[1] === ' ' ? '☐' : '☑'} ${head!.slice(checkbox[0].length)}` : head!;
      const nested = rest.length ? parseBlocks(rest.join('\n')) : [];
      return { type: 'listItem', content: [paragraph(lead), ...nested] };
    }),
  };
  const start = Number.parseInt(first[2]!, 10);
  if (ordered && start > 1) node.attrs = { order: start };
  return node;
}

function parseBlocks(md: string): Adf[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Adf[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) code.push(lines[i++]!);
      i++;
      const node: Adf = { type: 'codeBlock', content: code.length ? [{ type: 'text', text: code.join('\n') }] : [] };
      if (fence[2]) node.attrs = { language: fence[2] };
      if (!code.length) delete node.content;
      out.push(node);
      continue;
    }
    const heading = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      out.push({ type: 'heading', attrs: { level: heading[1]!.length }, content: inlineAdf(heading[2]!) });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ type: 'rule' });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quoted.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      out.push({ type: 'blockquote', content: parseBlocks(quoted.join('\n')).filter((b) => b.type === 'paragraph' || b.type.endsWith('List') || b.type === 'codeBlock') });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) {
      const rows = [cells(line)];
      i += 2;
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) rows.push(cells(lines[i++]!));
      out.push({
        type: 'table',
        content: rows.map((r, ri) => ({ type: 'tableRow', content: r.map((c) => ({ type: ri === 0 ? 'tableHeader' : 'tableCell', content: [paragraph(c)] })) })),
      });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const taken: string[] = [];
      const first = LIST_ITEM.exec(line)!;
      const base = first[1]!.length;
      const numbered = /\d/.test(first[2]!);
      while (i < lines.length) {
        const l = lines[i]!;
        const item = LIST_ITEM.exec(l);
        // A list of the other kind at the same depth is a list of its own.
        if (item && item[1]!.length <= base && /\d/.test(item[2]!) !== numbered) break;
        if (!l.trim()) {
          // A blank line goes on the list only when the list goes on after it.
          const next = lines[i + 1];
          if (next !== undefined && (LIST_ITEM.test(next) || next.length - next.trimStart().length > base)) {
            i++;
            continue;
          }
          break;
        }
        if (!LIST_ITEM.test(l) && l.length - l.trimStart().length <= base) break;
        taken.push(l);
        i++;
      }
      out.push(list(taken));
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^\s*(#{1,6}\s|```|~~~|>)/.test(lines[i]!) && !LIST_ITEM.test(lines[i]!)) para.push(lines[i++]!.trim());
    if (para.length) out.push(paragraph(para.join('\n')));
    else i++;
  }
  return out;
}

/** Markdown as an ADF document Jira takes: headings, lists, code, quotes, tables, rules, inline marks and links. */
export function markdownToAdf(md: string): Adf {
  const content = parseBlocks(md);
  return { type: 'doc', attrs: { version: 1 }, content: content.length ? content : [] };
}

/** A document with more blocks at its end. */
export function appendBlocks(doc: Adf | null, more: readonly Adf[]): Adf {
  const base = doc && doc.type === 'doc' ? doc : markdownToAdf('');
  return { ...base, attrs: { version: 1 }, content: [...(base.content ?? []), ...more] };
}

/** Jira refuses a document whose `version` is missing; one narrowed from it keeps everything else as it was. */
export function asDoc(doc: Adf): Adf {
  return doc.type === 'doc' ? { ...doc, attrs: { ...doc.attrs, version: 1 } } : { type: 'doc', attrs: { version: 1 }, content: [doc] };
}
