---
paths:
  - "**/*.{ts,tsx}"
---

# TypeScript

## Safety

- Strict tsconfig: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. Never loosen them to pass.
- No `any`. Data from outside (Jira's JSON and ADF, `claude` stream-json, `claudestrator --json`, HTTP request
  bodies, the page's messages) is `unknown` or text and is parsed once, at the edge, into the types of
  `src/shared/api.ts` (`src/server/narrow.ts`, `jira.ts` → `parse*`, `api.ts` → param narrowing).
- One intended type per value; normalize at the boundary instead of passing `string | boolean` along.
- Discriminated unions with an exhaustive `switch` and a `never` default for API methods, run states, proposed
  changes and field edits.
- `interface` for object contracts, `type` for unions and function types. `Readonly` where practical.

## Server and page apart

- `src/server/` and `src/cli.ts` run in Node: `node:` imports, no DOM. `src/ui/` runs in the browser: DOM, Preact, no
  Node types. Both import only types and pure constants from `src/shared/`.
- The page calls the server only through `src/ui/api.ts`, typed by `src/shared/api.ts`: a method is added there first
  (contract first), then served in `src/server/api.ts` and called.
- Functions with 3+ inputs take an options object.

## Speed

- No `*Sync` I/O in the server after start-up.
- Calls to Jira go through `JiraHttp`, which bounds them (`limit`); several issues are read in one search, never one
  request per card.
- The page renders a board of a thousand cards without measurable lag: keyed cards, filtering done once per change of
  the filters or the data, not per card per keystroke.
