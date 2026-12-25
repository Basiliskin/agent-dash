# Playbook

How to develop, test and debug the Agent Board on this machine. What the board does and why lives in `docs/agents-board-spec.md`.

How to **use** the board (install, cards, reviews, Auto, limits, schedules, webhooks, issues, failures, cleaning up) is in the help articles, `docs/help/`, which the board shows on its Help page. Do not repeat them here: link to them. When a change alters what an article says, change the article in the same pull request.

## Setup

Set up as a user does ([Install and start](help/install.md), [Connect GitHub](help/github.md)). `npm ci` at the repo root also installs the git hooks.

What `.agent-board/` holds, for debugging: `board.db`, per-task `settings/`, `ports/` and `tool-output/` (a checker's screenshots), each card's `attachments/<cardId>/` (read-only, never deleted), general-work folders in `work/`, a folder in `briefings/` for each briefing only while it is being made (anything a crash leaves there is deleted at the next start), webhook secrets in `webhook-secrets/`, and the agents' own `npm-cache/` and `agent-config/`.

## Run

`npm run dev` builds the server, then runs it and the board together. Every setting is an environment variable, or a line in the board's env file (`~/.config/agent-board/env`, which only the server reads, never its sessions); the user-facing ones are in [Server settings](help/server-settings.md), and the full list with defaults is `loadConfig` in `apps/server/src/infrastructure/config.ts` (for example `AGENT_BOARD_DB`, the database file).

`npm run status` prints every card (column, chain with each task's status, failures, proposed plan edits, pull request) and the capacity line from a running server. Point it elsewhere with `SERVER_URL=http://localhost:4401`.

The board's pages call the server through the board's own `/api`, which the board forwards to the server ([ADR 0006](adr/0006-board-forwards-api-to-server.md)); the server refuses a request sent to any host but `localhost`, `127.0.0.1` or `AGENT_BOARD_REMOTE_HOST`, so a script that calls it sends `Host: localhost`. Next fixes where `/api` goes when the board is built, so build it with the server's port in `AGENT_BOARD_SERVER_PORT` (default 4311), and run `next` inside `apps/board`: it resolves `next.config.ts`'s imports from the folder it runs in.

The board cannot run with `npm run dev` inside a sandbox that blocks file watching (Turbopack stops with "unable to start FSEvent stream"; webpack runs out of file watchers); there, in `apps/board`, use `AGENT_BOARD_SERVER_PORT=<server port> npx next build` and `npx next start -H 127.0.0.1 -p <port>` with the built server. `board-forwarding.e2e.test.ts` does this, into its own `.next-e2e-*` folder.

`npm run serve` is that build-then-start for a board that stays up: it builds the server, the MCP and the board (into `apps/board/.next/serve`, beside the `.next/dev` that `next dev` uses, so neither cleans away the other; a plain `next build` into `.next` would), then runs `next start -H 127.0.0.1` beside the server. It also runs inside the sandbox. Both commands are `scripts/board.mjs`, with the mode `dev` or `serve`. Starting it at login with launchd, and Tailscale, are in [Use the board from your phone](help/phone.md).

Remote access needs `npm run serve`. `next dev` refuses its own dev resources to any host but `localhost` unless the host is in `allowedDevOrigins`, so a page opened by `AGENT_BOARD_REMOTE_HOST` never hydrates: it shows the empty shell, every count 0, and no redirect to `/login`, because the redirect runs in the browser. The board's log says `Blocked cross-origin request to Next.js dev resource`. Don't add the tailnet name to `allowedDevOrigins`: it is one machine's name, and the repo's config is everyone's.

When launchd runs the board (`local.agent-board`), it holds ports 4310 and 4311 and logs to `~/Library/Logs/agent-board.log`. To work on the board meanwhile, run `npm run dev` on other ports with its own `AGENT_BOARD_DATA_DIR`, or `launchctl bootout gui/$(id -u)/local.agent-board` first. After merging a change, `launchctl kickstart -k gui/$(id -u)/local.agent-board` rebuilds and restarts it.

### Trying remote access locally

The remote path can be tried without a phone or Tailscale: `phone.localhost` resolves to this machine, and curl can send any `Host` or `X-Forwarded-For`.

1. Make a hash: `npm run board:password` (or `npm run build -w apps/server`, then `node -e "import('./apps/server/dist/infrastructure/password.js').then(m=>console.log(m.hashPassword('pw-test')))"`).
2. Start a throwaway board on spare ports, with the env file off so the real one is not read:

   ```sh
   AGENT_BOARD_REMOTE_HOST=phone.localhost AGENT_BOARD_PASSWORD_HASH='scrypt:…' AGENT_BOARD_ENV_FILE=/dev/null \
     AGENT_BOARD_DATA_DIR=<temp>/data PORT=4521 BOARD_PORT=4520 npm run serve
   ```

   The server's start says `Remote access is on for phone.localhost: requests for it need the password.`

3. Call it through the board:

   ```sh
   B=http://127.0.0.1:4520/api
   curl -si $B/capacity -H 'Host: localhost:4520'                                  # 200: this machine needs no login
   curl -si $B/capacity -H 'Host: phone.localhost:4520'                            # 401: the remote host
   curl -si $B/capacity -H 'Host: localhost:4520' -H 'X-Forwarded-For: 100.64.0.9' # 401: forwarded, as tailscale serve does
   curl -si $B/capacity -H 'Host: evil.example'                                    # 403: a foreign host
   curl -si $B/login -H 'Host: phone.localhost:4520' -H 'Content-Type: application/json' -d '{"password":"pw-test"}'
                                                                                   # 204 and set-cookie: board_session=…
   curl -si $B/capacity -H 'Host: phone.localhost:4520' -H 'Cookie: board_session=…' # 200
   ```

   Send the cookie as a header: curl's cookie jar does not send a `Secure` cookie over `http://`.

4. Ctrl-C, and delete `<temp>`.

Checked on 2026-12-19: a Mac browser on the tailnet opening the remote name through `tailscale serve` reaches `/login` with `npm run serve`, and gets the empty shell with `npm run dev`. Unverified here: a real phone logging in, and a phone browser keeping the `Secure` cookie.

### A trial run that costs little

To try a change against real `claude` without touching the real board or the committed agents:

1. Copy `agents/` somewhere temporary. Lower the limits you want to see trip on the Settings page of the throwaway board (its database holds them), or with `"maxTurns": 3` or `"timeLimitMinutes": 0.5` in an `agent.json`.
2. Start with `AGENT_BOARD_DATA_DIR=<temp>/data AGENT_BOARD_AGENTS_DIR=<temp>/agents PORT=4401 BOARD_PORT=4400 npm run dev`.
3. Give cards goals that need no code changes ("List the npm scripts…"), so nothing is committed or published.
4. To see the usage hold, restart with `AGENT_BOARD_USAGE_HOLD` just below the current usage. Cards in Ready then stay there.
5. Clean up afterwards. A throwaway database still holds its Ready cards, so they start the next time that data folder is used.

To try lessons or "+ Agent from skill" with real `claude`, point `AGENT_BOARD_AGENTS_DIR` at a copy of `agents/` the same way, so accepting never touches the committed agents.

### Trying the Board MCP

How a user adds it is in [Use the board from Claude](help/board-mcp.md). To try a change to it:

1. Rebuild it: Claude runs it from its build, `apps/mcp/dist/src/main.js`. `npm run build -w apps/mcp` does it alone; `npm run dev` does it too.
2. Start a throwaway server that costs nothing: the built server alone, with the fake `claude` making a commit for each task, on a data folder and repo of its own:

   ```sh
   AGENT_BOARD_DATA_DIR=<temp>/data AGENT_BOARD_REPO=<temp>/repo PORT=4501 \
     CLAUDE_BIN=$PWD/apps/server/src/test-support/fake-claude.mjs FAKE_CLAUDE_COMMIT=1 \
     node apps/server/dist/main.js
   ```

3. Drive it over the real protocol with `AGENT_BOARD_URL=http://localhost:4501`, either way:
   - A short script, run from the repo root so it finds the MCP library: connect a `Client` (`@modelcontextprotocol/sdk/client/index.js`) through a `StdioClientTransport` that runs `node apps/mcp/dist/src/main.js`, then `listTools()` and `callTool({ name, arguments })`.
   - Real Claude Code, about $0.02 a question: write `{"mcpServers":{"agent-board":{"command":"node","args":["<repo>/apps/mcp/dist/src/main.js"],"env":{"AGENT_BOARD_URL":"http://localhost:4501"}}}}` to `<temp>/mcp.json`, then `claude -p "What needs me on the board?" --mcp-config <temp>/mcp.json --strict-mcp-config --allowedTools "mcp__agent-board__needs_you" < /dev/null`. Without `< /dev/null` it waits 3 s for input first.
4. A tool that answers "The board is not running at …" could not reach the server: check the port in `AGENT_BOARD_URL`.

The unit tests (`apps/mcp/lib/*.unit.test.ts`, and `apps/mcp/src/main.unit.test.ts` over an in-memory connection) need neither a server nor a build.

### Trying the Jira sync

How a user sets it up is in [Jira](help/jira.md). The board reaches Jira in one of two ways, both in `apps/server/src/infrastructure/jira/`: Atlassian's MCP server (`jira-mcp.ts`), or Jira's REST API with the same token when the MCP server refuses it (`jira-api.ts`). Which one it uses is worked out once for each content of `tools/atlassian.json`.

- **Without Jira:** the integration tests use a fake Jira site on a local port (`fake-jira.test.ts`). It serves the REST API and the four MCP tools the board calls, from the same issues. Set `mcpRefuses` to make the board use the REST API instead, and `pageSize` to make searches return several pages. Run them with `npx vitest run --project int apps/server/src/infrastructure/jira`.
- **With real Jira:** use a throwaway board and a test Jira project, never one with real work in it. The board only adds comments, but a labelled issue still becomes a card, and approving that card posts a comment.
  1. Make a tools folder with only `atlassian.json` in it, as in the help article. Put `JIRA_EMAIL` and `JIRA_API_TOKEN` in an env file, and add `AGENT_BOARD_ENV_FILE=<that file>` in step 2, or use the default `~/.config/agent-board/env`.
  2. Start with `AGENT_BOARD_DATA_DIR=<temp>/data AGENT_BOARD_AGENTS_DIR=<temp>/agents AGENT_BOARD_TOOLS_DIR=<temp>/tools PORT=4401 BOARD_PORT=4400 npm run dev`.
  3. Make a project on the throwaway board. On the Schedules page, set its **From** to the test Jira project.
  4. In Jira, make one issue in the test project and label it `agent-board` from the token's own account. It becomes a Backlog card at the next read, within 5 minutes; add `AGENT_BOARD_ISSUE_SYNC_MINUTES=1` in step 2 to make that a minute. To see the refusal, have another account add the label; the issue then shows on the Schedules page with why.
  5. Delete the test issue afterwards.
- **When it goes wrong:** the project's line on the Schedules page shows what the last read hit. A missing or broken `tools/atlassian.json`, an unset variable, or Jira's own answer such as "Jira answered 401: …" all appear there. "(through Jira's REST API: …)" after the project's name means the MCP server refused the token, and gives its reason.

## How the background sessions run

These run outside the slots and the card's budget. What the user sees of them is in the help articles linked.

| Session | How it runs | When it fails |
| --- | --- | --- |
| Lesson draft ([Lessons](help/lessons.md)) | See the `runner` skill. Times out after 2 minutes | The lesson shows why: usually the timeout or an answer without the expected tags |
| Send-back draft ([When a card needs you](help/needs-you.md)) | One sonnet turn, no tools, in `.agent-board/send-back-drafts`, at most 3 minutes. Reads the goal, the failure, the failed session, and the handoff notes and checkpoint decisions before it. Not written for `stopped_by_user` or a card over its cost limit. A draft still being written when the server stopped is written again at start | Nothing shows on the board; `send_back.draft_failed` in the trace says why |
| Failure analysis ([A task failed](help/task-failed.md)) | See the `runner` skill. Sonnet, one at a time, at most 40 turns and 15 minutes, on a fresh detached checkout of the project's main at `.agent-board/analysis/<analysisId>` (`origin/<base>` after a fetch, or the local default branch with no origin), removed afterwards. Never for a failure on a prevention card, nor a task's second failure after a reject | The failed card shows why: usually a failed fetch, the timeout, or an answer without `<analysis>…</analysis>`. Only a server restart while it was running reruns it |

### Auto

[Auto](help/auto.md)'s wait is the server's, in memory.

- `GET /auto` shows, per card, the reply waiting (`pending`), what Auto waits for (`waiting`, such as the send-back draft) or why it left the stop to the user (`held`), and for a card with Auto merge on, `autoMerge` and what the merge waits for (`mergeWaits`). In the trace, Auto's decisions start with "Auto:", and `card.auto_undone` and `card.auto_failed` say which replies did not go.
- E2e tests boot with Auto off (`bootApp`); pass `{ auto: true }` to test it.

### Agents from skills

An agent whose `skills/` holds a folder that `agent.json` does not list, or lists a skill without its `SKILL.md`, cannot be read: the agents list fails to load, as for any broken `agent.json`, and the server's log names the file. Its sessions get the agent's folder as `--plugin-dir`, so Claude Code names the skill `<agent>:<skill>`. To see that a skill reached a session, look for the `Skill` tool call in the task's session log.

### Trying a failure analysis with real `claude`

On the worked example (card `5edcf28a…`, checker task `21b73172…`, `turn_limit`). This costs one sonnet session, and it never touches the real board:

1. Copy `.agent-board/board.db` to `<temp>/data/board.db`. Start a board on the copy once and stop it, so the copy gets the `failure_analyses` table: `AGENT_BOARD_DATA_DIR=<temp>/data PORT=4401 BOARD_PORT=4400 npm run dev`.
2. In the copy only, mark the task as analysing. The server reruns every analysis still analysing when it starts. This writes no event, which is fine in a throwaway copy and never on the real board:
   ```sh
   node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(process.argv[1]);db.prepare(\"INSERT INTO failure_analyses SELECT 'trial-1', card_id, id, agent, ?, 'analysing', ?, NULL, 0 FROM tasks WHERE id LIKE '21b73172%'\").run(JSON.stringify({kind:'turn_limit',turns:61,limit:60}),new Date().toISOString())" <temp>/data/board.db
   ```
3. Start again, the same way, with `AGENT_BOARD_AGENTS_DIR=<copy of agents>` added.
4. Wait on the card page of `5edcf28a…` until its prevention list says done or failed. Expect roughly four ideas, three of them made: one origin for the checker's browser, a file-input rule in the checker's role, sandbox tips for background servers, and checker tasks kept to the browser. Check that every idea cites session line ids that the card page shows, and that nothing main already fixes was proposed.
5. Delete `<temp>`. Its cards exist only in the copy.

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
| Which task ran when, with turns, time and cost, reruns included | `GET /cards/:id/trace` |
| Every state change, in order | `domain_events` in `.agent-board/board.db` |
| Every raw line a session printed | `session_lines.raw` in the same database |
| Lessons, with their draft | `GET /lessons`, or `lessons` in the same database |
| A failed task's send-back draft | `review.sendBackDraft` on `GET /cards/:id`, or `tasks.send_back_draft` in the same database |
| Failure analyses, with the cards made and ideas dropped | `preventions` on `GET /cards/:id` of the failed card, or `failure_analyses` in the same database |
| A failure analysis's checkout of main and its settings file, while it runs | `.agent-board/analysis/<analysisId>` and `.agent-board/analysis/<analysisId>-failure-analysis.json` |
| A task's working copy | `<repo>-worktrees/<taskId>`, on branch `task/<taskId>` |
| A general-work card's folder, with its `REPORT.md` | `.agent-board/work/<cardId>` |
| The sandbox and permission rules a task ran with | `.agent-board/settings/<taskId>.json` |
| Claude Code's own record of the session | `~/.claude/projects/<worktree path, every / made ->/<sessionId>.jsonl` |
| Sessions running now | `ps -eo pid,etime,command \| grep "claude -p"` |

To read the database without a SQLite CLI:

```sh
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('.agent-board/board.db',{readOnly:true});console.table(db.prepare('SELECT type, substr(card_id,1,8) AS card, at FROM domain_events ORDER BY seq DESC LIMIT 20').all())"
```

### When a task fails

What each failure `kind` means, and what a user does about it, is in [A task failed](help/task-failed.md). Where to look:

| `kind` | Look at |
| --- | --- |
| `session_error` | The message; then `session_lines.raw` and the worktree. "Could not start the task" is worktree setup, often `npm ci` |
| `turn_limit`, `time_limit` | The last session entries: what it was doing |
| `handoff_note_incomplete`, `plan_edit_invalid`, `questions_invalid` | The last `result` entry |
| `resume_failed` | Why the server restarted |
| `no_report` | The card's folder: the answer may sit in another file |

A tool the sandbox or permissions refused shows up as a tool result with an error in the session entries. Compare it with that task's settings file.

A rerun after a rejection starts its branch afresh from the task before it.

### A card that does not start

Check `npm run status`: the capacity line says whether it waits for a slot or for plan usage ([A card does not start](help/card-does-not-start.md)).

### Remote access and login

- The server's first lines say whether remote access is on and, if off, which variable is missing (`domain/remote-access.ts`).
- A 401 `Log in to use the board from here.` is a request that needs a login and has none, or an expired one: one sent to `AGENT_BOARD_REMOTE_HOST`, or any carrying `X-Forwarded-For` ([ADR 0006](adr/0006-board-forwards-api-to-server.md)). The board's pages turn it into the `/login` page.
- A 403 is the host check (`interface/http/host-check.ts`): the `Host` or `X-Forwarded-Host` is none of `localhost`, `127.0.0.1` or the remote host. A wrong `AGENT_BOARD_REMOTE_HOST`, or a board not restarted after setting it, looks like this.
- A 403 on a write that names other sites is the site check (`interface/http/site-check.ts`): a browser sent it with `Sec-Fetch-Site: cross-site` or `same-site` (another port on localhost counts), or with an `Origin` that is none of the hosts above. A test or script that copies a browser's headers trips it; leave them out. The server also reads only JSON bodies, so a form-encoded body arrives empty and gets a 400.
- Logins and wrong passwords are lines from `[Login]` in the server's output, or in the launchd log file (`~/Library/Logs/agent-board.log` in the help's example), with the `X-Forwarded-For` they came from.
- After 5 wrong passwords, logins get 429 for 1 minute, doubling up to 1 hour. The count is in memory: restarting the server clears it.
- A new hash changes the cookie's signing key, so every device is logged out.
- `tailscale serve status` shows what Tailscale forwards to which port.

### What the build folder cleanup freed

After each approve or stop at a checkpoint, a Rust project's own builds are deleted from the shared build folder and recorded as `project.build_folder_cleaned`. No event means it was skipped (a task of the project was running) or cargo could not read the repo:

```sh
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('.agent-board/board.db',{readOnly:true});for(const r of db.prepare(\"SELECT at, body FROM domain_events WHERE type='project.build_folder_cleaned' ORDER BY seq\").all()){const e=JSON.parse(r.body);console.log(r.at, e.cardId, e.files, (e.bytes/1e9).toFixed(2)+' GB', e.error ?? '')}"
```

### Bringing back a deleted branch

Every delete in the Branches table ([Cleaning up](help/cleaning-up.md)) is recorded as `project.branches_deleted` with each branch's tip:

```sh
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('.agent-board/board.db',{readOnly:true});for(const r of db.prepare(\"SELECT at, body FROM domain_events WHERE type='project.branches_deleted' ORDER BY seq\").all())for(const b of JSON.parse(r.body).branches)console.log(r.at, b.name, b.sha)"
git branch task/<taskId> <sha>    # brings that branch back where it was
```
