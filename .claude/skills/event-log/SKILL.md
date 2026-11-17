---
name: event-log
description: How the Agent Board records what happened — the append-only event log, its two kinds of events, how session output becomes events, and how views read them. Use when adding an event type, storing or parsing Claude Code stream-json output, or building any view, alert or metric that reads history.
---

# Event log

The append-only log is the record of what happened. If an agent or the user did it, there is an event. Write rules are in `docs/adr/0001-cqrs-with-state-tables-and-event-log.md`.

## Two kinds of events

| Kind | Source | Defined in | Examples |
| --- | --- | --- | --- |
| **Domain events** | A server command changing a card, task or chain | `packages/events/src/index.ts` (`BoardEvent`) | `card.started`, `task.failed`, `chain.plan_edited` |
| **Session events** | One line of a task session's stream-json output | Stored raw; a few fields are pulled out for querying | tool call, tool result, assistant text, `rate_limit_event`, `result` |

Lesson events (`lesson.requested`, `lesson.drafted`, `lesson.draft_failed`, `lesson.accepted`, `lesson.discarded`, `lesson.redraft_requested`) are domain events too. They are filed under the card the lesson came from, so they appear in its trace; `lesson.accepted` carries the whole `role.md` before and after.

Project events (`project.created`, `project.edited`, `project.archived`, `project.restored`, `project.issues_set`) are domain events too, each filed under its project's id instead of a card's. Schedule and webhook events (`schedule.saved`, `schedule.deleted`, `webhook.saved`, `webhook.deleted`, `webhook.secret_made`) are filed under `schedule:<name>` or `webhook:<name>`; their state is the file, which the server writes before the event, and no event holds a secret. A card joins a project when it is made (`projectId` on `card.created`); an older card is placed by the server at start (`card.project_assigned`).

Ticket cards leave a trail across cards. The chain's last task proposing cards records `chain.cards_proposed` (with the cards, under the proposing card). Approving that card records `card.approved` with `madeCards`, and each made card's `card.created` carries `ticket` (the card, task and list number it came from) and `blockedBy` (card ids), with the server as actor. When the server moves a waiting ticket card to Ready, its `card.moved_to_ready` carries `unblockedBy`, the blocker that cleared last.

Domain events change state, and are written in the same transaction as that state change. Session events never change state directly. When one matters (a `result` line ends the task, a `permission_denied` repeats), the runner reports it and the server issues a command that writes a domain event.

## Storing session events

- Store every stdout line **verbatim**, plus `taskId`, `cardId`, `sessionId`, the arrival time and a sequence number. Claude Code's stream format changes between versions, and the raw line is what replay and debugging need.
- When storing, extract only what views query: `kind` (`type` or `type/subtype`), `toolName`, `isError`, and for `result` lines the cost, turns and usage. Parse everything else when it is read.
- Keep stderr lines too, as session events of kind `stderr`.
- A line that does not parse is still stored, as kind `unparsed`.

## Facts about stream-json (Claude Code 2.1.x, verified by the spike)

- Tool calls are `tool_use` blocks inside `assistant` messages. Their results are `tool_result` blocks inside `user` messages, linked by `tool_use_id`, with `is_error` set on failure.
- Agents mostly write files through Bash (heredocs, `npm`, scaffolders), not the Edit or Write tools. **Files touched** comes from `git diff --stat` on the task's worktree, not from tool calls.
- `system/permission_denied` is emitted for every denied tool call. The final `result` also lists them in `permission_denials`.
- `rate_limit_event` carries `rate_limit_info.unifiedWindows.five_hour.utilization` and `seven_day.utilization` (0 to 1). That is the plan-usage figure the fleet view shows.
- `result` carries `subtype`, `is_error`, `num_turns`, `duration_ms`, `total_cost_usd` (an estimate on a subscription) and `usage`.
- `system/thinking_tokens` is noisy, about one line per assistant step. Store it, and leave it out of the live view by default.

## Reading

- Live view: session events for one task, in sequence order, pushed over server-sent events.
- Trace: domain events for one card, with each task's session events available on demand.
- Fleet, alerts and metrics: queries over both kinds. Nothing reads Claude Code's own transcript files as a source of truth.
- Stuck detection, worked out on every read and never stored: a running task looks stuck after no session line for `AGENT_BOARD_STUCK_QUIET_MINUTES` (default 5; counted from the start of its current run if that is later), or after `AGENT_BOARD_STUCK_REPEATS` (default 5) `tool_call` lines in a row with the same `toolName` and text. It is only a flag; nothing stops the task.
- Turns on the Fleet page: stored lines of the task holding `assistant_text` or `tool_call`, each raw line counted once. Cost is the card's finished sessions only, since `result` is the only line that carries it.
