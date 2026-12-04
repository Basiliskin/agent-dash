---
name: task-model
description: The rules for cards, tasks and chains in the Agent Board — board columns, task statuses, which transitions are allowed and who may trigger them. Use when writing or changing a command, an event type, a status, a column, or anything that moves a card or task.
---

# Task model

Terms are defined in `GLOSSARY.md`; this skill holds the rules between them. When code and this skill disagree, stop and ask the user which is right, then fix the other one.

## Shape

- A **card** is repo work, on one repo, or general work, in a folder of its own, and holds one **chain**.
- A repo card belongs to a **project** and works in the project's folder as it was when the card was made. A general card may name a project; it still works only in its own folder. A card cannot be made in an archived project, and a card never changes project.
- A **chain** is the card's tasks in order; each runs after the one before it is `done`. A new card takes its chain from a **template** (a file under `templates/`) or is a single agent's task.
- Each task gets its own worktree and branch, branched from the branch of the last `done` task before it. The pull request comes from the last task's branch.
- General work has no worktrees or branches: every task works in the card's folder, on top of what earlier tasks left there. Its answer is the report, `REPORT.md` in that folder.
- A **task** runs one agent in its own worktree on its own branch, under one Claude Code session ID. It ends with a **handoff note** in four parts: done, found, left, risks.

## Card columns

The user creates a card in Backlog (`card.created`), with its chain already planned. A **schedule** creates its card as the server and moves it to Ready in the same save (`card.created` with `scheduledRun`, then `card.moved_to_ready`, both with the server as actor). While the schedule's newest card is not Done, a due run makes no card: the server records `card.schedule_skipped` on that open card. A run missed while the server was off happens once at the next start, only if it was due within the last 24 hours; a schedule with no card yet fires only for a time due within the last 2 minutes. A labelled GitHub **issue** creates its card in Backlog as the server (`card.created` with `issue`); while the card is in Backlog its title and goal follow the issue (`card.issue_changed`), a closed or unlabelled issue is recorded once (`card.issue_left`), and the card is never moved by the issue. After approve, the server comments on the issue once (`card.issue_commented`). A **webhook** call works like a schedule run: its card is created by the server with `webhookCall` and moved to Ready in the same save, and while the webhook's newest card is not Done a call makes no card and records `card.webhook_skipped` on the open one.

