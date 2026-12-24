# AI Agent Instructions

Guidance for AI coding agents (Claude Code, Codex, Cursor, Aider, Copilot, JetBrains AI, …) in this
repository. `AGENTS.md` is a symlink to this file — edit only `CLAUDE.md`.

## Project

jiraffe: a Jira board with AI agents, for a developer or lead who wants their board readable and their issues ready
to start. **Board** shows a board's columns and cards as Jira does, filters by text (key, title, description, labels),
assignee, reporter, status and type, and marks on each card what it lacks (description, acceptance criteria,
estimate, components, assignee…). An open card shows everything of its issue and edits it. Agents (Claude Code)
fill what a card lacks, answer a question about it, or split it into sub-tasks; every proposal is reviewed before
anything is written to Jira. Claudestrator's scenarios start on an issue from its card. **My work** is the same board
of the issues assigned to you. It runs on its own (`jiraffe`: a local server and its page in the browser) and as a
Claudestrator plugin (a **Jira** item in the dashboard's menu with the same two pages, the same server as its
sidecar). What matters most: never write to Jira what the person did not see and confirm, never let the API token
leave the server, and never lose a colleague's concurrent edit.

| | |
|---|---|
| Languages | TypeScript 5.9 (strict), Node.js ≥ 22 |
| Frameworks | none on the server (`node:http`, `fetch`, `node:child_process`); Preact on the page, bundled by esbuild |
| Data and infrastructure | Jira Cloud REST v3 and Agile 1.0 (email + API token); `claude` (Claude Code) and `claudestrator` when present |
| Repository shape | one package; also a Claudestrator library (`library.yaml`, `prompts/`) |

Plan and phases: `docs/plans/jiraffe-plan.md`.

## Commands

Run from the repository root.

| Command | Purpose |
|---------|---------|
| `npm ci` | Install dependencies |
| `npm run dev` | Build and start; opens the page (`--no-open` to not, `--root <folder>` for the code agents read) |
| `npm run build` | Server to `dist/`, page to `dist/ui/`, page tests to `dist/test/ui/` |

**Gates** — run in this order for every change.

| Gate | Command |
|------|---------|
| lint | `npm run lint` |
| typecheck / compile | `npm run typecheck` |
| test | `npm test` · one file: `npm run build && node --test dist/test/<name>.test.js` |
| build | `npm run build` |

Environment: none required; the page's Connect form saves the site, email and API token to
`~/.jiraffe/credentials.json` (mode 0600). `JIRAFFE_SITE`, `JIRAFFE_EMAIL`, `JIRAFFE_TOKEN` take precedence when all
three are set; `JIRAFFE_ROOT` is the workspace grounded agents read; `JIRAFFE_CLAUDE` the `claude` command.

## Architecture

```
src/cli.ts            jiraffe [--root] [--port] [--no-open] | jiraffe serve --embed (for Claudestrator)
src/shared/           what server and page share: the API contract (types), ADF types, checks and models, words, the theme
src/server/           http + token, account + credentials, jira-http + jira (REST, parsers), adf + issue-text
                      (ADF ↔ Markdown), agents + claude + suggest (proposals), claudestrator (its CLI), news (for its Home)
src/ui/               the page: Preact; board + boards, issue drawer, agent dialogs, runs bar, task (Claudestrator's, on a
                      card), setup (steps left), host (what Claudestrator's header is told); styles.css with --jf-* tokens
library.yaml, prompts/ the Claudestrator plugin (menu "Jira", pages board and mine) and its ticket-groomer scenario
test/                 node:test against a fake Jira (fetch) and a fake claude; test/ui/ with happy-dom
```

**Invariants**

- **Every call to Jira goes through `JiraHttp` (`src/server/jira-http.ts`), and every process through `Runner` or
  `Spawner` (`src/server/exec.ts`) with an argument array, a timeout and a cancel signal.** Tests pass fakes of both.
  Reference: `jira.ts`, `agents.ts`.
- **Data from Jira, `claude`, the claudestrator CLI and the page arrives as `unknown` and is parsed once, at the
  edge.** Reference: `jira.ts` (`parseCard`, `parseIssue`), `suggest.ts` (`parseProposal`).
- **Nothing reaches Jira from an agent without the page's confirmation.** The server takes `confirmed: true` for
  `applyRun` and `disconnect` and refuses without it; an agent's text change is refused as `stale` when the issue
  changed since it was read. Reference: `agents.ts` (`apply`).
