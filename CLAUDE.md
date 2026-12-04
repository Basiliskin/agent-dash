# Agent Board

A personal, local board where moving a card to Ready starts Claude Code agents on it, and every step they take is recorded as an event.

- **Spec and milestones:** `docs/agents-board-spec.md`. Check which milestone is current before building; build only what that milestone needs.
- **Words:** `GLOSSARY.md` is the vocabulary. Use its terms in code, events and UI text (Card, Task, Chain, Plan edit, Review, Reviewer agent), and add a term there when a new one is settled.
- **Develop, test, debug:** `docs/playbook.md`. Read it before running a trial with real `claude` or chasing a failed task.
- **Using the board:** `docs/help/`, the help articles the board shows. Change an article in the same pull request as a change to what it describes; its format is in `docs/help/README.md`.
- **Decisions:** `docs/adr/`. Read them before changing the server's write path or the UI-to-server protocol.
- **Cards, tasks, columns and statuses:** use the `task-model` skill.
- **Spawning Claude Code sessions, worktrees, kill and resume:** use the `runner` skill.
- **Events, session output, and views over history:** use the `event-log` skill.

## Stack

TypeScript throughout. NestJS server with `@nestjs/cqrs`, Next.js for the UI only (every rule lives in NestJS), SQLite, REST plus server-sent events. The runner spawns the `claude` CLI with `--output-format stream-json`, not the Agent SDK.

## Layers and tests

Server code lives in `apps/server/src/{domain,application,infrastructure,interface}`; `main.ts` and `*.module.ts` only wire things together. Board display logic lives in `apps/board/lib` as plain functions; components in `apps/board/app` stay thin. The Board MCP's tools live in `apps/mcp/lib` the same way, and `apps/mcp/src/main.ts` only wires them to the MCP protocol. Why: `docs/adr/0003-pure-core-and-layer-rules.md`.

| Code in | Test with | Coverage |
| --- | --- | --- |
| `domain/`, `application/`, `apps/board/lib/`, `apps/mcp/lib/` | `*.unit.test.ts` next to the file, in-memory fakes for ports | 100% |
| `infrastructure/` | `*.int.test.ts` against real SQLite and the fake `claude` | 90% |
| `interface/` | `*.e2e.test.ts` booting the app | 90% |

`npm run check` is the fast gate (types, lint, import rules, unit tests with coverage, a test for every changed file). The Stop hook runs it and will not let a session finish while it is red. `npm run check:full` adds format, integration and e2e tests, duplication and dead-code checks; it runs before every push. When a check fails, fix the code. Changing a rule, threshold or exclusion list is the user's decision.

TypeScript is pinned to 6.0 because typescript-eslint does not support 7 yet.

## Rules that hold everywhere

- Every state change is a command that writes the new state and appends its event in one SQLite transaction. A change without an event is a bug.
- Tasks work only inside their own git worktree, on their own branch. Agents never push; the server pushes when the user approves a card.
- Agents are folders of files under `agents/`. The UI never writes them. The server writes an agent's `role.md` only when the user accepts a lesson, and makes a new agent folder only when the user creates one from a skill on the Agents page; it never changes or deletes an existing agent otherwise.
