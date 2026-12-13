// Jira's rich text drawn with the page's own elements: nothing of it becomes HTML, links open only as http(s).
import type { ComponentChildren } from 'preact';

import type { Adf } from '../shared/adf';
import { openLink } from './api';

function href(v: unknown): string | null {
  return typeof v === 'string' && /^(https?:\/\/|mailto:)/i.test(v) ? v : null;
}

function Link({ to, children }: { to: string | null; children: ComponentChildren }) {
  if (!to) return <>{children}</>;
  return (
    <a
      href={to}
      onClick={(e) => {
        e.preventDefault();
        openLink(to);
      }}
    >
      {children}
    </a>
  );
}

function Text({ node }: { node: Adf }) {
  let out: ComponentChildren = node.text ?? '';
  for (const m of node.marks ?? []) {
    switch (m.type) {
      case 'strong':
        out = <strong>{out}</strong>;
        break;
      case 'em':
        out = <em>{out}</em>;
        break;
      case 'strike':
        out = <s>{out}</s>;
        break;
      case 'code':
        out = <code>{out}</code>;
        break;
      case 'underline':
        out = <u>{out}</u>;
        break;
      case 'subsup':
        out = m.attrs?.['type'] === 'sup' ? <sup>{out}</sup> : <sub>{out}</sub>;
        break;
      case 'link':
        out = <Link to={href(m.attrs?.['href'])}>{out}</Link>;
        break;
      default:
        break;
    }
  }
  return <>{out}</>;
}

function Kids({ of }: { of: Adf }) {
  return (
    <>
      {(of.content ?? []).map((c, i) => (
        <Node node={c} key={i} />
      ))}
    </>
  );
}

const PANEL: Record<string, string> = { info: 'info', note: 'info', success: 'ok', warning: 'warn', error: 'bad', tip: 'ok' };

function Node({ node }: { node: Adf }) {
  const a = node.attrs ?? {};
  switch (node.type) {
    case 'doc':
      return <Kids of={node} />;
    case 'text':
      return <Text node={node} />;
    case 'paragraph':
      return (
        <p>
          <Kids of={node} />
        </p>
      );
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(a['level']) || 1));
      const H = `h${Math.min(6, level + 2)}` as 'h3';
      return (
        <H>
          <Kids of={node} />
        </H>
      );
    }
    case 'hardBreak':
      return <br />;
    case 'bulletList':
      return (
        <ul>
          <Kids of={node} />
        </ul>
      );
    case 'orderedList':
      return (
        <ol start={Number(a['order']) || 1}>
          <Kids of={node} />
        </ol>
      );
    case 'listItem':
      return (
        <li>
          <Kids of={node} />
        </li>
      );
    case 'taskList':
      return (
        <ul class="tasks">
          <Kids of={node} />
        </ul>
      );
    case 'taskItem':
      return (
        <li>
          <input type="checkbox" checked={a['state'] === 'DONE'} disabled />
          <Kids of={node} />
        </li>
      );
    case 'decisionList':
      return (
        <ul class="tasks">
          <Kids of={node} />
        </ul>
      );
    case 'decisionItem':
      return (
        <li>
          ◆ <Kids of={node} />
        </li>
      );
    case 'codeBlock':
      return (
        <pre class="code">
          <code>{(node.content ?? []).map((c) => c.text ?? '').join('')}</code>
        </pre>
      );
    case 'blockquote':
      return (
        <blockquote>
          <Kids of={node} />
        </blockquote>
      );
    case 'rule':
      return <hr />;
    case 'panel':
      return (
        <div class={`panel ${PANEL[String(a['panelType'] ?? 'info')] ?? 'info'}`}>
          <Kids of={node} />
        </div>
      );
    case 'expand':
    case 'nestedExpand':
      return (
        <details class="expand">
          <summary>{String(a['title'] ?? '') || 'Details'}</summary>
          <Kids of={node} />
        </details>
      );
    case 'table':
      return (
        <div class="table-wrap">
          <table class="adf-table">
            <tbody>
              <Kids of={node} />
            </tbody>
          </table>
        </div>
      );
    case 'tableRow':
      return (
        <tr>
          <Kids of={node} />
        </tr>
      );
    case 'tableHeader':
      return (
        <th colSpan={Number(a['colspan']) || 1} rowSpan={Number(a['rowspan']) || 1}>
          <Kids of={node} />
        </th>
      );
    case 'tableCell':
      return (
        <td colSpan={Number(a['colspan']) || 1} rowSpan={Number(a['rowspan']) || 1}>
          <Kids of={node} />
        </td>
      );
    case 'mention':
      return <span class="mention">{String(a['text'] ?? '@someone')}</span>;
    case 'emoji':
      return <span>{String(a['text'] ?? a['shortName'] ?? '')}</span>;
    case 'status':
      return <span class="lozenge">{String(a['text'] ?? '')}</span>;
    case 'date': {
      const ms = Number(a['timestamp']);
      return <span class="lozenge plain">{Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleDateString() : ''}</span>;
    }
    case 'inlineCard':
    case 'blockCard':
    case 'embedCard': {
      const url = href(a['url']);
      return <Link to={url}>{String(a['url'] ?? '')}</Link>;
    }
    case 'mediaSingle':
    case 'mediaGroup':
      return (
        <div class="media-row">
          <Kids of={node} />
        </div>
      );
    case 'media':
    case 'mediaInline':
      return <span class="lozenge plain" title="An attachment shown in Jira">📎 {String(a['alt'] ?? a['__fileName'] ?? 'attachment')}</span>;
    default:
      return node.content ? <Kids of={node} /> : node.text ? <>{node.text}</> : null;
  }
}

export function Rich({ doc, empty = 'None' }: { doc: Adf | null; empty?: string }) {
  if (!doc || !(doc.content ?? []).length) return <p class="faint">{empty}</p>;
  return (
    <div class="rich">
      <Node node={doc} />
    </div>
  );
}
