# Playbook

How to set up, run, test and debug the Agent Board on this machine. What the board does and why lives in `docs/agents-board-spec.md`; this file is only the how.

## Setup

1. Node 24 or newer (`engines` in `package.json`), then `npm ci` at the repo root. It also installs the git hooks.
2. The `claude` CLI on your `PATH`, logged in. Agents run on your Claude plan, and the board reads plan usage from their sessions.
3. For pull requests: `gh` on your `PATH` and `gh auth login`. Without it, approving still works on repos whose `origin` is not on GitHub. **Merge PR** on a Done card squash-merges its pull request with the same `gh` login; when GitHub refuses, the reason shows under the button. **Update from main** fetches the base into your repo's `origin/<base>` and merges it in a temporary worktree beside the task worktrees (`<repo>-worktrees/update-…`), so git needs your name and email set for the merge commit.
4. For the `checker` agent: `npx playwright install chromium`, so the Playwright tool server's browser is there before an agent needs it.
5. macOS, or anything else where Claude Code's sandbox runs. Every session is started with `failIfUnavailable`, so a missing sandbox fails the task instead of running it unsandboxed.

The server keeps everything in `.agent-board/` (git-ignored): `board.db`, per-task `settings/`, `ports/` and `tool-output/` (a checker's screenshots), each card's `attachments/<cardId>/` (files the user sent, read-only, never deleted), and the agents' own `npm-cache/` and `agent-config/`. Deleting the folder starts an empty board.

## Run

```sh
npm run dev
```

This builds the server, then runs it and the board together: the board at <http://localhost:4310>, the server at <http://localhost:4311>. The server listens only on 127.0.0.1, so other machines cannot reach it. Ctrl-C stops both; running sessions are stopped and resumed at the next start.

When those ports are taken, pick others: `PORT=4401 BOARD_PORT=4400 npm run dev`.

Settings are environment variables. The full list, with defaults, is `loadConfig` in `apps/server/src/infrastructure/config.ts`; the ones you are likely to set:

| Variable | Default | What it does |
| --- | --- | --- |
| `AGENT_BOARD_REPO` | this repo | The first project's folder, made at the first start; add more on the Projects page. New cards with no project picked work here |
| `AGENT_BOARD_DATA_DIR` | `.agent-board/` | Where the database and per-task files go |
| `AGENT_BOARD_AGENTS_DIR` | `agents/` | Where agents are read from |
| `AGENT_BOARD_TEMPLATES_DIR` | `templates/` | Where chain templates are read from |
| `AGENT_BOARD_SCHEDULES_DIR` | `schedules/` | Where schedule files are read from |
| `AGENT_BOARD_WEBHOOKS_DIR` | `webhooks/` | Where webhook files are read from |
| `AGENT_BOARD_TOOLS_DIR` | `tools/` | Where tool server files are read from. A relative `command` in one starts at this repo. A variable a file names in `env` or `headers` must be set here, or the server shows a problem |
| `AGENT_BOARD_ISSUE_SYNC_MINUTES` | 5 | How often GitHub issues on each project's repo are read; 0 turns the sync off |
| `AGENT_BOARD_MAX_RUNNING` | 3 | Cards running at once; the rest wait in Ready |
| `AGENT_BOARD_USAGE_HOLD` | 0.8 | New starts wait while five-hour plan usage is at or above this |
| `AGENT_BOARD_CARD_COST_LIMIT_USD` | 5 | The card budget until one is set on the Settings page: the most one card's sessions may cost in all, reruns included. A card past it shows "Raise limit" in its review panel, which gives that card its own limit with no restart |
| `AGENT_BOARD_MAX_TURNS`, `AGENT_BOARD_TIME_LIMIT_MINUTES` | 80, 45 | The turn and time limits of an agent that sets none, until defaults are set on the Settings page |
| `AGENT_BOARD_STUCK_QUIET_MINUTES` | 5 | A running task looks stuck after this long without a session line |
| `AGENT_BOARD_STUCK_REPEATS` | 5 | A running task looks stuck after this many identical tool calls in a row |
| `CLAUDE_BIN`, `GH_BIN` | `claude`, `gh` | The CLIs the server calls |

`npm run status` prints every card (column, chain with each task's status, failures, proposed plan edits, pull request) and the capacity line from a running server. Point it elsewhere with `SERVER_URL=http://localhost:4401`.

### A trial run that costs little

To try a change against real `claude` without touching the real board or the committed agents:

1. Copy `agents/` somewhere temporary. Lower the limits you want to see trip on the Settings page of the throwaway board (its database holds them), or with `"maxTurns": 3` or `"timeLimitMinutes": 0.5` in an `agent.json`.
2. Start with `AGENT_BOARD_DATA_DIR=<temp>/data AGENT_BOARD_AGENTS_DIR=<temp>/agents npm run dev`.
3. Give cards goals that need no code changes ("List the npm scripts…"), so nothing is committed or published.
4. To see the usage hold, restart with `AGENT_BOARD_USAGE_HOLD` just below the current usage. Cards in Ready then stay there.
5. Clean up afterwards (below). A throwaway database still holds its Ready cards, so they start the next time that data folder is used.

### Lessons

A rejection with "Also suggest a change to <agent>'s instructions" ticked drafts a lesson in a few seconds (see the `runner` skill). It waits on the Agents page, and the sidebar shows a count on Agents ("N agent changes to review" on hover).

- **Accept** writes `<AGENT_BOARD_AGENTS_DIR>/<agent>/role.md`. Nothing commits it: review `git diff agents/` and commit it yourself, or revert it. Tasks already running keep the instructions they started with; every task started after reads the new file.
- Accept is refused when `role.md` changed since the draft, for example after a hand edit or another accepted lesson. Use **Draft again**.
- To try lessons with real `claude`, point `AGENT_BOARD_AGENTS_DIR` at a copy of `agents/` (as in the trial run above), so accepting never touches the committed agents.
- A draft that failed shows why on the lesson: usually the timeout (2 minutes) or an answer without the expected tags. Draft it again.

### Send-back drafts

Every failed task the card waits on gets a send-back draft, except one the user stopped or one over the card's cost limit. One sonnet turn, with no tools, in `.agent-board/send-back-drafts`, for at most 3 minutes, outside the slots and the card's budget. It reads the card's goal, the failure, the failed session, and the handoff notes and checkpoint decisions of the tasks before it. The board puts the comment in the empty send-back box; text the user typed is never replaced unless they click "Replace my text with the suggested comment".

- A draft that failed shows nothing on the board; `send_back.draft_failed` in the trace says why. Write the comment by hand.
- A draft still being written when the server stopped is written again at start.

### Auto

Auto is on by default (Settings page), so a card that stops for an obvious reply goes on by itself five seconds later: answers, plan edits, a failed task sent back (twice at most per task), approval with its draft pull request, and Update from main for a pull request that conflicts. Turn it off in Settings for every card, or with the switch on one card. A tile shows Auto's reply with a countdown, Undo and Send now; after Undo, or when Auto cannot answer, the card shows why on its tile and waits in Needs you.

- The wait is the server's, in memory: closing the board does not stop Auto, and a restart gives every waiting reply a fresh five seconds.
- `GET /auto` shows, per card, the reply waiting (`pending`), what Auto waits for (`waiting`, such as the send-back draft) or why it left the stop to you (`held`). In the trace, Auto's decisions start with "Auto:", and `card.auto_undone` and `card.auto_failed` say which replies did not go.
- E2e tests boot with Auto off (`bootApp`); pass `{ auto: true }` to test it.

### Prevention cards

A task that fails with `turn_limit`, `time_limit`, `session_error`, `resume_failed` or `handoff_note_incomplete` gets one failure analysis (see the `runner` skill). It runs outside the slots, one at a time, with sonnet, for at most 40 turns and 15 minutes. It reads a fresh detached checkout of the project's main at `.agent-board/analysis/<analysisId>`: `origin/<base>` after a fetch, or the local default branch when the repo has no origin. The checkout is removed afterwards. It then makes at most 3 prevention cards in Backlog. The failed card lists them, with the ideas it dropped and why.

- Nothing starts on its own. Read each prevention card's goal, then move the ones you want to Ready.
- An analysis that failed shows why on the failed card: usually a failed fetch, the timeout, or an answer without `<analysis>…</analysis>`. Nothing reruns it, except a server restart while it was still running.
- A failure on a prevention card never asks for an analysis. Neither does a task's second failure after a reject.

**Trying it with real `claude` on the worked example** (card `5edcf28a…`, checker task `21b73172…`, `turn_limit`). This costs one sonnet session, and it never touches the real board:

1. Copy `.agent-board/board.db` to `<temp>/data/board.db`. Start a board on the copy once and stop it, so the copy gets the `failure_analyses` table: `AGENT_BOARD_DATA_DIR=<temp>/data PORT=4401 BOARD_PORT=4400 npm run dev`.
2. In the copy only, mark the task as analysing. The server reruns every analysis still analysing when it starts. This writes no event, which is fine in a throwaway copy and never on the real board:
   ```sh
   node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);db.prepare(\"INSERT INTO failure_analyses SELECT 'trial-1', card_id, id, agent, ?, 'analysing', ?, NULL, 0 FROM tasks WHERE id LIKE '21b73172%'\").run(JSON.stringify({kind:'turn_limit',turns:61,limit:60}),new Date().toISOString())" <temp>/data/board.db
   ```
3. Start again, the same way, with `AGENT_BOARD_AGENTS_DIR=<copy of agents>` added.
4. Wait on the card page of `5edcf28a…` until its prevention list says done or failed. Expect roughly four ideas, three of them made: one origin for the checker's browser, a file-input rule in the checker's role, sandbox tips for background servers, and checker tasks kept to the browser. Check that every idea cites session line ids that the card page shows, and that nothing main already fixes was proposed.
5. Delete `<temp>`. Its cards exist only in the copy.

### Agents from skills

"+ Agent from skill" on the Agents page writes `<AGENT_BOARD_AGENTS_DIR>/<name>/`: `role.md`, `agent.json` with `"skills"`, and the skill copied to `skills/<skill>/`. Nothing commits it: check `git status agents/` and commit it yourself, or delete the folder. The new agent shows on the page at once; cards pick it up from the next task they start.

An agent whose `skills/` holds a folder that `agent.json` does not list, or lists a skill without its `SKILL.md`, cannot be read: the agents list fails to load, as for any broken `agent.json`, and the server's log names the file. Its sessions get the agent's folder as `--plugin-dir`, so Claude Code names the skill `<agent>:<skill>`. To see that a skill reached a session, look for the `Skill` tool call in the task's session log.

The board cannot run with `npm run dev` inside a sandbox that blocks file watching (Turbopack stops with "unable to start FSEvent stream"); there, use `npx next build apps/board` and `npx next start apps/board -p <port>` with the built server.

### Schedules

A schedule is a file `schedules/<name>.json` (lowercase letters, digits and dashes). Make, change or delete one with New schedule, Change and Delete on the Schedules page, or write the file by hand; either way it is a file in the repo, so commit it like any other. The server reads the folder once a minute and at start; the Schedules page shows each one on its timeline, with when it runs in words, its next runs, the cards it made and any problem with the file.

```json
{ "cron": "0 9 * * 1", "title": "Check outdated packages", "goal": "List outdated npm packages and what upgrading each would break", "agent": "investigator", "work": "general" }
```

- `cron` is five fields (minute hour day month weekday) in the server's local time. `template` or `agent` picks the chain (builder by default); `work` is `"repo"` (the default) or `"general"`. `project` names a project on the Projects page (case does not matter): repo work runs in its folder, else on `AGENT_BOARD_REPO`. A project that is missing or archived shows on the Schedules page and makes no card.
- Its card goes straight to Ready. While that card is not Done, later runs are skipped, and each skip shows in the card's trace.
- A new file fires only if its time came within the last 2 minutes, so adding one never makes a card for earlier in the day. To try one, set `cron` to the next minute.

### Webhooks

A webhook is a file `webhooks/<name>.json`, shaped like a schedule file without `cron`. The folder is `webhooks/` because `.claude/hooks/` is Claude Code's. New webhook on the Schedules page writes the file and makes a secret the board keeps in `<dataDir>/webhook-secrets/<name>`, never in the repo; the page shows the call with that secret (Copy call), and New secret replaces it, stopping the old one at once. A hand-written file may instead name `secretEnv`, the server environment variable holding its secret; the page then shows the call with `$<variable>` and never the secret.

```json
{ "secretEnv": "BUILD_HOOK_SECRET", "title": "Build failed", "goal": "Find why the build failed and fix it", "template": "build" }
```

```sh
curl -X POST -H "x-agent-board-secret: $BUILD_HOOK_SECRET" -H 'content-type: application/json' \
  -d '{"text":"tsc: 3 errors in src/app.ts"}' http://localhost:4311/webhooks/build-failed
```

- Only calls from this machine are taken (403 otherwise). A wrong or missing secret is 401, an unknown name 404, and a webhook whose file, secret or project has a problem 422; the reason shows on the Schedules page, not in the answer.
- `text` is optional, up to 20,000 characters, and is added to the goal. The answer is 202 with `{"outcome":"made"|"skipped","cardId"}`.
- The card goes straight to Ready. While it is not Done, later calls are skipped, and each skip shows in its trace.
- Files are read on every call, so a new or changed file needs no restart; a new secret variable does.

### GitHub issues

For every active project whose folder has a GitHub `origin`, while `gh` is logged in, the server reads the repo's open issues labelled `agent-board` at start and every `AGENT_BOARD_ISSUE_SYNC_MINUTES`; each card goes to that project. The Schedules page lists one GitHub issues entry per such project, with its repo, when it was last read, and each issue that made no card, with why. Projects not on GitHub are left out.

- On each project's GitHub issues entry, the Schedules page turns the sync off for that project or picks its usual chain (`build` unless set). An entry that is off reads no issues but still posts the comments it owes.
- An issue becomes a Backlog card only if the account that added `agent-board` has write access to the repo. Labels the board reads beside it: `agent-board:<template or agent>` picks the chain (the project's usual chain by default), `agent-board:general` makes it general work.
- While its card is in Backlog, the card's title and goal follow the issue. Closing the issue or removing the label is noted in the card's trace; the card stays.
- After you approve a card with a pull request, the server posts one comment on the issue with the link, within a minute; a failed comment shows on the Schedules page and is tried again each minute. The board never closes or edits issues.
- Each issue makes one card. To run an issue again, make a card by hand.

## Test

| Command | What it runs | When |
| --- | --- | --- |
| `npm run check` | Types, lint, layer rules, unit tests with 100% coverage, a test for every changed file | Before finishing any change; the Stop hook runs it too |
| `npm run check:full` | `check`, plus format, integration and e2e tests (90% coverage), duplication, dead code | Before every push; the pre-push hook runs it |

One file: `npx vitest run --project unit|int|e2e <path>`. Which suffix a test needs, and why, is in `CLAUDE.md`.

Integration and e2e tests never call the real CLIs. They use `apps/server/src/test-support/fake-claude.mjs`, which replays a recorded session from `fixtures/`, and `fake-gh.mjs`. Each file's header lists the environment variables that steer it: which recording, delays, exit codes, hanging, committing, failing, and recording the arguments it was given.

## Debug

### Where things are

| What | Where |
| --- | --- |
| Card, tasks, failure, handoff note, session entries | `GET /cards/:id`, or the card page on the board |
| Every state change, in order | `domain_events` in `.agent-board/board.db` |
| Every raw line a session printed | `session_lines.raw` in the same database |
| Lessons, with their draft | `GET /lessons`, or `lessons` in the same database |
| A failed task's send-back draft | `review.sendBackDraft` on `GET /cards/:id`, or `tasks.send_back_draft` in the same database |
| Failure analyses, with the cards made and ideas dropped | `preventions` on `GET /cards/:id` of the failed card, or `failure_analyses` in the same database |
| A failure analysis's checkout of main and its settings file, while it runs | `.agent-board/analysis/<analysisId>` and `.agent-board/analysis/<analysisId>-failure-analysis.json` |
| A task's working copy | `<repo>-worktrees/<taskId>`, on branch `task/<taskId>` |
| A general-work card's folder, with its `REPORT.md` | `.agent-board/work/<cardId>`, shown on the card page; drop input files there while the card waits in Backlog |
| The sandbox and permission rules a task ran with | `.agent-board/settings/<taskId>.json` |
| Claude Code's own record of the session | `~/.claude/projects/<worktree path, every / made ->/<sessionId>.jsonl` |
| Sessions running now | `ps -eo pid,etime,command \| grep "claude -p"` |

To read the database without a SQLite CLI:

```sh
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('.agent-board/board.db',{readOnly:true});console.table(db.prepare('SELECT type, substr(card_id,1,8) AS card, at FROM domain_events ORDER BY seq DESC LIMIT 20').all())"
```

### When a task fails

The task's `failure` says which way it failed:

| `kind` | Meaning | Look at |
| --- | --- | --- |
| `session_error` | The session could not start or ended badly. "Could not start the task" means the worktree setup failed, often `npm ci` | The message; then the raw lines and the worktree |
| `turn_limit` | It used up its agent's turn limit (Settings page) | Whether the goal is too big for one card, or the limit too low |
| `time_limit` | The server stopped it at its agent's time limit. The clock starts when the session starts, after setup | The last session entries: what it was doing |
| `cost_limit` | The card's sessions cost more than its card budget | Raise that card's limit, or the default card budget on the Settings page |
| `task_cost_limit` | This run of the task cost more than its agent's task cost limit | Whether the limit is too low for the agent; a send-back starts a new run with the whole limit |
| `handoff_note_incomplete` | Its final message lacked a heading of the handoff note | The last `result` entry |
| `resume_failed` | It was interrupted twice by server restarts | Why the server restarted |
| `no_report` | A general-work chain ended without `REPORT.md`, or with an empty one, in the card's folder | The folder: the answer may sit in another file. Reject to have the last task write it |
| `plan_edit_invalid` | Its "Plan edits" section could not be read, or named a task that already started, an unknown agent or a missing position | The message, and the end of the last `result` entry |

For a chain, `GET /cards/<id>/trace` shows which task ran when, with its turns, time and cost, including reruns after a rejection. A rerun starts its branch afresh from the task before it.

A tool the sandbox or permissions refused shows up as a tool result with an error in the session entries. Compare it with that task's settings file.

### A card that does not start

Check `npm run status`. "Running 3 of 3" means it waits for a slot. "New starts held" means plan usage is at or above the hold; it starts by itself once the five-hour window resets, checked once a minute.

### Cleaning up

Approving a card removes its worktree and keeps its branch. The board never removes a general-work card's folder: delete `.agent-board/work/<cardId>` yourself when you no longer need it. Deleting a card, from Done or from Backlog, removes nothing on disk either: its `attachments/<cardId>/` and, for general work, its `.agent-board/work/<cardId>` folder (with any input files you dropped there) stay until you remove them. A Backlog card has run no task, so it has no worktree or branch to clean up.

**Task branches** go from the Branches table under each project on the Projects page. It lists only `task/*` branches, opens on Safe to delete, and says why each one is safe, needs checking first, or is kept (a worktree has it checked out, or its card is not Done). "Select every safe one", then Delete, runs `git branch -D` on each locally; nothing on GitHub changes and no worktree is removed. The table reads origin's branches as last fetched, so `git fetch --prune` first if you pushed or deleted branches elsewhere. Every delete is recorded as `project.branches_deleted` with each branch's tip, so a deleted branch can be brought back:

```sh
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('.agent-board/board.db',{readOnly:true});for(const r of db.prepare(\"SELECT at, body FROM domain_events WHERE type='project.branches_deleted' ORDER BY seq\").all())for(const b of JSON.parse(r.body).branches)console.log(r.at, b.name, b.sha)"
git branch task/<taskId> <sha>    # brings that branch back where it was
```

The commits stay in `.git` until git prunes unreachable objects (two weeks by default), so bring a branch back before then.

Worktrees of cards that were never approved stay. Before removing one, check it holds no work:

```sh
git rev-list --count main..task/<taskId>    # 0 means nothing would be lost
git worktree remove --force ../<repo>-worktrees/<taskId>
git branch -D task/<taskId>
```
