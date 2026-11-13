# Server settings

The server reads these environment variables in `src/infrastructure/config.ts`. "Repo root" means the root of this repository.

| Variable | Default | What it is for |
| --- | --- | --- |
| `PORT` | `3001` | Port the server listens on. |
| `BOARD_ORIGIN` | `http://localhost:3000` | The board's address, allowed to call the server from the browser. |
| `AGENT_BOARD_DATA_DIR` | `<repo root>/.agent-board` | Folder for per-task settings files and the agents' npm cache and config folder. |
| `AGENT_BOARD_DB` | `<data dir>/board.db` | Path to the SQLite database. |
| `AGENT_BOARD_AGENTS_DIR` | `<repo root>/agents` | Folder the agents are read from. |
| `CLAUDE_BIN` | `claude` | The `claude` CLI the runner spawns. |
| `GH_BIN` | `gh` | The GitHub CLI, which opens the pull request when a card is approved. |
| `AGENT_BOARD_REPO` | `<repo root>` | The repo a new card works on when none is given. |

In tests, `GH_BIN` and `CLAUDE_BIN` point at fakes: `src/test-support/fake-gh.mjs` and `src/test-support/fake-claude.mjs`.
