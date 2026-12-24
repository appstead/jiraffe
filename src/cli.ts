#!/usr/bin/env node
// jiraffe [--root <folder>] [--port <n>] [--no-open]   serves the page and opens it in the browser
// jiraffe serve --embed [--root <folder>]               for Claudestrator: prints {"port","token"} and lives until stdin closes
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_REQUIRED } from './shared/agents.js';
import type { Tools } from './shared/api.js';
import { Account } from './server/account.js';
import { Agents } from './server/agents.js';
import { handlers } from './server/api.js';
import { Claudestrator, findClaudestrator } from './server/claudestrator.js';
import { CredentialStore } from './server/credentials.js';
import { processRunner, processSpawner } from './server/exec.js';
import { serve } from './server/http.js';
import { NewsReader } from './server/news.js';
import { PrefsStore } from './server/prefs.js';
import type { Fetch } from './server/jira-http.js';

const USAGE = `jiraffe: a Jira board with AI agents.

  jiraffe [--root <folder>] [--port <n>] [--no-open]
  jiraffe serve --embed [--root <folder>]

  --root   the workspace whose code a grounded agent reads (default: $JIRAFFE_ROOT, else Claudestrator's workspace
           when it runs jiraffe, else the current folder)
  --port   the local port (default: any free one)
  --embed  for Claudestrator: print {"port","token"} as one JSON line, and stop when stdin closes

  Jira: the page's Connect form, or JIRAFFE_SITE, JIRAFFE_EMAIL and JIRAFFE_TOKEN (an API token from id.atlassian.com).`;

interface Args {
  root: string;
  port: number;
  open: boolean;
  embed: boolean;
}

export function parse(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Args | string {
  const a: Args = { root: env['JIRAFFE_ROOT'] || env['CLAUDESTRATOR_WORKSPACE'] || process.cwd(), port: 0, open: true, embed: false };
  const words = [...argv];
  if (words[0] === 'serve') words.shift();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === '--root') a.root = words[++i] ?? '';
    else if (w === '--port') a.port = Number(words[++i]);
    else if (w === '--no-open') a.open = false;
    else if (w === '--embed') a.embed = true;
    else if (w === '--help' || w === '-h') return USAGE;
    else return `unknown argument ${w}\n\n${USAGE}`;
  }
  if (!a.root) return '--root needs a folder';
  if (!Number.isInteger(a.port) || a.port < 0 || a.port > 65535) return '--port needs a port number';
  a.root = path.resolve(a.root);
  return a;
}

async function main(): Promise<number> {
  const args = parse(process.argv.slice(2));
  if (typeof args === 'string') {
    process.stderr.write(`${args}\n`);
    return args === USAGE ? 0 : 2;
  }
  if (!(await fs.promises.stat(args.root).then((s) => s.isDirectory(), () => false))) {
    process.stderr.write(`jiraffe: ${args.root} is not a folder\n`);
    return 2;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(await fs.promises.readFile(path.join(here, '..', '..', 'package.json'), 'utf8')) as { version?: string };
  const runner = processRunner();
  const claude = process.env['JIRAFFE_CLAUDE'] || 'claude';
  const account = new Account({ store: new CredentialStore(), fetch: globalThis.fetch as unknown as Fetch });
  const cli = await findClaudestrator({ env: process.env, root: args.root });
  const claudestrator = cli ? new Claudestrator({ cli, runner, cwd: args.root }) : null;
  const agents = new Agents({ jira: () => account.jira(), spawner: processSpawner(), claudestrator, claude, root: args.root });
  const log = (l: string): void => void process.stderr.write(`${l}\n`);

  let tools: { at: number; value: Promise<Tools> } | null = null;
  const toolsNow = (): Promise<Tools> => {
    if (!tools || Date.now() - tools.at > 60_000) tools = { at: Date.now(), value: runner.run(claude, ['--version'], { cwd: args.root }).then((r) => ({ claude: r.code === 0, claudestrator: cli })) };
    return tools.value;
  };

  const prefs = new PrefsStore();
  const news = new NewsReader({
    runs: () => agents.list(),
    tasks: () => agents.tasks(),
    mine: async () => (await (await account.jira()).board({ source: { kind: 'mine' }, jql: '', oldDone: false, refresh: false })).cards,
    required: async () => (await prefs.load())?.required ?? DEFAULT_REQUIRED,
  });
  const token = randomBytes(24).toString('base64url');
  const server = await serve({
    handlers: handlers({ root: args.root, version: pkg.version ?? '0.0.0', account, agents, tools: toolsNow, prefs, news }),
    news: () => news.read(),
    uiDir: path.join(here, '..', 'ui'),
    token,
    port: args.port,
    log,
  });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    const ended = Promise.race([agents.shutdown(), new Promise<void>((done) => setTimeout(done, 10_000).unref())]);
    void ended.then(() => server.close()).finally(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  if (args.embed) {
    process.stdout.write(`${JSON.stringify({ port: server.port, token })}\n`);
    process.stdin.on('end', stop);
    process.stdin.resume();
    return -1;
  }
  // The token rides in the fragment: a browser sends it in no request and no Referer, and the page removes it.
  const page = `http://127.0.0.1:${server.port}/`;
  const url = `${page}#token=${token}`;
  process.stdout.write(`jiraffe: ${args.root}\n`);
  if (!args.open) {
    process.stdout.write(`${url}\n`);
    return -1;
  }
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  void runner.run(cmd, [url], { cwd: args.root, timeoutMs: 15_000 }).then((r) => {
    // explorer exits with 1 after it opened the page all the same.
    const opened = r.code === 0 || (cmd === 'explorer' && r.code === 1);
    process.stdout.write(opened ? `opened in your browser: ${page}\n` : `could not open a browser: open ${url}\n`);
  });
  return -1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main().then(
    (code) => {
      if (code >= 0) process.exit(code);
    },
    (e: unknown) => {
      process.stderr.write(`jiraffe: ${e instanceof Error ? e.message : String(e)}\n`);
      process.exit(1);
    }
  );
}