- **The API token never leaves the server.** The page gets the connection without it; logs and errors never carry it.
- **The server listens on 127.0.0.1 only and every API call carries the session token** (`x-jiraffe-token`).
- **Jira's rich text is drawn with Preact elements, never `innerHTML`.** Reference: `src/ui/adf.tsx`.
- **jiraffe imports nothing of Claudestrator.** It talks to it through the `claudestrator` CLI and the plugin contract.
- **The page's colours come only from the `--jf-*` tokens at the top of `src/ui/styles.css`.** Inside Claudestrator,
  the host's theme sets them.

## Workflow settings

| Setting | Value |
|---------|-------|
| Default branch | `main` |
| Remote | `origin` (`git@github.com:appstead/jiraffe.git`) |
| Protected branches | `main` |
| Branch names | `feat/<short-name>`, `fix/<short-name>` |
| Commit format | Conventional Commits — `type: summary`; types `feat` `fix` `refactor` `perf` `test` `docs` `build` `ci` `chore` |
| AI attribution in commits and PRs | none |
| Issue tracker and key | GitHub `#123` |
| Testing policy | `with-change` — every behaviour change ships with tests |
| Test placement | mirrored `test/` tree (`test/<module>.test.ts`, page tests in `test/ui/`) |
| Coverage checker | none |
| Versioning | SemVer in `package.json`, bumped by hand |
| Reports and plans | `docs/audits/` · `docs/plans/` |
| Human language | English for code, comments, logs, commits, PRs and the page; plans in `docs/plans/` may be Ukrainian |

## Rules

`.claude/rules/*.md`. Claude Code loads each rule by itself; a rule with `paths:` frontmatter loads only
while matching files are in play. Other agents: read the matching rule files before starting a task.

| Rule | Loaded | Covers |
|------|--------|--------|
| `ai-rules.md` | always | Rule priority, Karpathy rules, facts over guesses, scope, safety, honest reporting, language, time, performance basics, testing policy |
| `principles.md` | always | SOLID, KISS, DRY, YAGNI, composition |
| `refactoring.md` | always | Never mix refactor and feature; what is not refactoring |
| `git.md` | always | Commits, branches, history safety, attribution, this repository's GitHub account |
| `comments.md` | source files | Why-only comments, length limit, what never to touch |
| `security.md` | source, env files | Trust boundaries, injection, secrets, least privilege |
| `errors.md` | source files | Never lose an error, context, expected vs unexpected, timeouts |
| `testing.md` | test files | Test quality bar, determinism, doubles, failing tests |
| `versioning.md` | version manifests | SemVer criteria |
| `typescript.md` | `*.ts`, `*.tsx` | Strict types, boundaries, the page and the server apart |
| `jira-ops.md` | `src/server/**` | How jiraffe calls Jira and agents: bounds, the token, confirmed writes, untrusted text |

Personal, machine-only preferences (gitignored, optional — priority 2 in `ai-rules.md`):
@AI_PERSONAL_RULES.local.md

## Skills and shorthands

`.claude/skills/<name>/SKILL.md`. A shorthand typed by the user runs its skill.

| Shorthand | Skill | Does |
|-----------|-------|------|
| `sbc` | `switch-branch-commit` | Move uncommitted work onto a new branch and commit it there; no push, no PR |
| `rmc` | `resolve-merge-conflicts` | Resolve merge / rebase / cherry-pick conflicts keeping both sides' intent, then run the gates |
| `dmmb` | `delete-merged-branches` | Find branches already in the default branch (incl. squash / rebase merges); delete after confirmation |
| `ca [path]` | `code-audit` | Read-only audit → tracker-ready cards in the reports directory |
| `wt` | `write-tests` | Write the tests the current branch is missing — plan first, then write and run |
| `kit` | `init-kit` | Fill this `CLAUDE.md` by scanning the repository; open questions listed with recommended answers |
| `tp <task>` · `tpmd <task>` | `task-plan` | Implementation plan for a ticket or description — in the chat, or written to the plans directory |
| `fix <bug>` | `bug-fix` | Reproduce → failing regression test → root cause → minimal fix → verify → report |
| — | `large-refactoring` | Plan and run a multi-step refactor (Strangler Fig, safety checklist) |
