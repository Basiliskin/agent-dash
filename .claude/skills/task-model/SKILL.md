---
name: task-model
description: The rules for cards, tasks and chains in the Agent Board — board columns, task statuses, which transitions are allowed and who may trigger them. Use when writing or changing a command, an event type, a status, a column, or anything that moves a card or task.
---

# Task model

Terms are defined in `GLOSSARY.md`; this skill holds the rules between them. When code and this skill disagree, stop and ask the user which is right, then fix the other one.

## Shape

- A **card** belongs to one repo and holds one **chain**.
- A **chain** is the card's tasks plus their dependency edges. A new card gets the chain template: investigator → planner → builder → reviewer agent.
- A **task** runs one agent in its own worktree on its own branch, under one Claude Code session ID. It ends with a **handoff note** in four parts: done, found, left, risks.

## Card columns

The user creates a card in Backlog (`card.created`), with its chain already planned.

| From | To | Triggered by | When |
| --- | --- | --- | --- |
| Backlog | Ready | User | Any time |
| Ready | Running | Server | A slot is free and plan usage allows it; the chain's first task starts |
| Running | Needs review | Server | The last task finishes; a task fails; an agent makes a plan edit or calls `request_review` |
| Needs review | Done | User approves | The last task is `done`. A branch with no commits beyond the base is not published. Otherwise, on GitHub repos the server pushes the branch and opens a draft pull request against the default branch, then removes the worktree; the branch stays. It never merges: the user merges on GitHub. If the push fails, the card stays in Needs review |
| Needs review | Running | User approves a plan edit | The chain continues with the edit applied |
| Needs review | Running | User rejects | A comment is required. The last task goes back to `running` (`task.reopened`) and its own session continues with `--resume`, the comment as input |

The user moves cards only from Backlog to Ready; every other move comes from a review decision or from the server.

## Task statuses

`pending` → `running` → `done`, with `interrupted`, `failed` and `cancelled` beside them.

- A task starts only when every task it depends on is `done` with a complete handoff note, and a concurrency slot is free.
- `interrupted`: the server restarted mid-run. On shutdown the runner stops its sessions without reporting an exit, so at the next start every task still `running` becomes `interrupted` and is resumed once with `--resume <session-id>` (`task.resumed`). A second interruption makes it `failed` (`resume_failed`) and moves the card to Needs review.
- Ready is a queue. Cards start in the order they were moved there (`readyAt`) while fewer than the cap (default 3) are running and five-hour plan usage is below its hold (default 80%) or its window has reset. The scheduler fills free slots when a card is moved to Ready, when a task settles, at server start, and once a minute.
- Starting a card answers at once: the task is `running` with its planned worktree and branch, and the worktree is set up (including `npm ci` for Node repos) in the background. A setup failure fails the task (`session_error`).
- `cancelled` and reordering apply only to `pending` tasks.
- A task becomes `failed` when it hits its turn or time limit, its session ends with an error, or its handoff note is missing a part. A failed task sends the card to Needs review (reason `task_failed`).

## Plan edits

`add_task`, `split_task`, `reorder`, `cancel_task` each carry a written reason, are recorded as one event, and send the card to Needs review.

## Open, decide at M4 and record here

- Does a plan edit apply at once and get undone on reject, or wait as a proposal until approved?
- Does the task that made a plan edit keep running while the card waits for review?
