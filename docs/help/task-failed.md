---
title: A task failed
group: Fix
order: 180
pages: board, fleet
---

When a task fails, its card stops in **Needs review** and says why. Most failures are fixed by sending the task back with a comment; the board writes one for you ([When a card needs you](needs-you.md)).

## What the failure means

| Failure | What happened | What to try |
| --- | --- | --- |
| `session_error` | The session could not start or ended badly. "Could not start the task" means setting up its copy of the repo failed, often installing dependencies (`npm ci`, `pnpm install`, `bun install` or `yarn install`). It can also be one of the project's services: it did not answer on its host and port, its client such as `mysql` is not installed, or the task's database could not be made | Read the message and the session's last turns. For a service: start it with `docker compose --env-file ~/.config/agent-board/env -f services/compose.yml up -d`, check `host` and `port` in its file, and check its admin login in the board's env file ([Projects](projects.md#services)) |
| `turn_limit` | It used all its turns | Split the goal into smaller cards, or raise the agent's turn limit on Settings |
| `time_limit` | It ran out of time. The clock starts when its session starts, after setup | Read its last turns: what was it doing? |
| `cost_limit` | The card's sessions cost more than its card budget | **Raise limit** on the card, or the default card budget on Settings |
| `task_cost_limit` | This run of the task cost more than its agent's task cost limit | Raise that limit if it is too low. A send-back starts a new run with the whole limit |
| `handoff_note_incomplete` | Its last message lacked one of Done, Found, Left or Risks | **Ask <agent> to fix it** |
| `no_report` | A no-repo card ended without a `REPORT.md`, or with an empty one | **Ask <agent> to fix it**; see [General work](general-work.md) |
| `plan_edit_invalid` | Its plan edits could not be read, or named a task that already started or an agent that does not exist | **Ask <agent> to fix it** |
| `questions_invalid` | Its questions could not be read, such as more than three at once | **Ask <agent> to fix it** |
| `cards_invalid` | The cards it proposed could not be read, such as a template that does not exist, or it proposed cards before the last task of the chain | **Ask <agent> to fix it** |
| `merge_unfinished` | A task resolving a pull request's conflicts ended without finishing the merge | **Ask <agent> to fix it** |
| `resume_failed` | It was interrupted twice by the board restarting | Send it back, or discard it |
| `stopped_by_user` | You killed it | Send it back, or discard it |

**Ask <agent> to fix it** sends the task back with a comment the board writes, saying what it left out. It, and any send-back of a failed task, goes on in the task's own session, since where it stopped is there and not in a handoff note. A long session costs more on each resume; if a failed task's session is already costly, a send-back such as "Keep going from where you stopped" may cost a lot.

## Discard a card you have given up on

**Discard**, next to the send-back choices on the Board and on the card's page, ends a card whose task failed, after one confirm. Nothing more runs: the failed task stays failed, and the tasks that had not started are cancelled. Nothing is pushed and no pull request is opened; the card's branches are kept, like any other card's. The card moves to Done, marked **Discarded**, where you can [archive or delete it](the-board.md) as usual.

A tool the sandbox refused shows as an error in the task's session, right after the tool use.

## Prevention cards

A task that failed on its turns or time, a crash, a restart or a missing handoff note also gets a **failure analysis**. In the background, a short session reads the failed session against the project's latest main and proposes up to 3 **prevention cards**, so the same failure does not happen again. They land in Backlog with the build chain, and wait there unless the project's Backlog setting ticks **Prevention cards** ([Projects](projects.md)); the failed card lists them, with any ideas it dropped and why.

Unless the project starts prevention cards at once, nothing starts by itself. Read each prevention card's goal and move the ones you want to Ready, or delete them.

An analysis that failed says why on the failed card. Nothing reruns it.
