# Agent Board

A personal, local board where moving a card to Ready starts Claude Code agents on it, and every step they take is recorded as an event.

- **Spec and milestones:** `docs/agents-board-spec.md`. Check which milestone is current before building; build only what that milestone needs.
- **Words:** `GLOSSARY.md` is the vocabulary. Use its terms in code, events and UI text (Card, Task, Chain, Plan edit, Review, Reviewer agent), and add a term there when a new one is settled.
- **Decisions:** `docs/adr/`. Read them before changing the server's write path or the UI-to-server protocol.
- **Cards, tasks, columns and statuses:** use the `task-model` skill.
- **Spawning Claude Code sessions, worktrees, kill and resume:** use the `runner` skill.
- **Events, session output, and views over history:** use the `event-log` skill.

## Stack

TypeScript throughout. NestJS server with `@nestjs/cqrs`, Next.js for the UI only (every rule lives in NestJS), SQLite, REST plus server-sent events. The runner spawns the `claude` CLI with `--output-format stream-json`, not the Agent SDK.

## Rules that hold everywhere

- Every state change is a command that writes the new state and appends its event in one SQLite transaction. A change without an event is a bug.
- Tasks work only inside their own git worktree, on their own branch. Agents never push; the server pushes when the user approves a card.
- Agents are folders of files under `agents/`. The UI reads them and never writes them.
