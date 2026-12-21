---
name: runner
description: How the Agent Board starts, isolates, limits, resumes and kills headless Claude Code sessions — one per task, each in its own git worktree, or in the card's folder for general work. Use when writing or changing anything that spawns `claude`, builds its flags or settings, creates or removes worktrees, or stops a task.
---

# Runner

Every rule here was verified by the spike on 2026-11-13 (see "Spike results" in `docs/agents-board-spec.md`). Changing a flag or setting means re-checking the behaviour it guards.

## Interface

`start(task)`, `stream(task)`, `pause(task)`, `kill(task)`. Nothing else leaves the runner, so a hosted runtime can replace it. The runner turns session output into events (see the `event-log` skill); it never changes card or task state itself. It reports to the server, which issues the command.

## Workspace

- One worktree per task, outside the repo, on branch `task/<taskId>`, created from the previous task's branch. A chain's first task, and one after a fresh checkpoint, starts from the default branch fetched afresh from `origin` (`origin/<branch>`, so work merged on GitHub is in it even if the user never pulled; origin's branch as last fetched when the fetch fails), or the repo's HEAD when it has no `origin`. The branch tracks nothing.
- The task's agent works only in that worktree. On a successful finish the branch stays for review. The worktree is removed only after the card is Done or the task is cancelled.
- **General work** has no repo, worktree or branch. Every task of the card runs with `cwd` = the card's folder, `<dataDir>/work/<cardId>`, created with the card and never removed. The prompt gets a "Working without a repo" section, and the reject and resume prompts point at the folder instead of git.

## Spawn

Spawn `claude` with `cwd` = the worktree and these flags, every time:

| Flag | Why |
| --- | --- |
| `-p <prompt> --output-format stream-json --verbose` | One JSON event per line on stdout |
| `--session-id <uuid>` | The runner picks the ID up front and stores it on the task before spawning, so resume always works |
| `--permission-mode dontAsk` | Headless: anything not explicitly allowed is denied instead of waiting for a prompt |
| `--settings <per-task file>` | Sandbox and permission rules, below |
| `--setting-sources project,local` | Drops the user's own hooks, plugins and settings |
| `--strict-mcp-config --mcp-config '{"mcpServers":{}}'` | Drops the user's connected tools, such as Gmail and Atlassian. An agent whose `agent.json` names tool servers gets `<dataDir>/settings/<taskId>.mcp.json` instead, holding only those (see Tool servers) |
| `--tools <agent profile list>` | Only the built-in tools the agent's profile names |
| `--model`, `--max-turns` | From the agent's `agent.json`; its `role.md` goes into the prompt |

Environment, set by the runner and never inherited from the agent's choices:

- `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL` = the agent's identity, for example `builder <builder@agent-board.local>`. Agents try to commit as the user, sometimes with an invented email; these variables win.
- `GIT_CONFIG_GLOBAL=/dev/null`, because the sandbox blocks `~/.gitconfig`.
- `npm_config_cache` = a folder listed in the sandbox's `allowWrite`. The sandbox's own `TMPDIR` is not `os.tmpdir()`.

## Per-task settings file

```json
{
  "sandbox": {
    "enabled": true, "failIfUnavailable": true,
    "allowUnsandboxedCommands": false, "autoAllowBashIfSandboxed": true,
    "network": { "allowedDomains": ["registry.npmjs.org", "<toolchain websites>"], "allowLocalBinding": true },
    "filesystem": {
      "denyRead": ["~/"],
      "allowRead": ["<worktree>", "<repo>/.git", "<npm cache>", "<card's attachment folder>", "<toolchain read and write folders>"],
      "allowWrite": ["<repo>/.git", "<npm cache>", "<toolchain write folders>"]
    }
  },
  "permissions": {
    "allow": ["<agent profile tools, except file and read tools>", "Edit(//<worktree>/**)", "Read(//<each allowRead folder>/**)"],
    "deny": ["Bash(git push *)", "<WebFetch and WebSearch unless the profile allows them>"]
  }
}
```

The sandbox covers Bash only; Read, Write and Edit run outside it. So the profile's file tools (Edit, Write, MultiEdit, NotebookEdit) become one `Edit(//<worktree>/**)` rule, which covers them all, and `dontAsk` denies a write anywhere else. Likewise Read, Glob and Grep become one `Read(//<folder>/**)` rule for each `allowRead` folder, so they read no more than Bash may. A bare `"Write"` or `"Read"` in `allow` let those tools reach anywhere the user can. Trials on 2026-11-14 showed reads and writes outside denied, and Glob, Grep, Read, Write and Edit working inside, for general and repo work. For general work, `allowRead` and `allowWrite` hold the card's folder instead of the worktree and `<repo>/.git`, and `Write` and `Edit` join `allow` and `--tools` whatever the profile says. `<repo>/.git` must be writable, or `git commit` fails from a worktree. The card's attachment folder, `<dataDir>/attachments/<cardId>`, is in `allowRead` (so it gets a `Read` rule too) and never in `allowWrite`: agents open the user's files there and cannot change them. Agents whose profile allows the web get `WebFetch` and `WebSearch` in `allow` and `--tools`. Their Bash network stays limited to the registry. `allowLocalBinding` lets a task's tests start a server on 127.0.0.1; without it `listen` fails with `EPERM` (checked with real `claude` on 2026-11-14, after a trial card stopped on it).

## Toolchains

A toolchain is `toolchains/<name>.json`, turned on per project (`project.toolchains_set`): `read` (program folders), `write` (download caches), `websites`, `env`, `install` (`{lock, command: [program, ...args]}`) and `buildFolder` (`{variable, shared, perTask}`). `~/` is the home folder; a path that holds the home folder, or a folder above it, is refused, so a toolchain only ever opens named folders. `read` folders join `allowRead`, `write` folders join `allowRead` and `allowWrite`, `websites` join `allowedDomains`, and `env` joins the session's environment under the agent's git identity. The build folder's variable points at `shared` (added to `allowWrite`), or at `<worktree>/<perTask>` when the project builds per task. The install runs in the new worktree after the npm one, outside the sandbox, with the server's environment minus secrets plus the toolchain's `env`; a missing lock skips it, a missing program or a failure becomes a note and never stops the task. A turned-on toolchain whose file is broken or gone fails the task before its worktree is made.

Verified with real `claude` (haiku) on 2026-12-14: Rust needs `~/.cargo/bin`, `~/.cargo/config.toml`, `~/.cargo/env` and `~/.rustup` readable and the registry, git and package-cache files of `~/.cargo` writable; `~/.cargo/bin` stayed unwritable and `~/.zsh_history` unreadable. uv needs `UV_PYTHON_PREFERENCE=only-managed`, or it picks a conda Python the sandbox denies. Flutter writes into its SDK and `~/.dart-tool`, so it has no toolchain yet.

## Tool servers

A tool server is `tools/<name>.json`: `command`, `args`, `tools` (the only ones allowed) and `env` (each variable named by the server environment variable holding its value). The runner writes the task's MCP file with `{{port}}` and `{{outputDir}}` (`<dataDir>/tool-output/<taskId>`) filled in, and adds `mcp__<name>__<tool>` to `permissions.allow` for each listed tool; nothing else from the server is allowed under dontAsk.

A session, the dependency install run when its worktree is made, and the project check (`infrastructure/shell-check-runner.ts`, `sh -c` in its own process group, stopped with all it started when it ends or times out) get the server's environment minus every variable a tool server file (`env`, `headers`, `basicAuth`) or webhook file (`secretEnv`) names, read afresh each time (`infrastructure/secret-variables.ts`). The board's env file (`~/.config/agent-board/env`) is never in that environment at all: only the board's settings and catalogs read it.

- The MCP server runs outside the sandbox, as a child of `claude`. Treat a tool server as trusted code and keep tools that run arbitrary code (Playwright's `browser_run_code_unsafe`) out of its `tools`.
- Playwright's `--allowed-origins` keeps the browser on the task's port, but it is not a security boundary and does not cover redirects.
- A task whose servers use `{{port}}` gets a free port, kept in `<dataDir>/ports/<taskId>` across resumes, and named in its prompt. An app the agent starts there outlives the session and the sandbox will not let the agent kill it, so when the session ends (exit, kill, pause) the runner stops every process listening on that port.

## Stop, resume, restart

- **Kill:** send SIGTERM to the session's whole process group (spawn with `detached: true` and kill `-pid`), because agents start servers and watchers of their own. Exit code 143 means it was killed.
- **Leftovers:** the group alone is not enough. Claude Code runs each Bash command in a process group of its own (seen on 2026-12-21: the Bash tool's shell led its own group, not `claude`'s), so an emulator or server an agent starts there survives the session, reparented to `launchd`. On 2026-12-21, 72 Firebase emulator processes left by escape-room tasks held the emulator ports and failed the next project check. So the runner puts `AGENT_BOARD_SESSION=<taskId>/<uuid>` in each session's environment, new for every spawn so a resumed session is never caught, and when a session ends, however it ends, stops every process whose environment carries it (`infrastructure/task-processes.ts`, found with `ps axeww`): SIGTERM, then SIGKILL 5 seconds later for any still there.
- **End at the result:** the session's first `result` line ends it. `claude -p` stays alive while a background task the agent started (`run_in_background`, such as a server it restarted) is running, and starts a new turn on each of that task's notifications, printing another `init` and `result`. Seen with real `claude` on 2026-11-15: a checker finished at its `result`, then sat until its time limit and its last `result` became a one-line note. So the runner reports no line after the first `result`, and if the process is still running 5 seconds later (`afterResultMs`), kills its group and reports exit code 0. The cost of any later turn is not counted. So every prompt, first, send-back, fix and resume, tells the agent to run each command whose result it needs in the foreground: on 2026-12-14 a guardrails auditor left `cargo test` in the background, ended its turn to wait, and failed with no handoff note.
- **Resume:** `claude -p <note> --resume <sessionId>` with the same flags and settings. A cut-off tool call is not re-run, so the note says: "You were interrupted. Check git status and the files you already wrote, then continue the original task."
- **Fresh send-back:** a send-back to a `done` task starts a new `--session-id` session, with no worktree setup, when tasks ran after it, its session was already sent back 2 times, or its last run cost $3 or more (`domain/send-back-session.ts`). Its prompt is the task's usual first prompt plus a brief: the last handoff note, its commits on the branch and the send-back comment. A fresh session whose `claude` never printed `init` is started fresh again, never resumed. Branch names read from the repo go to git after `--end-of-options`.
- **Server restart:** every task still `running` becomes `interrupted` and is resumed once. A second failure makes it `failed` (see the `task-model` skill).

## Lesson drafting

A lesson is drafted by a separate one-turn `claude` call, not a task session: no worktree, no slot, no session line, so its cost never counts toward the card. `ClaudeLessonDrafter` runs `claude -p <prompt> --output-format json --model haiku --max-turns 1 --tools "" --permission-mode dontAsk --setting-sources project,local --strict-mcp-config --mcp-config '{"mcpServers":{}}' --no-session-persistence` in an empty `<dataDir>/lesson-drafts` folder, with a 2-minute timeout. The output is one JSON document whose `result` holds the answer tags and `total_cost_usd` the cost. Verified with real `claude` on 2026-11-13: about 6 seconds and under $0.002 a draft. A full trial on 2026-11-14 (accept, then a new card) showed a comment mixing a habit and a card-only fix becoming one added line for the habit only, a card-only comment becoming "no change", and the next task following the accepted line. The fake `claude` answers any call with `--no-session-persistence` from `FAKE_CLAUDE_DRAFT_FIXTURE`.

## Limits

- A turn limit (`--max-turns`) and a time limit (a runner timer, then kill) per task, from the agent's `agent.json` (`maxTurns`, `timeLimitMinutes`). A `result` with subtype `error_max_turns` fails the task with `turn_limit`; the timer fails it with `time_limit`.
- A concurrency cap (default 3, `AGENT_BOARD_MAX_RUNNING`). The server also holds new starts while `five_hour` utilisation from the latest `rate_limit_event` is at or above its hold (default 0.8, `AGENT_BOARD_USAGE_HOLD`) and its `resetsAt` has not passed.
- A cost limit per card (default $5, `AGENT_BOARD_CARD_COST_LIMIT_USD`), over the `total_cost_usd` of every session's `result`, reruns included. `claude` reports cost only when a session ends, so it is checked then: work that ends with the card over the limit fails with `cost_limit`. A session that is paused, killed or timed out prints no `result`, so its cost is not counted.
