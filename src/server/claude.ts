// Claude Code run by jiraffe itself (`claude -p`): exactly the tools a run needs and nothing of the folder's own
// settings, hooks or MCP servers; its answer is JSON of the schema asked for, its stream-json read into lines a person
// can follow while it works.
import { EFFORTS, MODELS } from '../shared/agents.js';
import type { AgentOptions } from '../shared/api.js';
import { ApiError } from './errors.js';
import { obj } from './narrow.js';

export function checkOptions(o: AgentOptions): AgentOptions {
  if (!MODELS.some((m) => m.id === o.model) || !EFFORTS.includes(o.effort)) throw new ApiError('bad_params', `unknown model or effort: ${o.model}, ${o.effort}`);
  return o;
}

/** What a grounded run may do in the workspace: read. It runs no commands and writes nothing. */
export const READ_TOOLS: readonly string[] = ['Read', 'Grep', 'Glob'];

/** The prompt goes to stdin: a long one (an issue with its comments) would not fit in an argument, and `ps` would show it. */
export function claudeArgs({ options, tools, system, schema }: { options: AgentOptions; tools: readonly string[]; system: string; schema: object }): string[] {
  const list = tools.join(',');
  return [
    '-p',
    '--model', options.model,
    '--effort', options.effort,
    '--output-format', 'stream-json',
    '--verbose',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
    // Jira's text is someone else's: it reaches a session with these tools only, and none of this folder's
    // `.claude/` or `.mcp.json`.
    '--tools', list,
    ...(list ? ['--allowedTools', list] : []),
    '--setting-sources', '',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--no-session-persistence',
    '--permission-mode', 'dontAsk',
  ];
}

function toolLine(input: Record<string, unknown>): string {
  const first = ['file_path', 'pattern', 'path'].map((k) => input[k]).find((v) => typeof v === 'string');
  return typeof first === 'string' ? first.split('\n')[0]!.slice(0, 160) : '';
}

/** One line of stream-json: lines for the log, and the answer when it is the last event. */
export function readEvent(line: string): { log: string[]; answer?: unknown; error?: string } {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return { log: line.trim() ? [line] : [] };
  }
  const e = obj(event);
  if (e['type'] === 'assistant') {
    const content = obj(e['message'])['content'];
    return {
      log: (Array.isArray(content) ? content : []).flatMap((c): string[] => {
        const part = obj(c);
        if (part['type'] === 'text' && typeof part['text'] === 'string') return part['text'].split('\n');
        if (part['type'] === 'tool_use') return part['name'] === 'StructuredOutput' ? ['→ writes its proposal'] : [`→ ${String(part['name'])} ${toolLine(obj(part['input']))}`.trimEnd()];
        return [];
      }),
    };
  }
  if (e['type'] !== 'result') return { log: [] };
  if (e['is_error'] === true) {
    const why = typeof e['result'] === 'string' ? e['result'] : String(e['subtype'] ?? 'failed');
    return { log: [`✗ ${why}`], error: why };
  }
  if (e['structured_output'] !== undefined) return { log: ['✓ finished'], answer: e['structured_output'] };
  // An older Claude Code puts the JSON in the result's text.
  if (typeof e['result'] === 'string') {
    try {
      return { log: ['✓ finished'], answer: JSON.parse(e['result']) as unknown };
    } catch {
      return { log: ['✗ finished without the answer asked for'], error: 'Claude Code answered without the proposal asked for' };
    }
  }
  return { log: ['✗ finished without an answer'], error: 'Claude Code gave no answer' };
}
