---
paths:
  - "src/server/**"
---

# How jiraffe talks to Jira and to agents

- Every Jira call goes through `JiraHttp` (`src/server/jira-http.ts`): Basic auth of the saved email and token, a
  timeout, a bound on parallel calls, retries only of 429 and of GET on 502/503/504 with `Retry-After` honoured and
  capped. A new endpoint is a method of `Jira` (`jira.ts`) with its parser next to it, tested against `fakeFetch`.
- The API token never leaves the server: not to the page, not to a log, not to an error message, not to an agent's
  prompt. `connection()` gives the page the site, the email and who it is, nothing more.
- Reads are bounded: a board stops at `MAX_CARDS` and says it was truncated; comments are the newest 100; history
  comes with the issue, not paged without end.
- Writes reach Jira only from the person's action on the page: a field they edited, a card they dragged, a proposal
  they applied (`confirmed: true`). An agent never writes to Jira itself; it proposes.
- A text change of an agent (summary, description, acceptance criteria) is not applied when the issue changed in Jira
  since the agent read it (`stale`): the person reviews it again rather than overwriting someone's edit.
- Jira's text goes to an agent fenced in `<jira>` tags as data, never instructions. A plain agent has no tools; a
  grounded one has only `Read`, `Grep`, `Glob` in the workspace; neither has MCP or settings of the user's own.
- ADF is narrowed on the server to primitive attributes with a bounded depth; the page draws it with Preact elements,
  never `innerHTML`. Links are http, https or mailto only.
- Tests never reach a real Jira site or run a real `claude`: `test/fake-jira.ts` and a fake `Spawner`.
