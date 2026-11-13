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
| Ready | Running | Server | The chain's first task starts |
| Running | Needs review | Server | The last task finishes; a task fails; an agent makes a plan edit or calls `request_review` |
| Needs review | Done | User approves | The card's work is finished (on GitHub repos the server pushes the branch and opens a draft pull request) |
| Needs review | Running | User approves a plan edit | The chain continues with the edit applied |
| Needs review | Running | User rejects | The comment goes to the last task's agent as input |

The user moves cards only from Backlog to Ready; every other move comes from a review decision or from the server.

## Task statuses

`pending` → `running` → `done`, with `interrupted`, `failed` and `cancelled` beside them.

- A task starts only when every task it depends on is `done` with a complete handoff note, and a concurrency slot is free.
- `interrupted`: the server restarted mid-run. It is resumed once with `--resume <session-id>`; a second failure makes it `failed` and moves the card to Needs review.
- `cancelled` and reordering apply only to `pending` tasks.
- A task becomes `failed` when it hits its turn or time limit, its session ends with an error, or its handoff note is missing a part. A failed task sends the card to Needs review (reason `task_failed`).

## Plan edits

`add_task`, `split_task`, `reorder`, `cancel_task` each carry a written reason, are recorded as one event, and send the card to Needs review.

## Open, decide at M4 and record here

- Does a plan edit apply at once and get undone on reject, or wait as a proposal until approved?
- Does the task that made a plan edit keep running while the card waits for review?
