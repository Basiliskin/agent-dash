# Agent Board: North Star and Spec

2026-11-13 · v0.2, after the first grilling session. Terms follow [GLOSSARY.md](../GLOSSARY.md); lasting decisions live in [docs/adr](adr/).

## North star

A local, observable board where moving a card is the only command: agents chain work, reshape the plan when needed, and I can see everything they do and why.

**Success measure:** in the 2 weeks after milestone 4, at least 10 cards reach Done where my only touch is the final review, and every rejected or failed card can be explained from its trace in under 5 minutes.

**Principles**

- The board is the orchestrator. No hidden queue, no separate control plane.
- Observability is a feature, not a debug aid. If an agent did it, there is an event for it.
- Humans review, agents do. The default human action is approve, reject, or comment.
- Local first. External systems are adapters.
- Agents and skills are plain files, edited in a text editor and versioned in git.

Inspired by [Notion's task-board setup on Claude](https://claude.com/customers/notion-qa), where a card moved to "ready to start" launches a session and work is split across investigate, plan, build and review agents.

## Scope

v0 is for one person's daily use: a single-user board on this Mac that runs agents through the Claude Code already installed and signed in here. Docker arrives at milestone 3 or 4, not before.

**In v0**

- Agents defined as files: role, tools, skills, model, permission profile. The UI shows them but does not edit them.
- Cards of repo work. General work comes after chains work.
- Each card holds a chain of tasks; agents may edit their card's chain.
- Tasks run in parallel through headless Claude Code sessions.
- Full observability: live stream, chain trace, fleet view, stuck detection.
- Review with approve, reject, comment.

**Not in v0, but designed for**

- General work (files or a report instead of a diff).
- Jira, Linear or other tracker sync.
- Multi-user access and sharing.
- Schedule and webhook triggers.
- Swapping the runner to a hosted agent runtime.

## Core concepts

| Concept | What it is | Key fields |
| --- | --- | --- |
| Agent | A folder that defines one role | Role prompt, allowed tools, skills, model, permission profile, limits |
| Card | One piece of work I asked for; one item on the board | Goal, acceptance criteria, repo, column, chain, `external_ref` |
| Task | One agent's step inside a card | Agent, workspace, status, session ID, handoff note |
| Chain | The tasks inside one card and their dependencies | Tasks, edges |
| Workspace | Where a task runs | A git worktree on the task's branch (repo work); a folder (general work, later) |
| Event | One thing that happened | Card, task, agent, type, payload, timestamp, turns, cost estimate |

**Starter agents:** investigator, planner, builder, reviewer agent. A chain template gives a new card those four tasks.

**Board columns (per card):** Backlog, Ready, Running, Needs review, Done. Moving a card to Ready starts its chain.

## Architecture

```mermaid
flowchart LR
  UI[Next.js board<br/>UI only] -->|REST + SSE| API[NestJS server<br/>CQRS commands and queries]
  API --> RUN[Runner<br/>spawns claude -p per task]
  API <--> DB[(SQLite<br/>state tables + append-only event log)]
  RUN --> CC[Claude Code sessions<br/>stream-json, one worktree each]
  CC -->|events| RUN
```

- **Stack:** TypeScript throughout. NestJS server with CQRS, Next.js used only to draw the board, SQLite. See [ADR 0001](adr/0001-cqrs-with-state-tables-and-event-log.md) and [ADR 0002](adr/0002-rest-and-sse-not-graphql.md).
- **Runner:** spawns `claude -p --output-format stream-json --verbose --session-id <uuid>` per task and parses its output. No Agent SDK: its docs restrict claude.ai sign-in for third-party products.
- **Runner interface:** start, stream, pause, kill. Kept small so a hosted runtime can replace it.
- **Event source:** stream-json is primary. Hooks are added only where it lacks detail; OpenTelemetry is not used in v0.
- **Sign-in:** on the Mac, sessions use the normal sign-in. When Docker arrives, use `claude setup-token` and pass `CLAUDE_CODE_OAUTH_TOKEN` (the macOS sign-in lives in the Keychain and cannot be mounted).
- **Restarts:** a task interrupted by a server restart is resumed once with `--resume <session-id>` and a note to check where it left off. If that fails, the card goes to Needs review.

## Chains and plan edits

**Agent tools for the chain:** `add_task`, `split_task`, `reorder` and `cancel_task` (for tasks not yet started), `request_review`. Every plan edit is an event with a written reason.

**Review points:** tasks hand off without stopping. The card stops for my review when it finishes, and whenever an agent makes a plan edit. No other approval modes in v0.

**Handoff notes:** each task ends with a note in four parts: done, found, left, risks. The next task cannot start until the note has all four; a missing note is a visible failure. The full transcript stays available on demand.

## Observability

The append-only event log is the record of what happened; every view reads from it or from state written in the same transaction.

| Layer | Question it answers | Shows |
| --- | --- | --- |
| Live | What is this task doing right now? | Tool calls, files touched, messages, streaming per card |
| Trace | How did this card get here? | Timeline of tasks, handoffs, plan edits, retries, turns, time and cost estimate per task |
| Fleet | What needs me? | Running, stuck, waiting on review; cost per agent, success rate, approve/reject ratio |

**Alerts and controls**

- Stuck detection: no events for N minutes, or the same tool failing in a loop.
- Limits: a task stops at its turn or time limit. The dollar estimate is shown, never enforced. A usage-window alert is added once the spike has measured usage.
- Pause, resume and kill per task and per card.
- Replay: step through a finished run event by event.

## Guardrails

Sessions run on the Mac until Docker arrives, so Claude Code's built-in sandbox is on from day one, plus permission rules. The sandbox covers shell commands only; file tools are held in place by the worktree and permission rules.

| Action | Default |
| --- | --- |
| Read and write inside its own worktree | Allowed |
| Commit to the task branch | Allowed |
| Install packages | Allowed |
| `git push`, opening a pull request | Blocked for agents; the board does it when I approve |
| Package registries | Allowed |
| Web search and page reading | Only for agents whose profile allows it (by default investigator and planner) |
| Files outside the worktree | Blocked |
| Plan edits | Allowed, logged, stop the card for my review |

**Limits:** concurrency is set from what the spike measures (3 is the starting guess). Each task has a turn limit and a time limit. One worktree per task.

## Review and learning loop

A card in Needs review shows the result, the diff, the handoff notes and the trace on one screen.

- **Approve** on a GitHub repo pushes the branch and opens a draft pull request; on other repos it marks the card Done and leaves the branch for me to merge.
- **Reject** with a comment sends the card back to the last task's agent with the comment as input.
- A rejection comment can become a proposed diff to that agent's files. I accept or discard it; nothing changes an agent silently.
- The reviewer agent runs before I do, so obvious failures never reach my queue.

## How we build it

**Skills:** a short project `CLAUDE.md` and the `task-model` skill exist from the start. Every other skill (`runner`, `event-log`, `board-ui`, `trace-and-fleet`, `review-flow`, `docker-setup`, `agent-schema`) is written just before the milestone that needs it, from what was learned, not from guesses.

**Dogfooding:** the board works on this repo itself. The spike's sessions do real early tasks here, and from milestone 3 cards for this project go through the board.

### Milestones

0. **Groundwork.** git, this spec, glossary, ADRs, `CLAUDE.md`, `task-model` skill.
1. **Spike (at most 2 days, script thrown away).** It passes when one script can:
   1. run 3 headless sessions at once, each in its own worktree of this repo, on real small tasks (for example: empty NestJS app, empty Next.js app);
   2. save every event from each session to its own file as it happens;
   3. kill one session halfway and continue it with `--resume`;
   4. show the sandbox and permission rules blocking `git push`;
   5. report how much of the plan's usage 3 parallel sessions use in about 30 minutes.
   Any failed check changes this spec before building continues.
2. **M1, one card fully visible.** One agent, one card, a headless run, its live event stream on the card. On the Mac.
3. **M2, board and review.** All five columns, repo work, approve (draft pull request) and reject.
4. **M3, agents as files.** The four starter agents, permission profiles, parallel runs with the measured concurrency cap. Docker here or at M4. The board starts building itself.
5. **M4, chains.** Templates, handoff notes, plan edits with review, the chain trace.
6. **M5, fleet and alerts.** Fleet view, stuck detection, limits, pause and kill, replay.
7. **M6, learning loop.** Rejections become proposed diffs to agent files.
8. **General work.** Decide what "done" means without a diff.
9. **M7, adapters.** First tracker sync, schedule and webhook triggers.

## Still open

- [ ] Do parallel sessions share one usage allowance, and how fast do they use it? (Spike check 5.)
- [ ] For general work, what counts as done when there is no diff and no tests? (Before step 8.)
- [ ] Stuck-detection thresholds and default turn and time limits. (After M1, from real runs.)
