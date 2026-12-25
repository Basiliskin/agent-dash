---
title: Server settings
group: Reference
order: 200
pages: settings
---

Most settings are on the **Settings** page. A few are set when you start the board, as environment variables before `npm run dev` or `npm run serve`:

```sh
AGENT_BOARD_MAX_RUNNING=5 npm run dev
```

Or keep them in the board's env file, `~/.config/agent-board/env`, one `NAME=value` per line, read each time the board starts. A variable set when you start the board wins over the file. `AGENT_BOARD_ENV_FILE` points the board at another file. A [backup](backup.md) with its secrets ticked carries the env file to another Mac.

Keep secrets, such as `JIRA_API_TOKEN` or a webhook's `secretEnv`, in the env file. It is read by the board alone and sits outside your repos, so it is never copied into a task's folder. Agents, and the dependency installs run for them, get the variables the board was started with, except each one a tool server, webhook or service file names as holding a secret. Any other secret set that way can be read by any agent.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT`, `BOARD_PORT` | 4311, 4310 | The server's and the board's ports |
| `AGENT_BOARD_REPO` | the board's repo | The first project's folder, used when the board first starts. New cards with no project picked work here |
| `AGENT_BOARD_MAX_RUNNING` | 3 | Cards running at once; the rest wait in Ready |
| `AGENT_BOARD_USAGE_HOLD` | 0.8 | New starts wait while five-hour plan usage is at or above this share |
| `AGENT_BOARD_CARD_COST_LIMIT_USD` | 5 | The card budget until you set one on the Settings page |
| `AGENT_BOARD_MAX_TURNS` | 80 | The turn limit until you set one on the Settings page |
| `AGENT_BOARD_TIME_LIMIT_MINUTES` | 45 | The time limit until you set one on the Settings page |
| `AGENT_BOARD_STUCK_QUIET_MINUTES` | 5 | A running task looks stuck after this long without output |
| `AGENT_BOARD_STUCK_REPEATS` | 5 | A running task looks stuck after this many identical tool calls in a row |
| `AGENT_BOARD_ISSUE_SYNC_MINUTES` | 5 | How often GitHub and Jira issues are read; 0 turns it off |
| `JIRA_EMAIL`, `JIRA_API_TOKEN` | none | Your Atlassian account's email and API token, named by `tools/atlassian.json` ([Jira](jira.md)). Keep them in the env file |
| `AGENT_BOARD_MYSQL_ADMIN_PASSWORD` | none | The admin password of the MySQL server in `services/compose.yml`, named by `services/mysql.json` ([Services](projects.md)). Letters and digits only. Keep it in the env file |
| `AGENT_BOARD_ENV_FILE` | `~/.config/agent-board/env` | The board's env file. The default may be missing; a file named here must be there |
| `AGENT_BOARD_REMOTE_HOST` | none | The name other devices open the board by, such as `my-mac.example-tailnet.ts.net`. Requests for it need a login. Remote access is on only with the password hash set too ([Use the board from your phone](phone.md)) |
| `AGENT_BOARD_PASSWORD_HASH` | none | The login password's hash, printed by `npm run board:password`. Keep it in the env file. Agents and the installs run for them never get it |
| `AGENT_BOARD_DATA_DIR` | `.agent-board/` | Where the board keeps its data |
| `AGENT_BOARD_AGENTS_DIR` | `agents/` | Where agents are read from |
| `AGENT_BOARD_TEMPLATES_DIR` | `templates/` | Where templates are read from |
| `AGENT_BOARD_SCHEDULES_DIR` | `schedules/` | Where schedules are read from |
| `AGENT_BOARD_WEBHOOKS_DIR` | `webhooks/` | Where webhooks are read from |
| `AGENT_BOARD_ROUTINES_DIR` | `routines/` | Where routines are read from |
| `AGENT_BOARD_TOOLS_DIR` | `tools/` | Where tool servers are read from. A variable a tool server's file names must be set here too, or the board shows a problem with that tool server |
| `AGENT_BOARD_TOOLCHAINS_DIR` | `toolchains/` | Where toolchains are read from |
| `AGENT_BOARD_SERVICES_DIR` | `services/` | Where services are read from |
| `AGENT_BOARD_HELP_DIR` | `docs/help/` | Where these help articles are read from |
| `CLAUDE_BIN`, `GH_BIN` | `claude`, `gh` | The CLIs the board calls |
