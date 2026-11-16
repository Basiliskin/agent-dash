---
title: Install and start
group: Set up
order: 10
---

## What you need

- **Node 24 or newer.**
- **The `claude` CLI** on your `PATH`, logged in. Agents run on your Claude plan, and the board reads your plan usage from their sessions.
- **macOS**, or another system where Claude Code's sandbox runs. Every agent runs sandboxed. Where the sandbox cannot start, the task fails; it never runs without it.

For pull requests you also need the GitHub CLI: see [Connect GitHub](github.md). For the checker agent, which looks at your app in a browser, run this once:

```sh
npx playwright install chromium
```

## Install and start

In the board's folder:

```sh
npm ci
npm run dev
```

The board opens at <http://localhost:4310>. Its server runs at <http://localhost:4311> and only accepts calls from this machine.

**Ctrl-C** stops both. Tasks that were running stop too, and pick up where they left off the next time you start the board.

If those ports are taken, pick others:

```sh
PORT=4401 BOARD_PORT=4400 npm run dev
```

Other settings, such as how many cards run at once, are listed in [Server settings](server-settings.md).

## Where the board keeps things

Everything the board records is in the `.agent-board/` folder: the cards and their history, the files you attach to cards, and the agents' working files. Delete that folder and the board starts empty.

Each task works in its own copy of your repo, in a folder beside it named `<repo>-worktrees`, on its own branch `task/<id>`. Your own checkout is never touched.
