---
title: Install and start
group: Set up
order: 10
---

## What you need

- **Node 24 or newer.**
- **The `claude` CLI** on your `PATH`, logged in. Agents run on your Claude plan, and the board reads your plan usage from their sessions.
- **macOS**, or another system where Claude Code's sandbox runs. Every agent runs sandboxed. Where the sandbox cannot start, the task fails; it never runs without it.

For pull requests you also need the GitHub CLI: see [Connect GitHub](github.md). The checker and design reviewer look at your app in a browser. Install it once, in the board's folder:

```sh
npx playwright install chromium
```

Until it is installed, the **Agents** page lists the `playwright` tool server with this command as its problem, and a checker or design reviewer task stops before its session starts. If the browser still fails once the session runs, the checker finds out with its first step and ends at once, with the browser's error under **Left** in its handoff note.

## Install and start

In the board's folder:

```sh
npm ci
npm run dev
```

The board opens at <http://localhost:4310>. Its pages reach the server, at <http://localhost:4311>, through the board's own address. Both answer only this machine. To use the board from your phone too, see [Use the board from your phone](phone.md).

**Ctrl-C** stops both. Tasks that were running stop too, and pick up where they left off the next time you start the board.

If those ports are taken, pick others:

```sh
PORT=4401 BOARD_PORT=4400 npm run dev
```

For a board that stays up, run `npm run serve` instead: it builds the board first and does not rebuild it as its code changes. Use it too for the board from your phone: `npm run dev` works only on this machine. [Use the board from your phone](phone.md) shows how to start it at login.

Other settings, such as how many cards run at once, are listed in [Server settings](server-settings.md).

## Where the board keeps things

Everything the board records is in the `.agent-board/` folder: the cards and their history, the files you attach to cards, and the agents' working files. Delete that folder and the board starts empty.

Each task works in its own copy of your repo, in a folder beside it named `<repo>-worktrees`, on its own branch `task/<id>`. Your own checkout is never touched.

Before the agent starts, the board gets that copy ready to run:

- Your repo's `.env` files that git ignores, such as `.env` or `packages/web/.env.local`, are copied to the same place in it. Files under `node_modules` are not. Because git ignores them, they are never committed from it. Agents can read them there.
- Dependencies are installed with the package manager your lock file names: `npm ci` for `package-lock.json`, `pnpm install` for `pnpm-lock.yaml`, `bun install` for `bun.lock`, `yarn install` for `yarn.lock`. If that package manager is not installed, nothing is installed and the agent says so in its handoff note.
