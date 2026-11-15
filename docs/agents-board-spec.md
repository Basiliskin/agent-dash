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
- **Runner:** spawns `claude -p --output-format stream-json --verbose --session-id <uuid> --permission-mode dontAsk` plus the isolation flags listed under "Spike results", once per task, and parses its output. No Agent SDK: its docs restrict claude.ai sign-in for third-party products.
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
- Limits: a task stops at its turn or time limit. The dollar estimate is shown, never enforced. Plan utilisation from `rate_limit_event` is shown, and new tasks are held above a threshold.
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
- **Merge PR** on a Done card lands that pull request when I click it: the server marks the draft ready and squash-merges it, deleting its branch. If GitHub refuses (failing checks, conflicts, required reviews), the board shows why and records nothing. I can still merge on GitHub instead.
- A Done card with an open pull request shows whether GitHub can merge it. When it conflicts with its base, Merge PR is off and **Update from main** (the pull request's base) brings it up to date: a clean merge is pushed straight to the pull request; conflicts send the card back to Running with one more task, for the builder, that merges the base in and resolves them. I review and approve it again, which pushes to the same pull request.
- **Reject** with a comment sends the card back to the last task's agent with the comment as input.
- A rejection comment can become a proposed diff to that agent's files. I accept or discard it; nothing changes an agent silently.
- The reviewer agent runs before I do, so obvious failures never reach my queue.

## How we build it

**Skills:** a short project `CLAUDE.md` and the `task-model` skill exist from the start. Every other skill (`runner`, `event-log`, `board-ui`, `trace-and-fleet`, `review-flow`, `docker-setup`, `agent-schema`) is written just before the milestone that needs it, from what was learned, not from guesses.

**Dogfooding:** the board works on this repo itself. The spike's sessions do real early tasks here, and from milestone 3 cards for this project go through the board.

### Milestones

0. **Groundwork.** git, this spec, glossary, ADRs, `CLAUDE.md`, `task-model` skill.
0.5. **Quality gates.** Workspace, layer and purity rules, coverage thresholds, duplication and dead-code checks, git hooks and Claude Code hooks, each proven to fail on a planted violation.
1. **Spike (at most 2 days, script thrown away).** It passes when one script can:
   1. run 3 headless sessions at once, each in its own worktree of this repo, on real small tasks (for example: empty NestJS app, empty Next.js app);
   2. save every event from each session to its own file as it happens;
   3. kill one session halfway and continue it with `--resume`;
   4. show the sandbox and permission rules blocking `git push`;
   5. report how much of the plan's usage 3 parallel sessions use in about 30 minutes.
   Any failed check changes this spec before building continues.
2. **M1, one card fully visible.** One agent, one card, a headless run, its live event stream on the card. On the Mac.
3. **M2, board and review.** All five columns, repo work, approve (draft pull request) and reject.
   Decided while building: a reject continues the same session with the comment; approve pushes and opens a draft pull request with no extra confirmation and never merges; a restart resumes running tasks once; worktree setup runs `npm ci` and happens after Move to Ready has answered.
4. **M3, agents as files.** The four starter agents, permission profiles, parallel runs with the measured concurrency cap. Docker here or at M4. The board starts building itself.
   Decided while building: each card gets one agent, picked when it is created (chains wait for M4); Docker waits for M4; at most 3 cards run at once and the rest wait in Ready, first moved first started; new starts wait while five-hour plan usage is at or above 80% until its window resets; both limits are server config. Each agent's `agent.json` sets its tools, turn limit, time limit and optional model. Investigator, planner and reviewer change no files, so approving their cards publishes nothing; a branch with no commits never gets a pull request. After a reject, the new handoff note covers the whole task, not only the change.
5. **M4, chains.** Templates, handoff notes, plan edits with review, the chain trace.
   Decided while building: chains are linear. Templates are files under `templates/` (`full`: investigator → planner → builder → reviewer; `build`: builder → reviewer), and a new card takes a template or a single agent. Each task gets its own worktree, branched from the branch of the last done task before it; the pull request comes from the last task's branch. Each prompt lists the chain and carries the earlier handoff notes. An agent proposes plan edits in a "Plan edits" section of its final message; the card stops in Needs review with the proposal, approving applies it and the chain goes on, and an edit the server cannot read or apply fails the task (`plan_edit_invalid`). A rejection goes to the task that proposed edits, else to the last task that can change files; the tasks after it run again (`task.requeued`) before the card comes back. The trace is the card's events with each session's turns, time and cost.
6. **M5, fleet and alerts.** Fleet view, stuck detection, limits, pause and kill, replay.
   Decided while building: pause stops the session at once and frees its slot; the card stays in Running, resume continues the same session ahead of Ready cards, the time limit counts only running time, and a paused task survives restarts. Kill stops a running or paused task, fails it (`stopped_by_user`) and sends the card to Needs review, where a reject restarts it. A card may spend $5 across all its sessions, reruns included; past that its task fails ("card cost limit"). A task looks stuck after 5 minutes without events or 5 identical tool calls in a row; it is only flagged, never stopped, and the flag is worked out from stored events. The Fleet page lists running and paused tasks with run time, turns, cost, time since the last event, the stuck flag and Pause, Resume and Kill, with plan usage on top; board tiles show "Looks stuck" or "Paused". The open board tab sends browser notifications, which can be switched off, when a task looks stuck, hits the cost limit or fails, and when a card waits for review. Replay plays a finished session back on the card page. All limits are server config. Docker leaves M5 and comes back for untrusted repos.
7. **M6, learning loop.** Rejections become proposed diffs to agent files.
   Decided before building: a rejection asks for a lesson only when its "Also suggest a change to <agent>'s instructions" box is ticked. A one-turn Haiku session with no tools drafts it from the comment, the card's goal, the task's handoff note and the current `role.md`: a new `role.md` with one line on why, or "no change suggested" with a reason. It makes the smallest edit, merging or rewording lines rather than adding, runs at once outside the slots, and its cost is shown on the lesson, outside the card's limit. Only `role.md` changes; a limit or tool problem goes in a note. Lessons wait on the Agents page with the diff, line counts, the comment, the card and Accept or Discard (Dismiss for "no change"); the top bar counts them and a notification fires when one is ready. Accepting writes `role.md` and records the diff; the user commits it. Accept refuses when `role.md` changed since the draft, and offers Draft again. Running tasks keep their old instructions. A lesson's events are filed under the card it came from.
   Decided while building: a failed draft can be drafted again or dismissed; a refused Accept turns into Draft again, which drafts against the current `role.md`. Accepted and set-aside lessons leave the Agents page; their events stay in the card's trace. A lesson still drafting when the server stops is drafted again at the next start.
8. **General work.** Decide what "done" means without a diff.
   Decided before building: the new-card form chooses "This repo" or "No repo: files and a report"; any agent or template can do either. A general-work card gets its own folder under the data folder when it is created, shown on the card, so input files can be dropped in while it waits in Backlog. Every task of the chain works in that one folder, with no git; a rerun works on top of what is there. Agents keep their instructions; the server adds a prompt section saying there is no repo and the answer goes in `REPORT.md`, and lets every task write inside the folder. Web access is unchanged. When the chain ends, a missing or empty `REPORT.md` fails the last task ("no report"). The card page shows `REPORT.md` formatted, the other files with sizes and their text on click, and the folder path. A rejection goes to the last task. Approve moves the card to Done and nothing else; the board never deletes the folder.
   Decided while building: the folder is `<dataDir>/work/<cardId>`. A task there may read and write only inside it (plus the npm cache), and always gets Write and Edit. A trial with real `claude` found that the Write tool, which the sandbox does not cover, could write anywhere, in repo work too; every task's file tools are now allowed only under its own worktree or folder, and its read tools only where its Bash may read. In the trial the agent used no git and worked fine in a folder without it. The report check runs when the chain would end, so a rejection that fixes it finishes the card. The card page lists files below the folder, follows no links out of it, and does not show files over 1 MB or with NUL bytes; the report is formatted with react-markdown and remark-gfm, without raw HTML.
9. **M7, adapters.** First tracker sync, schedule and webhook triggers.
   Decided before building: built in this order. (1) Schedule triggers, fully local. (2) GitHub Issues on the board's repo, through `gh`, pulled every few minutes: an issue with the `agent-board` label becomes a Backlog card, and approving that card posts one comment on the issue with the pull request link; the board never closes or edits issues. (3) Webhook triggers last, for local callers only. A schedule is a file under `schedules/` with a five-field cron time and what a new card takes (title, goal, template or agent, repo or general work); the board lists schedules with their next run and never writes them. A run missed while the board was off happens once at the next start if it was due within the last 24 hours, never more than once. A scheduled card goes straight to Ready and waits for a slot like any other; while the schedule's previous card is not Done, the run is skipped and the skip is recorded.
   Decided while building: cron times are read in the server's local time, with standard day-of-month or day-of-week matching. Schedules are read at start and once a minute; a schedule with no card yet fires only for a time due within the last 2 minutes, so a newly added file does not make a card for a time earlier in the day. A schedule file that cannot be read, a bad cron time or an unknown agent or template shows on the Schedules page and makes no card. A scheduled card says which schedule made it, and the skip is recorded on the open card.
   Decided before building GitHub Issues: an issue card takes the `build` template on the repo unless a second label picks otherwise: `agent-board:<template or agent>` picks the chain, `agent-board:general` makes it general work. While the card is in Backlog, its title and goal follow the issue; when the issue is closed or loses the label, the card's trace says so once, and the card is never moved or deleted. Only issues whose `agent-board` label was added by an account with write access to the repo become cards, so a stranger's text never becomes an agent's goal (issue templates can add labels for anyone). The comment with the pull request link is posted within a minute of approve and retried until it is posted; a card approved without a pull request gets no comment. Each issue makes at most one card.
   Decided while building: the issue's text becomes the goal, followed by the issue's link; an issue with no text uses its title. When a label names both a template and an agent, the template wins. The sync reads up to 200 open labelled issues; a card whose issue is missing from that list is checked one by one, so only a closed or unlabelled issue is recorded. Who added the label is asked once per issue, and only an account with admin, maintain or write permission counts. Comments are posted by the once-a-minute tick, not by approve, so a slow or failing GitHub never holds up approving. The sync's state (repo, last read, issues it skipped and why) is kept in memory and shown on the Schedules page.
   Decided before building webhooks: a webhook is a file under `webhooks/` (not `hooks/`, which Claude Code uses) shaped like a schedule file: it fixes the card's title, goal and chain, and names the environment variable holding its secret. A caller sends `POST /webhooks/<name>` with the secret in a header and, optionally, text that is added to the goal. Only calls from the board's own machine with the right secret are accepted, so a web page open in the browser cannot make cards. The card goes straight to Ready; while the webhook's previous card is not Done, the call is skipped and the skip is recorded.
   Decided while building webhooks: the secret goes in the `x-agent-board-secret` header and the text in a JSON body `{ "text": ... }`, up to 20,000 characters, added to the goal after "The caller sent:". Webhook files are read on every call. Calls are taken one at a time, so two at once make one card and one skip. A call from another machine is refused before its secret is looked at; a webhook whose file has a problem, or whose secret variable is unset, answers 422 without the reason, which shows on the Schedules page. The server listens only on 127.0.0.1, so no route is reachable from the network; the webhook check stays as a second guard.

10. **Board redesign.** The board page was hard to scan: what waits on the user did not stand out, tiles said little, and most actions needed the card page.
   Decided after a prototype of four layouts (kept on the `prototype/board-ui` branch): the board is one list of cards grouped by column, Needs review first, then Running, Ready, Backlog and Done, with the selected card in a panel beside it. Filters across the top (Needs you, Running, Queued, Done, All) show counts; the page opens on Needs you when anything needs the user, else on All, and a title search narrows the list. ↑ and ↓ move the selection. Each tile shows why the card waits for review (finished, failed, plan change proposed) with a one-line reason, Looks stuck or Paused, its place in the Ready queue, where it came from (schedule, issue, webhook), No repo and its pull request; then the task's last tool call while it runs, the chain as dots per task, run time, cost and how long since it last changed; and one quick action: Move to Ready, Approve, Approve plan or Kill. Sending back needs a comment, so it lives in the panel, which also shows the goal, each task's first handoff line, Pause, Resume and Kill, and a link to the full card page. The new-card form opens from "+ New card". The page follows the system's light or dark setting.
11. **Card page redesign.** The card page was one long scroll: what mattered was hard to find, the session log mixed the agent's words with every tool call and housekeeping line, and the actions sat at the bottom.
   Decided after a prototype of three layouts (kept on the `prototype/card-ui` branch): the header holds the title, the column and why the card waits, where it came from and what it cost, and every action the card allows now: Approve (or Approve plan edits), Send back… (a box with the comment it needs and the lesson box), and Pause, Resume and Kill while it runs. A rail lists the Overview and then each task with its status, run time and cost; the page opens on the running or paused task, else on the failed task the card waits on, else on the Overview. The Overview shows why the card waits, any proposed plan edits, the goal, the repo or folder, the pull request, a general-work card's files, and the trace. A task has tabs: Handoff (its note, or why it failed), Session, Replay once it has ended, and Details (branch, turns, run time, cost). The session opens on the agent's messages; chips switch to its tools, its errors or every line, each with a count, and a search narrows the lines. It stays live. The card page shares the Board's colours and follows the light or dark setting.
12. **Agents page redesign.** The Agents page listed each agent's name, limits and tools with its open lessons below, each showing the whole of role.md as a diff: waiting lessons got lost, a proposed change was hard to judge, and the page said nothing about how an agent's work went.
   Decided after a prototype of three layouts (kept on the `prototype/agents-ui` branch): a header says how many agents there are and how many lessons wait for you. A rail lists Lessons first, with that count, then each agent with a bar of its tasks (done, failed, still open), its record in one line (tasks, share done, failed, times sent back, cost, over every card), and its own waiting count. The page opens on Lessons when one waits, else on the first agent. Lessons shows every lesson that waits for you, then those still being drafted. A lesson shows the comment that sent the card back, its card, what the drafting session said and what it cost, and the change to role.md as only the changed lines with two lines around each and the rest folded, with the lines added and removed and a switch to the whole file; Accept, Discard, Dismiss and Draft again work as before. An agent opens on its Lessons when one waits, else on its Runs, with tabs: Lessons (open ones, then decided ones, newest first), Role (the whole role.md), Runs (its ten latest tasks: card, task, status, times sent back, turns, cost, when), and Settings (limits, tools, and the files to edit to change it).
13. **Fleet page redesign.** The Fleet page was a table: it did not say what a task was doing, a stuck task or one near a limit looked like the others, and capacity was one line of text.
   Decided after a prototype of three layouts (kept on the `prototype/fleet-ui` branch): the header shows plan usage as a bar with a mark where new starts wait, red while it holds them, and when it resets. On the left, lanes: Running, with a free slot shown for each one unused; Paused, including tasks that resume when a slot frees; and Up next, the Ready cards in the order they start, each with its first agent, how long it has waited, and whether it waits for a slot or for plan usage. Each task shows its card, agent, run time and latest tool call, and its trouble: stuck (the same tool call again and again, or quiet), or at 80% of its time, turn or card cost limit. Tasks in trouble come first, then running ones, then paused ones, and the page opens on the first. The picked task shows its card, task, step in the chain and status, Pause, Resume and Kill, its trouble, meters for time, turns and card cost against their limits, and its session, live, opening on every line.
14. **Schedules page redesign.** The Schedules page was plain tables and lists: cron times had to be worked out, a broken schedule, a webhook without its secret or a failing issue sync was a small red line, and it linked only to each one's newest card.
   Decided after a prototype of four layouts (kept on the `prototype/schedules-ui` branch): every schedule on one timeline across the top, from two days before today to a week after, with the cards it made as dots coloured by how they went (waiting, running, needs review, failed, done), its runs to come as rings, and a line at now; a click on a row picks it. Below, the schedules, webhooks and the GitHub Issues sync are listed with those that have a problem first, each saying when it makes a card in words ("Weekdays every 4 hours, 08:00–20:00"; the cron itself when it has no simple wording) and its next run. The picked one shows its problems, what its cards get, a webhook's call, its own timeline, its next runs, and every card it made with how it went. The header counts those that need a look.

15. **Projects.** The board worked on one repo, set at start by `AGENT_BOARD_REPO`, with no way to point a card at another.
   Decided before building: a project is made on the board's Projects page with a name, a description and a folder, kept in the database, and every change is an event. The folder must be the top of an existing git repo with at least one commit; anything else is refused with the reason. Names are unique, ignoring case. A project can be edited, archived and restored, never deleted; a new folder applies to new cards only, and an archived project takes no new card. A repo card belongs to one project and works in its folder; a general card may name a project and still works only in its own folder. The description is shown on the Projects page and given to every task's agent at the top of its prompt. The board can show one project, and each tile names its project. At start, `AGENT_BOARD_REPO` becomes the first project, named after its folder; older repo cards join the project with their folder, one being made when none matches, and older general cards have no project. The new-card form starts on the project the board shows, else the first. Built in three slices: projects themselves, then schedules and webhooks naming a project, then the GitHub Issues sync per project.
   Decided while building schedules and webhooks: a schedule or webhook file names its project by name in `project`, ignoring case, since files are written by hand. While that project is missing or archived, the Schedules page shows why and no card is made; a webhook call is refused with the same message as any broken file, so a caller never learns the reason.
   Decided while building the issue sync per project: every active project whose repo has a GitHub origin is read on the same timer, and its issue cards belong to it, so the same issue number in two repos makes two cards. An archived project is no longer read, but comments its approved cards are owed are still posted. Projects not on GitHub are left off the Schedules page; when none is on GitHub, it says so. General cards made from issues before projects join the start repo's project.

16. **Checkpoints.** A chain ran straight through, so a prototype could not be tried and judged before the real build, and the builder would have started on top of the throwaway code.
   Decided before building: a template step can be a checkpoint (`"checkpoint": true`). When its task is done the card goes to Needs review although tasks remain; Send back works as on any review. Approving at a checkpoint needs a note, which goes on the trace; the server pushes the checkpoint's branch as a record with no pull request (a repo off GitHub keeps it locally), and the chain continues. The next task starts fresh by default, from the default branch, with the note, the checkpoint task's handoff note and the record branch's name in its prompt; `"then": "continue"` builds on the checkpoint's branch instead. Stop here also needs a note, pushes the record branch, cancels the remaining tasks and moves the card to Done. Once passed, a checkpoint is a wall: later send-backs and plan edits touch only the tasks after it. On general work a checkpoint always continues, since there is no branch. Plan edits proposed at a checkpoint are applied by the same approve. The card shows the worktree and a command to run it; the board does not start the prototype itself. A `prototyper` agent and a `prototype` template (prototyper at a fresh checkpoint, then builder, then reviewer) ship with it. Built in two slices: the server, then the board.
   Decided while trying the prototype template: plan-edit positions mean the chain as it was before any of the edits, and several tasks added after the same one keep their written order. A final message the agent can fix by itself (plan edits that cannot be read or applied, a handoff note missing a part, a missing `REPORT.md`) gets one automatic try per run: the task keeps running and its own session is told what to fix; a second such message fails it. A card waiting on such a failure offers "Ask <agent> to fix it", a send-back whose comment the server writes.

17. **Question rounds.** An agent could not ask the user anything while it worked, so a vague goal was guessed at, and the guess showed only at review.
   Decided before building: an agent asks by ending its final message with a "Questions" section instead of a handoff note: at most 3 questions, each in plain words with an example and its recommended answer. There is no tool to call, as with plan edits. The task then waits on the user (a new status, `asking`): like a paused task it frees its slot, its time limit stops, and it survives a restart. The card goes to Needs review (reason `questions`). The card page shows each question with an answer box filled with the recommended answer; one button sends all the answers, which go into the same session with `--resume` as the next round. A round is not a send-back: nothing is requeued, and Approve is not offered while the task asks. Rounds go on until the agent ends with a handoff note; the card's cost limit bounds them, and Kill stops them. Any agent may ask. A new `griller` agent asks on purpose: it reads the repo, changes no files, asks one round at a time, and ends with a handoff note whose Done holds the decisions reached and whose Left holds what is still open. A new `grill-build` template runs griller, planner, builder, reviewer.
   Decided while building: a "Questions" section wins over a handoff note in the same message, and one the board cannot read (more than 3 questions, or one without "Recommended:") is a fixable failure (`questions_invalid`), so the agent is asked once to write it again. Answering records `card.questions_answered` and `task.resumed`, so run time counts from there as after a pause; the answers resume the session at once, like a send-back, without waiting for a slot. Kill works while a task asks: the task fails and the card stays in Needs review, where Send back restarts it. Board tiles say "Questions for you", and the card page opens on its overview, where the answer boxes are.

18. **Browser checks.** No agent could look at a running app, so every UI card ended with "no one has checked it in a real browser".
   Decided before building: the user can give agents MCP servers. Each server is a file under `tools/` holding its command and arguments, with any secret named by its environment variable, as webhooks do; the user writes these files and the UI never does. An agent's `agent.json` names the servers it gets (`"mcp": ["playwright"]`). The runner passes only those servers to its sessions, in place of today's empty MCP config, and allows only their tools; every other agent stays as isolated as now. The Agents page shows each agent's servers, and a server file that cannot be read shows there and keeps that agent's tasks from starting. The first server is Playwright's, headless, with a fresh profile per task, so it holds none of the user's sign-ins and several tasks can check at once; its browser is installed ahead of time, not downloaded by an agent. It may open only the task's own local pages. A new `checker` agent uses it: it starts the app from its worktree on a free port, opens the pages the card touches in light and dark and at the widths the card names, and reports what it saw in its handoff note, changing no files.
   To settle with a trial run of real `claude` before building, with the user's go-ahead: whether MCP tools work with the sandbox on; whether an agent can start a dev server on a free port inside the sandbox and the browser can reach it; and where the checker's screenshots go so the user can see them. Which templates include the checker is decided after the trial.
   Decided while building: the trial (real `claude` 2.1.325, 2026-11-15) found MCP tools work under the sandbox when the per-task settings allow them by name, and that `--tools` does not hide them. The MCP server itself runs outside the sandbox, as a child of `claude`, so a tool server is trusted code: each `tools/<name>.json` lists the tools agents may call, and only `mcp__<name>__<tool>` for those is allowed. Playwright's file leaves out `browser_run_code_unsafe` (it runs any code in that unsandboxed server) and `browser_file_upload`; it keeps `browser_evaluate`, which runs only inside the page. Its `--allowed-origins` held the browser to the task's port in the trial, but Playwright says it is not a security boundary and does not cover redirects. The server gives each task whose servers use `{{port}}` its own free port, kept under `<dataDir>/ports/` so a resume gets the same one, and names it in the prompt; the agent starts the app there in the background with its log outside the worktree. An app the agent started outlives its session and the sandbox will not let the agent stop it, so the runner stops whatever listens on the task's port when the session ends, pause included. Screenshots and page snapshots go to `<dataDir>/tool-output/<taskId>/`; the card page does not show them yet. A server file that cannot be read, or whose secret variable is unset, fails the task when it would start (`session_error`), and the Agents page says why. Playwright MCP is a pinned dev dependency, and its Chromium is installed by `npx playwright install chromium` at setup. A new `build-check` template runs builder, checker, reviewer. A full trial through the board (real `claude`, 2026-11-15) on a small app with two planted bugs took 24 turns, 63 s and $0.41: the checker found both (buttons spilling off the page at 820 px, a hint unreadable in dark mode), plus a syntax error that kept the branch from starting, which it worked around by running a copy from its temporary folder. It left the worktree clean, `browser_run_code_unsafe` was denied, and the board stopped its app when the session ended.

19. **Triggers from the dashboard.** Schedules and webhooks could be added only by writing files by hand, and the Schedules page did not say how, so the user could not tell how to make one.
   Decided before building: the Schedules page explains each kind where it is listed, with an example, and says what an issue card gets (the `build` template unless a second label picks otherwise). The user can create, edit and delete schedules and webhooks on the page. They stay files under `schedules/` and `webhooks/`: the server writes them, as it writes `role.md` when a lesson is accepted, records an event for each change, and checks a file the way it reads one, so the page refuses what the reader would reject; hand-written files keep working, and changes show in `git status` for the user to commit. A webhook made on the page gets a random secret that the server keeps in its data folder, never in the repo; the page shows the ready-to-copy call with that secret and can make a new one, and webhooks that name an environment variable keep working. Per project, the user can turn the GitHub issues sync on or off and pick the chain an issue card gets by default; the label and how often issues are read stay as they are. This changes M7's "the board never writes them".
   Decided while building: a file's name is fixed once it exists; to rename, delete it and make a new one. Saving checks the cron time, that the template or agent exists (not both), and that a named project is active, then writes the file and records `schedule.saved` or `webhook.saved` (with `created`), `schedule.deleted`, `webhook.deleted` or `webhook.secret_made`, filed under `schedule:<name>` or `webhook:<name>` in the same event log; a secret is never in an event. Repo work, the default, is left out of the file. The board keeps a webhook's secret in `<dataDir>/webhook-secrets/<name>`, readable only by the user; editing a hand-written file keeps its `secretEnv`, and such a webhook cannot get a board secret until `secretEnv` is removed. Only a board-kept secret is shown, since the server answers only this machine. Delete and New secret ask once more on the page. An issue sync that is off for a project still posts the comments it owes, as for an archived project, and a change to its settings shows on the page at once rather than at the next read.
20. **Attachments.** The user could give agents only words, so a broken layout had to be described instead of shown, and a log or spec had to be pasted in as text.
   Decided before building: the new card goal, a send-back comment and a question-round answer take attachments, added by pasting from the clipboard, dropping files, or a 📎 button. Each one puts a placeholder at the cursor, numbered across the whole card and labelled by kind (`[image 3]`, `[file 4]`), so the words can point at a file. Any file type is allowed, at most 10 MB each and 10 per message; a file over a limit is refused with a note where it was added and the rest of the message is kept, and the server checks the same limits. The files go with the message in one request and are saved with its command and event, so nothing waits half-sent. They live in the server's data folder, one folder per card, outside every worktree, readable but not writable by agents, and are never changed or deleted. Goal attachments reach every task in the card; a send-back or answer attachment reaches the task it answers, and later tasks learn of it only through the handoff note. A task's instructions end with the list of placeholders and paths, and the agent opens them with its own file tools. The card and its trace show pictures as thumbnails that open full size and other files as a name-and-size chip that downloads, beside the message they came with. Not in this milestone: attachments on project descriptions, checkpoint notes or schedules, and downloading pictures from GitHub issues (they stay links in the goal).
   Decided while building: the files travel as base64 inside the usual JSON request (each `{ number, name, mediaType, data }`), so the server takes JSON bodies up to 140 MB; it listens only on this machine. The board picks each file's number, one past the highest the card uses, and the server refuses a number at or below that, so a file removed before sending leaves a gap and every placeholder still points at the right file. Removing a file also takes its placeholder out of the text. The files are written before the change is saved, and a refused message writes none. Kept files are named `<number>-<name with unsafe characters made dashes>`, are read-only, and are never replaced. `card.created`, `card.rejected` and `card.questions_answered` carry the message's `attachments`, and the trace shows them on those lines. The server sends a file back with a sandboxing Content-Security-Policy, so an SVG or HTML file opened on its own runs no script.
21. **Jump.** The Board's search box only narrowed the list by title, so getting to a card, an agent or a schedule meant knowing which page it was on and finding it there.
   Decided after a prototype of four versions (kept on branch `task/37864598-fca2-4f06-9e36-f06d1e5b5b95`): ⌘K (Ctrl+K) on any page, or the Board's "Search or jump…" button, opens one box over cards, projects, agents, schedules, pages and actions. It matches names with sloppy typing ("flky e2e" finds "Fix flaky e2e for schedules"), groups what it finds by kind, and with nothing typed shows the cards that need the user. The Board's list is no longer searched; its filters and the sidebar's project picker stay.
   Decided while building: it is all in the board, from data it already reads; the agents and schedules are read each time it opens. A card opens its page; a project is picked on the Board; an agent or schedule opens its page picked, through the hash (`/agents#builder`, `/schedules#schedule:<name>`), which the page then clears. The actions are each card's tile quick action, calling the same endpoints, and New card, which opens the Board's form from any page. Kill is left out, so a slip of the keys never ends a task.

## Spike results (2026-11-13)

All five checks passed. Three sessions ran in parallel in separate worktrees, and each committed working code that passes `tsc --noEmit`: empty NestJS server, empty Next.js board, shared event types. Total wall time was 87 s.

| Check | Result |
| --- | --- |
| 1. Three parallel sessions | Passed; no interference between worktrees |
| 2. Events saved live | Passed; longest silence between events was 25 s |
| 3. Kill and resume | Passed; SIGTERM gave exit 143, and `--resume <id>` finished the task and committed |
| 4. Guardrails | Passed; `git push` was denied by a rule, `example.com` was blocked, the npm registry was allowed, `~/.ssh` and writes outside the worktree were blocked |
| 5. Usage | 3 small tasks cost about $0.85 (estimated) and moved the five-hour window from 27% to 28% |

**What changes in the design**

- **Plan usage is in the stream.** Every session emits `rate_limit_event` with `five_hour` and `seven_day` utilisation. The fleet view shows it, and the scheduler can hold new tasks above a threshold. This replaces the planned usage-window alert.
- **Sessions must be isolated from the user's own setup.** Without flags, a session inherits the user's hooks, plugins, 100+ MCP tools including Gmail and Atlassian, and user skills. The runner always passes `--setting-sources project,local --strict-mcp-config --mcp-config '{"mcpServers":{}}' --tools <list from the agent profile>`. This also cut startup cost by about 60%.
- **Headless permission mode is `dontAsk`** with explicit allow and deny lists from the agent profile.
- **The runner sets the git identity.** Agents tried to commit with `-c user.name/email` as the user, one with an invented email. `GIT_AUTHOR_*` and `GIT_COMMITTER_*` set by the runner win over that, so commits show the agent. The runner also sets `GIT_CONFIG_GLOBAL=/dev/null`, because the sandbox blocks `~/.gitconfig`.
- **The sandbox needs write access to the shared `.git`** so commits work from a worktree. It also needs an npm cache path inside its allowed writes, because the sandbox's `TMPDIR` is not `os.tmpdir()`.
- **Agents leave side effects.** The server agent started a server on a port to test it, but cleaned up afterwards. Kill on task end must also kill the task's process group.
- **Concurrency of 3 stays the default.** Real tasks are larger, so revisit after M1 using the utilisation numbers.

## Still open

- [x] For general work, what counts as done when there is no diff and no tests? The chain ends with a non-empty `REPORT.md` and the user approves (step 8).
- [x] Stuck-detection thresholds and default turn and time limits. Kept as they are after two trials with real `claude` on 2026-11-14: 15 tasks on a toy repo and on a copy of this one, each changing one or two files. The most any task used was 2.2 minutes (limits 15–45), 20 turns (limits 30–80), a 28-second quiet gap (stuck after 5 minutes) and no repeated tool call (stuck after 5). Starting a task took at most 9 seconds. The limits leave room for bigger cards and still stop a runaway; look again after a couple of weeks of real use, from the Fleet page's meters. The trial also found that the sandbox refused `listen` on 127.0.0.1, so tasks now get `allowLocalBinding`.
