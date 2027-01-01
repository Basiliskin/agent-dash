# Agent Board

A personal board where moving a card starts agents working on it, and every step they take can be seen and explained afterwards.

## Language

### Agents

**Agent**:
A named role, such as investigator, planner, builder or reviewer, that a task is assigned to.
_Avoid_: Bot, worker, persona

**Agent skill**:
A Claude Code skill folder (SKILL.md and any scripts or references beside it) kept inside an agent's folder at `agents/<name>/skills/<skill>/` and listed in its `agent.json`. Only that agent's sessions get it. An agent made from a skill on the Agents page gets the skill this way.
_Avoid_: Plugin, tool (tools are what `tools` lists)

**Architect agent**:
The agent that reads the code base before a card is planned, prototyped or built, and recommends the technical approach and stack for it without changing files.
_Avoid_: Tech planner, designer

**Checker agent**:
The agent that runs a card's app and looks at it in a browser, reporting what it saw without changing files.
_Avoid_: Tester, QA agent

**Tool server**:
An MCP server the user lets chosen agents use, such as a headless browser. Agents get none unless their files name it. The board itself also uses one to follow a project's issue tracker. One runs on this machine (`command`) or is reached at a URL (`url`, a remote server). A per-project one (`"perProject": true`) is off until a project ticks it on; the others are board-wide, on for every card.
_Avoid_: Plugin, integration, connector

**Board MCP**:
The MCP server that lets the user drive the board from Claude on their own machine: look at cards, make one, move it to Ready, answer a card that needs you, approve. It never merges or deletes.
_Avoid_: Tool server (that one the board gives to agents), remote control

