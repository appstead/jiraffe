// Jira's rich text in and out: what an agent or a person writes as Markdown must reach Jira as the same structure,
// and nothing Jira sends may become something the page runs or a link it should not open.
import assert from 'node:assert/strict';
import test from 'node:test';

import { adfToMarkdown, adfToText, hasAcceptanceSection, inlineAdf, lossyNodes, markdownToAdf, narrowAdf, richOf } from '../src/server/adf.js';
import { withoutSection } from '../src/server/issue-text.js';

test('adf: Markdown becomes the document Jira takes and reads back as the same Markdown', () => {
  const md = ['## Goal', '', 'Users **must** see `id` and [docs](https://example.com).', '', '- one', '- two', '  - nested', '', '1. first', '2. second', '', '```ts', 'const a = 1;', '```', '', '> quoted', '', '| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n');
  const doc = markdownToAdf(md);
  assert.equal(doc.type, 'doc');
  assert.equal(doc.attrs?.['version'], 1, 'Jira refuses a document without its version');
  assert.deepEqual(doc.content?.map((b) => b.type), ['heading', 'paragraph', 'bulletList', 'orderedList', 'codeBlock', 'blockquote', 'table']);
  const nested = doc.content?.[2]?.content?.[1]?.content?.[1];
  assert.equal(nested?.type, 'bulletList', 'an indented item is a list inside its item');
  assert.equal(adfToMarkdown(doc), md);
});

test('adf: only http, https and mailto links become links', () => {
  const nodes = inlineAdf('[a](javascript:alert(1)) [b](https://ok.example) see https://x.example/p.');
  const links = nodes.filter((n) => n.marks?.some((m) => m.type === 'link')).map((n) => n.marks?.find((m) => m.type === 'link')?.attrs?.['href']);
  assert.deepEqual(links, ['https://ok.example', 'https://x.example/p']);
  assert.ok(nodes.some((n) => n.text?.includes('[a](javascript:alert(1))')), 'the unsafe one stays as text');
});

test('adf: what Jira sends is narrowed to known shapes, primitive attributes and a bounded depth', () => {
  let deep: unknown = { type: 'text', text: 'bottom' };
  for (let i = 0; i < 100; i++) deep = { type: 'paragraph', content: [deep] };
  const n = narrowAdf({ type: 'doc', attrs: { version: 1, evil: { nested: true }, fn: 'x' }, content: [deep, 'junk', { noType: 1 }] });
  assert.deepEqual(n?.attrs, { version: 1, fn: 'x' });
  assert.equal(n?.content?.length, 1);
  let depth = 0;
  for (let x = n?.content?.[0]; x; x = x.content?.[0]) depth++;
  assert.ok(depth <= 41, `depth ${depth}`);
  assert.equal(narrowAdf('a string'), null);
});

test('adf: a field of plain text is rich text too, and an empty document is no value', () => {
  assert.equal(richOf('   '), null);
  assert.equal(richOf({ type: 'doc', content: [{ type: 'paragraph' }] }), null);
  assert.equal(adfToText(richOf('- a\n- b')!).trim(), 'a\nb');
});

test('adf: a description section of acceptance criteria counts as criteria, and is replaced, not doubled', () => {
  const doc = markdownToAdf('Context here.\n\n## Acceptance criteria\n\n- works\n\n## Notes\n\nkeep me');
  assert.equal(hasAcceptanceSection(doc), true);
  assert.equal(hasAcceptanceSection(markdownToAdf('Just text about acceptance criteria in a sentence.')), false);
  assert.equal(adfToMarkdown(withoutSection(doc)), 'Context here.\n\n## Notes\n\nkeep me');
  assert.equal(hasAcceptanceSection(markdownToAdf('**Критерії приймання:**\n\n- a')), true);
});

test('adf: nodes Markdown cannot keep are named before an edit would drop them', () => {
  const doc = narrowAdf({ type: 'doc', content: [{ type: 'mediaSingle', content: [{ type: 'media', attrs: { id: 'x' } }] }, { type: 'paragraph', content: [{ type: 'mention', attrs: { text: '@Ann' } }] }] });
  assert.deepEqual(lossyNodes(doc).sort(), ['media', 'mediaSingle', 'mention']);
  assert.deepEqual(lossyNodes(markdownToAdf('plain')), []);
});
