<p align="center"><img src="docs/art/banner.png" alt="jiraffe: your Jira board with AI agents that fill in what cards lack" width="100%"></p>

# jiraffe

A Jira board with AI agents. It shows your board's columns and cards as Jira does, and marks on each card what it
lacks: description, acceptance criteria, estimate, components, assignee. Agents fill those in, answer a question
about a card, or split it into sub-tasks, and you review each proposal before it is written to Jira. It runs on its
own in the browser, and inside Claudestrator as a **Jira** app in its side rail.

## Run it

Needs Node.js 22+. Agents need Claude Code (`claude`) or Claudestrator.

```sh
npm ci
npm run dev                          # or: npm run dev -- --root ~/work  (the code a grounded agent may read)
```

It listens on 127.0.0.1 with a token of its own and opens its page, the token in the link's fragment. `--port <n>`
picks the port; `--no-open` prints the link instead of opening it.

## Connect

The page says what is left step by step: sign in, then pick a board. It asks for your site (`acme` or
`https://acme.atlassian.net`), your Atlassian email and an [API
token](https://id.atlassian.com/manage-profile/security/api-tokens). jiraffe checks them against Jira, then keeps them
in `~/.jiraffe/credentials.json`, which only you can read. The token never goes to the page, a log or an agent.
Jiraffe acts in Jira as that account, with exactly its permissions.

Or set `JIRAFFE_SITE`, `JIRAFFE_EMAIL` and `JIRAFFE_TOKEN`: they take precedence over the file, and the page then
cannot change them.

What you pick (the board, the agents' model and effort, the checks a card must pass, the starred scenario) is kept in
`~/.jiraffe/prefs.json`, so it is there at the next start, in the browser and inside Claudestrator alike.

## The board

- **Board**: pick any board you can see in the header, in its own columns. Scrum boards show the active sprint. Done
  issues not updated for two weeks are hidden (*Done more than two weeks ago too* shows them).
- **My work**: the issues assigned to you, in columns by status category, with the same rule for done ones.
- **Filters**: text (every word must be in the key, title, description or labels; `/` focuses it), assignee (you,
  unassigned, anyone on the board), type and *Only incomplete*. Under *More filters*: reporter, status, older done
  cards, and a JQL clause of your own.
- **What a card lacks**: dashed chips on the card. The ⋯ menu at the right says which fields a card must have. A card
  nobody began that has them all is marked *Ready to start*.
- **How far its task is**: with Claudestrator installed, a card shows the task of its issue: what waits for you, who is
  at work, its steps as a row of marks, and the pull requests it opened. In Claudestrator a click opens the task.
- **Drag a card** to another column to move it there (the transition Jira offers to one of its statuses).
- **Open a card**: everything of its issue. Description and acceptance criteria (edited as Markdown), sub-tasks,
  links, attachments, comments, history, status, assignee, priority, labels, components, estimate, versions, sprint,
  parent, due date and the issue's other fields. `r` refreshes, `Esc` closes.

## Agents

| Action | What it does |
|---|---|
| Fill empty fields | Writes what the card lacks: description, acceptance criteria, estimate, components, labels, priority. On one card, or on every incomplete card of a column or of the board |
| Ask the agent | Answers your question about the card, and proposes changes when the answer calls for them |
| Split into sub-tasks | Proposes sub-tasks with their summaries, descriptions and estimates |
| Claudestrator scenarios | Starts a Claudestrator task on the issue, for example *Ready to start?* or *Deliver* |

The next proposal waits in a bar under the board (*Look and apply*), with every run of the session behind it. A
proposal shows each field before and after. You can edit or untick any of them, then *Apply*. A text change is not
applied when someone changed the issue in Jira since the agent read it: you see the newer version first. An agent
gets the issue's text as data, has no tools (with *Read the code*, only reading the workspace), and no MCP servers or
settings of yours. Model and effort are in the agent dialog.

## In Claudestrator

jiraffe is a Claudestrator plugin and library too (`library.yaml`). Add this folder under Scenarios → Add library…,
and a **Jira** item appears in the dashboard's side rail with the pages *Board* and *My work*. They are the same page,
in the dashboard's theme, served by the same server as the plugin's backend (`jiraffe serve --embed`). Run
`npm ci && npm run build` first. The library also adds the agent `ticket-groomer` and the scenario
`jiraffe-groom` (*Ready to start?*). It checks an issue against a definition of ready and against the code it touches,
and reports gaps with the text to add to the issue. It changes nothing.

Claudestrator draws the header over the page (its pages, the board, refresh), shows the steps left to set up, and
asks jiraffe once a minute what it has for you: proposals to look at, then your cards that are ready to start. They
are in the side rail, on Home and on the phone.

There, each card has a ⋯ menu: *Start deliver* and *Start check readiness* start Claudestrator's *Deliver* and *Check
readiness* on the card's issue, once you confirm. The task appears in the dashboard's Tasks and in jiraffe's runs.

See `docs/plans/jiraffe-plan.md` for the design.