**Reviewer agent**:
The agent that checks a card's work before the user's review. A blocking finding stops the card so the work goes back to the agent that made it; other findings are only reported.
_Avoid_: Review (that word is reserved for the user's decision)

**Security reviewer agent**:
An optional agent that checks a card's work for security holes only, such as leaked secrets, missing access checks or unsafe input, before the user's review. It sits beside the scanners in a project's CI and does not replace them. Like the reviewer agent, only a finding it can prove is blocking.
_Avoid_: Security scan (that is the CI's automatic check), pentester

**Product reviewer agent**:
An optional agent that checks a card's plan before it is built: that it solves the card's goal for the people who will use it, and what they do next. It changes no files.
_Avoid_: Product owner, PM agent, griller (that one asks the user questions)

**Design reviewer agent**:
An optional agent that looks at a card's finished screens and checks they fit the app's own look and are easy to use. It changes no files. Unlike the checker agent, it judges the design, not whether the page is broken.
_Avoid_: UX agent, designer, checker

**Auditor agent**:
The agent that reviews a whole project, not one card's work, for bugs, weak designs and copied code, and proposes a card for each finding it can prove, at most five a run. Its cards wait in Backlog until the user moves them, unless its project starts auditor findings at once (Backlog setting). It changes no files.
_Avoid_: Scanner, linter, guardrails auditor (that one looks only for unchecked rules)

**Blocking finding**:
A problem the reviewer agent finds and can prove (a failing command, a test, a rule quoted) that must be fixed before the user's review: a bug, a security hole or a broken project rule. Style, taste and anything unproven are never blocking.
_Avoid_: Critical issue, error

### Work

**Project**:
A repo on the user's machine that cards work on, with a name and a description its agents are told, and a colour that tints its cards: worked out from the project until the user picks one. Projects are archived, never deleted. The sidebar's project list narrows the Board, Archive, Fleet, Stats and Schedules to one project.
_Avoid_: Repo (the folder itself), workspace

**Plan usage**:
How much of the user's Claude plan the agents' sessions have used, as Claude Code reports it in each session: the five-hour **session** window and the **weekly** window, each with when it resets. The usage strip on top of every page shows both. New starts wait while the session window is at or above the hold (80% by default); the weekly window is shown only and holds nothing.
_Avoid_: Quota, rate limit, credits

**Working cards limit**:
How many of a project's cards may be working at once, set on the Projects page; none by default. A working card is one in Running, paused or held included, or in Needs review. While the project is full, its next Ready card waits there and cards of other projects behind it start first. Cards already working are never stopped, and a card restarted from Needs review or a conflict task from To merge is not held by it.
Projects that had the earlier "Run one card at a time" switch on were given a limit of 1.
_Avoid_: Project concurrency, WIP limit, One at a time

**Review steps**:
A project's list of review agents that every new card in it gets after its work, in order, such as the reviewer, security reviewer and design reviewer agents. A card keeps the steps its project had when it was made. A plan edit may add more, or move one; it never cancels or splits one the project set.
_Avoid_: Review (that word is reserved for the user's decision), review pipeline, gates

**Backlog setting**:
A project's choice of which kinds of new card the server moves from Backlog to Ready the moment they are made, so they start without the user: cards the user adds, issue cards, auditor findings, prevention cards, the rule check card. Off for a new project; turning it on ticks the user's own cards and issue cards. The move is the server's and says it came from the project ("Started by project"). Cards already in Backlog, ticket cards with blockers, and issue cards whose text someone the board does not trust wrote, are not moved.
_Avoid_: Auto-start, autopilot, Auto (that is the switch that answers a card's stops)

**Review strictness**:
How hard a project's review steps hold a card: Light (only proven bugs and security holes send work back), Normal (also a broken written project rule, a written design guide included) or Strict (as Normal, and every other note stops the card for the user's review rather than sending it back). Set once for the project, Normal unless changed, and a single review step may set its own.
_Avoid_: Review level, severity, gate mode

**Review note**:
Something a review step at Strict thinks worth the user's time that is not a blocking finding, such as an unproven risk or a weaker design. Notes stop the card for the user's review; they never send the work back.
_Avoid_: Warning, minor finding, suggestion

**Setup card**:
A repo card made from a template that sets up its project, such as `setup`: its agents write what the repo is missing for the board, and its last task proposes the project's toolchains, review steps and strictness, which apply only when the user approves the card. The only kind of card that can change a project's settings.
_Avoid_: Onboarding card, bootstrap

**Toolchain**:
What a project's agents need to use one language's tools, such as Rust: the programs they may run, the download caches and build folder they may write, the websites they may reach, and the install the board runs before a task starts. It may also hold a hint telling agents how to start the app. Each is a file kept with the board; a project turns on the toolchains it uses. It only ever adds named folders: everything else in the user's home folder stays closed.
_Avoid_: Environment, dependencies, allowlist, trusted project

**Service**:
A database server the user runs, such as MySQL or Redis, that a project's tasks need. Each is a file in `services/`, one per engine, naming where the server answers, how to create, drop and list tasks' own databases there, and the `.env` keys it sets; a project ticks the services it uses. The board never starts or stops the server, and agents never reach Docker.
_Avoid_: Container, database toolchain, dependency

**Project check**:
A command the board runs for a project in the task's worktree, outside the sandbox, after each task that commits, such as `npm run test:e2e`: for checks the sandbox stops, such as browser tests. It gets the project's toolchain variables but none of the board's secrets, and one runs at a time across the board. A failure stops the card in Needs review as a blocking finding, with the end of the command's output. Set on the Projects page; none by default.
_Avoid_: CI, post-task hook, gate

**Card**:
One piece of work the user asked for, shown as a single item on the board.
_Avoid_: Ticket, issue, job, parent task

**To merge**:
The Board's filter and group, just above Done, for Done cards whose pull request has not been merged from the Board yet. Its chip has a dot while any card waits there. It is how the Board shows them, not a card column: on the server the card is Done, and Merge PR moves it into the Done group.
_Avoid_: Waiting for merge, pending merge, approved

**Archive**:
Where the user puts a Done card away so it leaves the Board: a page that lists archived cards, with search, filters by project and pull request, and Restore. Archiving changes nothing on GitHub.
_Avoid_: Hide, close, done-done

**Delete (a card)**:
Removing a Done or Backlog card for good, after one confirm: it shows nowhere and cannot be restored. Its events, attachments, folder, branches and pull request are kept, so history is never rewritten. A card in Ready, Running or Needs review cannot be deleted.
_Avoid_: Trash, purge, remove

**Discard (a card)**:
Giving up on a card in Needs review whose task failed, after one confirm: the failed task stays failed, the tasks that had not started are cancelled, nothing is pushed, and the card moves to Done marked Discarded, from where it is archived or deleted as usual. Its branches are kept.
_Avoid_: Abandon, drop, close, reject (that word is for a send-back)

**Task branch**:
The local `task/<taskId>` branch a task works on, kept after the card is approved. The Branches table on the Projects page marks each one Safe to delete (its work exists somewhere else), Check first (its commits may be nowhere else) or Keep (a worktree has it, or its card is not Done), and deletes them locally only.
_Avoid_: Stale branch, orphan branch, cleanup (alone)

**Task**:
One agent's step inside a card, with its own workspace, events and review.
_Avoid_: Stage, child card, subtask, step

**Chain**:
The tasks inside one card and the order they depend on each other.
_Avoid_: Pipeline, workflow, plan graph

**Template**:
A named chain a new card can start from, such as investigator, then planner, then builder, then reviewer.
_Avoid_: Preset, recipe, workflow

**Composed chain**:
A chain the user builds for a new card by clicking agents in order, in the New card dialog. It filters the templates to those that start the same way; one that matches no template goes to that card only, or can be saved as a template.
_Avoid_: Custom chain, ad-hoc chain, one-off chain

**Checkpoint**:
A step after which the card stops for the user's review although tasks remain: a step a template marks, or a task for an agent that stops by default (architect, prototyper, inventor), whether the user or a plan edit added it. The next task either continues from the checkpoint's work or starts fresh, carrying forward only what was said.
_Avoid_: Gate, pause point, approval step

**Attachment**:
A file the user adds to a card's goal, a send-back comment, a question answer or a checkpoint note, such as a pasted screenshot, for the agents to read. It never changes once sent. Goal attachments reach every task in the card; a checkpoint note's reach every task after the checkpoint, with the note; the others reach the task they answer.
_Avoid_: Upload, asset, file (alone)

**Toast**:
A short message in the corner of the page that confirms a click, such as copying a command or approving a card, and goes by itself after a moment. A button that calls the server can set one to show when the call succeeds.
_Avoid_: Snackbar, flash message, notification (that word is the browser's alert)

**Question round**:
A pause in a task where its agent asks the user a few questions, each with a recommended answer, and continues with the answers. It is not a review: nothing is approved or sent back.
_Avoid_: Interview, clarification, prompt

**Plan edit**:
A change an agent proposes to its own card's chain, such as adding, splitting or cancelling a task. It applies only when the user approves it. When it adds work after the chain's checks, such as a reviewer, the board adds those checks again after the new work.
_Avoid_: Replan, chain mutation

**Chain edit**:
A change the user makes by hand to a card's tasks that have not started, in its Edit form: adding, removing or moving tasks, giving one another agent, or switching a stop after one. It applies when saved, before the card starts or while it runs or waits for review, but not while a proposal waits. A removed task that ran before a send-back is cancelled, not dropped, so its earlier run stays on the card.
_Avoid_: Manual plan edit, chain override

**Proposal**:
The plan edits one task asked for, waiting on the card for the user's review.
_Avoid_: Pending edits, change request

**Trace**:
Every event of one card and every session's result, with turns, time and cost, in the order they happened. The Overview folds it under the timeline as Every event.
_Avoid_: Audit log, history

**Timeline**:
The card's Overview story, read top to bottom: each run of a task as a block, each send-back between runs with who sent it and its comment, the card's own steps as quiet lines, and which tasks run next. It is made from the trace.
_Avoid_: History, log

**Run**:
One stretch of a task's work: from its start, or from a send-back, to its handoff note, failure or kill. Its question rounds, pauses and fixes stay inside it. A send-back usually goes on in the task's own session, so a run is not a session: one session may hold several runs, and the Session tab marks where each starts.
_Avoid_: Attempt, iteration, session (a run may share one)

**Replay**:
Playing a finished task's session back on its card, line by line in its own rhythm, to see how the agent got there. Nothing runs again.
_Avoid_: Rerun, playback

**Turn**:
One message from the agent and the tool uses after it, until it speaks again. Fleet shows a task's session as turns, newest first, with the newest pinned open.
_Avoid_: Step, round

**Tool use**:
One tool call in a session and the output it got back, shown as a single row; it is waiting until the output arrives.
_Avoid_: Tool step, action

**Lesson**:
A proposed change to one agent's instructions, drafted from a rejection comment. It changes nothing until the user accepts it.
_Avoid_: Learning, feedback, agent diff

**Failure analysis**:
The read-only session the server runs once when a task fails on its limits or a crash. It reads the failed session against a fresh checkout of the project's main and proposes prevention cards, saying which ideas it dropped and why. Its cost shows on the failed card, outside the card's budget.
_Avoid_: Post-mortem, root cause analysis, retro

**Prevention card**:
A card the server makes in Backlog from a failure analysis, with the build chain, to stop a failure happening again. It names the failed card and task, the failed card lists it, and it never starts without the user unless its project starts prevention cards at once (Backlog setting). Its own failures make no more prevention cards.
_Avoid_: Fix card, follow-up, remediation

**Prevention key**:
A prevention card's short, stable name for its idea, such as `checker-browser-one-origin`. While a card with a key is not Done, no other prevention card gets that key.
_Avoid_: Fingerprint, dedupe id

**Rule check card**:
A card the server keeps in Backlog per project, with the build chain, listing the cards whose pull requests were merged from the Board since it was made. It asks whether a deterministic rule (lint or import rule, type, test) should now enforce what each one settled. The next merge joins it while it is in Backlog; once it moves on, the next merge starts a new one. Its own merge, a prevention card's, and a Markdown-only change add nothing.
_Avoid_: Rules card, lint card, follow-up

**Ticket card**:
A card the server makes when the user approves a card whose last task proposed cards, such as one ticket of a spec. It names the card it was made from, carries that card's handoff notes as its spec, and may be blocked by other ticket cards made with it.
_Avoid_: Ticket, sub-card, child card

**Blocked by**:
The ticket cards whose work a ticket card needs first. It waits in Backlog until each one's pull request is merged from the Board, or it was approved with nothing to publish, then the server moves it to Ready.
_Avoid_: Depends on, prerequisite

**Handoff note**:
What every task ends with, in four parts: Done, Found, Left and Risks. The next task in a chain cannot start until all four are present.
_Avoid_: Summary, final message

**Suggested reply**:
A whole reply to a card that needs you, sent with one click: answers to a question round, an approval, a send-back comment, or the note that passes or stops a checkpoint. The agent can write some (other answers under a question, a Replies section after its handoff note); the board keeps its own for each kind of stop. A sent one waits a few seconds, with Undo, before it reaches the server.
_Avoid_: Quick reply, canned response, autocomplete

**Auto**:
A switch, on by default, in Settings and on each card, that lets the server send the reply a person would at a stop that has an obvious one: the recommended answers, applying plan edits, sending a failed task back with its send-back draft (twice at most), approving finished work, and Update from main when a pull request conflicts. Each reply waits five seconds with Undo and Send now; the server keeps that wait, so it works with no board open. A card follows Settings until the user sets its own switch. Checkpoints, Merge PR, a card over its cost limit, a task the user killed and a task that looks stuck still wait for the user. The events Auto's replies record say `auto`.
_Avoid_: Autopilot, auto-approve, automation (that word is avoided for triggers too)

**Auto merge**:
A switch on a repo card, off unless the user ticks it in the New card form or turns it on on the card, that lets the server merge the card's pull request once GitHub says it can merge and every check passed. It is apart from Auto and works with Auto off. The merge waits five seconds with Undo and Send now, like Auto's replies; Undo, or a merge GitHub refuses, turns Auto merge off. The merge it records says `auto`.
_Avoid_: Auto-land, automerge

**Send-back draft**:
The comment the server writes, when a task fails, for the user to send it back with: from the failure, the failed session and the earlier tasks' handoff notes and checkpoint decisions. The board puts it in the empty send-back box and never over the user's own text. Its cost is outside the card's budget. Not written when the user stopped the task or the card is over its cost limit.
_Avoid_: Auto-reply, suggested comment, retry prompt

**Fresh session**:
A new Claude Code session that a send-back starts its task in, in the same worktree and on the same branch, instead of resuming the task's own session. It begins with the task's usual first prompt and a short brief: the task's last handoff note, the commits on its branch and the send-back comment, not the old conversation. The server picks it for a task that finished when other tasks ran after it, when its session was already sent back twice, or when its last run cost $3.00 or more; a failed task, answers and Ask <agent> to fix it resume the own session. `task.reopened` says `fresh` with why, and the task's Session tab lists each of its sessions.
_Avoid_: New task, restart (a restart starts the card again), rerun (that is a requeued task running from the start)

**Review**:
The user's approve-or-reject decision on a finished card, or on a plan edit.
_Avoid_: Approval, sign-off, check (and do not confuse with the work of the reviewer agent)

**Finish without changes**:
The user moving a repo card whose agents committed nothing to Done, with no pull request. A plain approve of such a card is refused, so nobody takes a card that only waited for finished work.
_Avoid_: Empty approve, skip

**Update from main**:
Bringing a Done card's open pull request up to date with the branch it merges into. A clean merge is pushed; conflicts reopen the card with a task that resolves them.
_Avoid_: Rebase, sync, refresh

**Pause**:
The user stopping a running task to continue it later in the same session. A paused task gives up its slot, and its time limit counts only the time it ran.
_Avoid_: Suspend

**Held**:
A card restarted from Needs review or Done, by the user or Auto, while every slot is taken or plan usage holds new starts. Its task waits as paused, ahead of Ready cards, and starts once a slot frees: in a new session, or in its own session with the answers or comment it was restarted with. The user did not pause it.
_Avoid_: Queued (that is a Ready card waiting), suspended

**Bumped**:
A running task the server paused to give its slot to a card from To merge whose Update from main hit conflicts, when every slot was taken. The board bumps the running card least far through its chain, never another conflict task. The bumped task resumes in its own session as soon as a slot frees, ahead of held tasks and Ready cards. The user did not pause it.
_Avoid_: Preempted, evicted

**Kill**:
The user stopping a running or paused task for good. The task fails and the card goes to review. A held task that never started is sent back in a new session, since it has none to continue.
_Avoid_: Cancel (that word is for pending tasks a plan edit removes), abort

**Limits**:
The turns, minutes and dollars a task may use, and the dollars a card may use. The user sets default limits and each agent's own on the Settings page; an agent's own win over its agent.json, which wins over the defaults. Time and cost changes reach running tasks at once; a turn limit applies from the task's next start or resume.
_Avoid_: Quotas, budgets (except the card budget), caps

**Card budget**:
The most all of a card's sessions may cost, reruns included. It comes from the default limits until the user raises that card's own.
_Avoid_: Card cap

**Task cost limit**:
The most one run of a task may cost: from its start or a send-back, its fixes and question rounds included. Set by default or per agent; with none set there is no limit.
_Avoid_: Per-task budget

**Fleet**:
Every task that is running or paused right now, on one page, with what each has cost and whether it looks stuck.
_Avoid_: Dashboard, monitor

**Stats**:
Each project's numbers over the last 7, 30 or 90 days, on one page: cards done, spend, cost per done card, time from Move to Ready to Done, approved first try, task failures, how far new cards got, and spend by agent. Worked out from the event log each time; nothing is stored for it.
_Avoid_: Analytics, metrics, report

**Rework**:
What the sessions cost that ran again after a send-back, or that belonged to a run that failed. Stats shows it.
_Avoid_: Waste, retry cost

**Looks stuck**:
A running task that has been quiet for a while or keeps making the same tool call. It is only a warning; the task keeps running.
_Avoid_: Hung, frozen, stalled

**Needs you**:
The cards waiting on the user: those in Needs review and those whose task looks stuck. The board opens on them when there are any.
_Avoid_: Inbox, attention, action items

**Repo work**:
A card whose tasks change a git repository and produce a diff.
_Avoid_: Code task, dev task

**General work**:
A card with no repo: its tasks work in a folder of their own and produce files or a report instead of a diff. Chosen when the card is created.
_Avoid_: Scratch task, non-code task

**Report**:
The full answer a general-work card gives back, shown on the card for review. Unlike the handoff note, it is the work itself, not a note about it.
_Avoid_: Summary, result, output

**Schedule**:
A standing order to create the same card at set times and move it to Ready. A run is skipped while the schedule's previous card is not Done.
_Avoid_: Cron job, recurring task, timer

**Webhook**:
A named way for a program on the user's machine to ask for a card, by calling the board with a secret. Each call makes the webhook's card and moves it to Ready, or is skipped while its previous card is not Done.
_Avoid_: Hook (Claude Code hooks are something else), endpoint

**Trigger**:
A schedule or a webhook: a file the user keeps that makes cards without them. The user makes, changes and deletes triggers on the Schedules page or by hand. The issue sync is not a trigger; it follows an issue tracker.
_Avoid_: Automation, rule

**Routine**:
A file in `routines/` the user keeps, with a cron time, instructions in their own words, a model and a cost limit. Each time it fires, a read-only agent reads the connected Jira and GitHub accounts and makes a briefing; it never makes a card and never changes anything. Not a trigger: triggers make cards.
_Avoid_: Scheduled report, digest job, scheduled task

**Briefing**:
What a routine gives back each time it fires: a summary line, items grouped as Needs you, FYI and All clear, each tagged New, Still open or Resolved since the last successful briefing (or listed as Not checked when its source could not be fully read), and suggested actions with steps where they need them. It is Unread or Read, and Failed or Partial when a source could not be read.
_Avoid_: Report (a general-work card's answer), digest, result

**Routine writer**:
The agent behind New routine on the Routines page: it asks the user what to watch, drafts the routine, and shows a trial briefing before the routine is saved.
_Avoid_: Routine wizard, routine builder

**Trial briefing**:
A briefing made from a routine's draft before it is saved, with the same read-only tools and cost limit as a real one. It is recorded as an event, and is never in a routine's list.
_Avoid_: Preview, test run, dry run

**Issue tracker**:
A service outside the board where the user's issues live: GitHub Issues, Jira or Linear. A project follows at most one.
_Avoid_: Integration, connector, provider

**Issue card**:
A card made from an issue in an issue tracker that carries the `agent-board` label. The issue stays the user's; the board only reads it and, on approve, comments once with the pull request.
_Avoid_: Ticket, imported issue

**Help article**:
One page of the board's help for someone using it, kept as a Markdown file in `docs/help/`. The Help page lists them all, a page's `?` drawer shows the ones for that page, and Getting started is the checklist among them. How to develop the board is not help; it is in the playbook.
_Avoid_: Doc, guide, manual, FAQ

**Jump**:
The ⌘K box over every page that finds a card, project, agent, schedule or page by name and goes there, or runs a card's quick action (Move to Ready, Approve, Merge PR, but not Kill) or New card. With nothing typed it shows the cards that need the user. It finds by name only, not inside goals or sessions.
_Avoid_: Command palette, search (the Board's list is no longer searched), quick open

**Remote access**:
Using the board from another device, such as a phone, over a private network the user runs. It is on only when both `AGENT_BOARD_REMOTE_HOST` and `AGENT_BOARD_PASSWORD_HASH` are set; then requests for that host need a login, and the Mac's own requests stay open.
_Avoid_: Public access, sharing, remote mode

**Login**:
What lets a device use the board through remote access: the board's password, checked by the server, sets a cookie that lasts 30 days after its last use. There is one password and no user accounts.
_Avoid_: Account, sign-in, auth

**Backup**:
A file of the board's settings the user downloads from the Settings page, to restore on another Mac's board: any of Auto and limits, projects, schedules and webhooks, and, only with a passphrase, the secrets (the webhook secrets the board keeps and the env file). It holds no cards. Restoring compares it with the board by name, item by item, and adds or replaces only what the user takes; it never deletes.
_Avoid_: Export, sync, snapshot (cards and history are not in it)