| From | To | Triggered by | When |
| --- | --- | --- | --- |
| Backlog | Ready | User | Any time |
| (new) | Ready | Server | A schedule is due, or a webhook is called, and its previous card is Done, or it has none; or approving a card makes a ticket card nothing blocks |
| Backlog | Ready | Server | A ticket card's last blocker clears (Done, and merged if it opened a pull request) |
| Ready | Running | Server | A slot is free and plan usage allows it; the chain's first task starts |
| Running | Running | Server | A task finishes and the next `pending` task starts (`task.started`) |
| Running | Needs review | Server | The last task finishes (`chain_finished`); a task fails (`task_failed`); a task proposes plan edits (`plan_edit`); a task finishes with blocking findings in its note, even with tasks left (`blocking_findings`); a checkpoint's task finishes with tasks left (`checkpoint`); a task asks the user questions (`questions`) |
| Running | Needs review | User kills | The running or paused task fails (`task.killed`, `stopped_by_user`), reason `task_failed` |
| Needs review | Running | User answers questions | One non-empty answer for each question of the `asking` task (`card.questions_answered`, then `task.resumed` from `asking`). Its own session continues at once with `--resume`, the answers as input, like a send-back. Nothing is requeued. A card over its cost limit is refused |
| Needs review | Done | User approves | The last task that ran is `done` and no `pending` task would run next. A proposal is applied first. A branch with no commits beyond the base, or one that no longer exists (its work already reached the base some other way), is not published; the card still moves to Done. Otherwise, on GitHub repos the server pushes the branch and opens a draft pull request against the default branch, then removes the worktree; the branch stays. Approving never merges. If the push fails, the card stays in Needs review. General work publishes nothing, and its folder stays |
| Done | Done | User merges the pull request | The card opened one and it is not merged yet. The server marks the draft ready and squash-merges it, deleting its branch (`gh pr merge --squash --delete-branch`), then records `card.pull_request_merged`. One merged already on GitHub counts as merged; any other refusal (checks, conflicts, reviews) records nothing and answers 409 with GitHub's reason. The user can still merge on GitHub instead. Merge is refused before anything changes on GitHub when the pull request conflicts with its base or was closed |
| Done | Done | User updates the pull request, cleanly | Its base (`gh pr view`'s `baseRefName`) is fetched and merged into the pull request's branch in a worktree of its own; a clean merge is pushed to the pull request's head and recorded as `card.branch_updated`. A branch that has the base already records nothing |
| Done | Running | User updates the pull request, with conflicts | Git's merge is abandoned and nothing is pushed. A new task joins the end of the chain (`card.reopened_for_conflicts`, then `task.started`) for the last agent that can change files, with `updatesFrom` set to the base: it branches from the pull request's branch, and the server starts the merge of `origin/<base>` in its worktree before the agent runs (the agent's sandbox cannot write some paths, such as `.claude/`), leaving the conflicts for the agent to resolve and commit. The task fails with `merge_unfinished` (fixable, so its agent is first asked once to finish) if it ends without the base merged into its committed branch. A card over its cost limit is refused. Approving the card again pushes that task's branch to the same pull request's head and opens none |
| Needs review | Running | User passes a checkpoint | A note is required. The checkpoint's branch is pushed as a record with no pull request (on GitHub repos), any proposal is applied, `card.checkpoint_passed`, and the next `pending` task starts |
| Needs review | Done | User stops at a checkpoint | A note is required. The branch is kept the same way, every `pending` task is cancelled (`task.cancelled` with `stopEventId`), `card.stopped_at_checkpoint` |
| Needs review | Running | User approves plan edits | The proposal is applied (`task.cancelled` for each cancelled or split task), `card.chain_continued`, and the first `pending` task starts |
| Needs review | Running | User approves past blocking findings | The card stopped on `blocking_findings` with a `pending` task left: `card.chain_continued` with no plan edits, and that task starts. With none left, approving publishes as usual |
| Needs review | Running | User rejects | A comment is required. Any proposal is dropped. The target task goes back to `running` (`task.reopened`) and its own session continues with `--resume`, the comment as input; every `done` or `failed` task after it goes back to `pending` (`task.requeued`) and runs again, from a fresh branch, once the target is done. The target is the task that proposed the edits, else a failed last task, else the last `done` task whose agent can change files (Edit, Write, MultiEdit or NotebookEdit; every agent can in general work), else the last task |

**Ticket cards**: when the chain's last task ends its message with a "Cards" section (only agents with `"makesCards": true` are told how), the card stops on `chain_finished` with the cards as its `cardsProposal` (`chain.cards_proposed`). Cards together with plan edits, or from a task that is not the last, fail the task with `cards_invalid`. Approving makes them in the same save as `card.approved` (`madeCards`): each in the card's project and kind of work, with the chain of the template the agent picked, `ticket` and `blockedBy` set, and the card's goal and handoff notes attached as `spec.md`. A template that can no longer be read refuses the approval before anything is pushed. A ticket card nothing blocks is moved to Ready in the same change. The others wait in Backlog; a blocker clears when it is Done and, if it opened a pull request, merged. After any save that approves, merges or stops a card at a checkpoint, the server moves each Backlog ticket card whose blockers are all cleared or deleted to Ready (`card.moved_to_ready` with `unblockedBy`). Send-back drops the proposal.

The user moves cards only from Backlog to Ready, and a schedule or webhook only puts its own new card there, and the server moves a ticket card there when it is made unblocked or its last blocker clears; every other move comes from a review decision or from the server.

## Task statuses

`pending` → `running` → `done`, with `paused`, `asking`, `interrupted`, `failed` and `cancelled` beside them.

- A task starts only when every task it depends on is `done` with a complete handoff note, and a concurrency slot is free.
- `interrupted`: the server restarted mid-run. On shutdown the runner stops its sessions without reporting an exit, so at the next start every task still `running` becomes `interrupted` and is resumed once with `--resume <session-id>` (`task.resumed`). A second interruption makes it `failed` (`resume_failed`) and moves the card to Needs review.
- Ready is a queue. Cards start in the order they were moved there (`readyAt`) while fewer than the cap (default 3) are running and five-hour plan usage is below its hold (default 80%) or its window has reset. The scheduler fills free slots when a card is moved to Ready, when a task settles, at server start, and once a minute.
- Starting a card answers at once: the task is `running` with its planned worktree and branch, and the worktree is set up (including `npm ci` for Node repos) in the background. A setup failure fails the task (`session_error`).
- `paused`: the user paused a `running` task (`task.paused`). Its session is stopped at once and it gives up its slot; the card stays in Running. Its `ranMs` keeps the time it ran, so the time limit counts only running time. Resume (`task.resume_requested`) queues it ahead of Ready cards, oldest request first; when a slot is free the server continues its own session with `--resume` (`task.resumed` from `paused`). A paused task survives restarts. Only one task per card is ever `running` or `paused`.
- Kill (`task.killed`) stops a `running` or `paused` task: it becomes `failed` (`stopped_by_user`) and the card goes to Needs review, where a reject restarts it.
- `cancelled` and reordering apply only to `pending` tasks.
- A task becomes `failed` when its session ends with the card over its cost limit (`cost_limit`; a reject or a fix request is then refused, since any rerun would fail too, until the user raises the card's own limit: `card.cost_limit_raised`, only upwards, any time before Done), when it hits its turn or time limit, its session ends with an error, its handoff note is missing a part, or its plan edits cannot be read or applied (`plan_edit_invalid`), or its questions cannot be read (`questions_invalid`), or its proposed cards cannot be read or are proposed where they are not allowed (`cards_invalid`). In general work, the last task also fails when the chain would end with `REPORT.md` missing or empty (`no_report`). A failed task sends the card to Needs review (reason `task_failed`), even with tasks left.
- A failure the agent can fix by itself (handoff note missing a part, `plan_edit_invalid`, `questions_invalid`, `cards_invalid`, `no_report`, `merge_unfinished`) first gets one automatic try per run: the task stays `running` (`task.fix_requested`) and its own session continues with `--resume`, told what to fix. A second such failure in the same run fails the task. A send-back starts a new run, with its own try.
- `asking`: any agent may end its final message with a "Questions" section instead of a handoff note: at most 3 numbered questions, each with a "Recommended:" answer; there is no tool to call. The section wins over a handoff note in the same message. The task becomes `asking` (`task.asked`, with its questions and the run's time added to `ranMs`) and the card goes to Needs review (reason `questions`). It holds no slot and no time limit runs; a restart leaves it as it is. While a task asks, approve, reject, a checkpoint decision and a fix request are refused. Kill fails it (`task.killed` from `asking`, `stopped_by_user`) and the card stays in Needs review, now on `task_failed`.
- Blocking findings: a task may end its handoff note with a "Blocking" section, a numbered list of problems with their proof (only the reviewer's role asks for it). The task is `done` with them in its note as `blocking`, and the card stops on `blocking_findings`, even with tasks left. Together with plan edits or cards they fail the task (`plan_edit_invalid` or `cards_invalid`). Auto answers with a send-back carrying the findings, twice at most per task.
- When a card waits in Needs review on such a failure, the user can ask the failed task's agent to fix it without writing a comment: a send-back to that task whose comment the server writes.

## Plan edits

`add_task`, `split_task`, `reorder`, `cancel_task` each carry a written reason and are recorded as one `chain.plan_edit_proposed` event.

- An agent proposes them in a "Plan edits" section of its final message, beside its handoff note, naming tasks by their 1-based position in the chain as it was before any of the edits, so an edit never names a task another edit adds. Several tasks added after the same one keep the order they were written in. The server reads them when the task ends; there is no tool to call.
- They only touch `pending` tasks. A new task goes at the end, or right after the proposing task or a `pending` one.
- The proposing task is `done` when the card stops; the edits wait as the card's **proposal** until the user decides. Approving applies them; rejecting drops them.
- Approving edits that leave no `pending` task applies them and publishes, like any approve.
- Checks again: when the edits put new work (a task whose agent changes files) last in the chain, behind the checks that followed the chain's last work (the tasks after it whose agents change no files, such as reviewer and checker), the server adds each of those checks again at the end, in order, as `add_task` edits in the same proposal, each its own `chain.plan_edit_proposed` with `byBoard: true`. None in general work, when the checks still follow the new work, or when the chain had no checks after its work. They apply or drop with the agent's edits.

## Checkpoints

A template step with `"checkpoint": true` stops the card for review after its task, while tasks remain.

- `then` is `fresh` (the default) or `continue`. After a fresh checkpoint the next task branches from the default branch, and its prompt carries the user's note, the checkpoint's handoff note and the record branch to read. General work always continues.
- At a checkpoint a rejection goes to the checkpoint's task. Once passed, a checkpoint is a wall: rejections, reruns and plan edits touch only the tasks after it.
- A plain approve is refused at a checkpoint; it is passed or stopped at, each with a note.
