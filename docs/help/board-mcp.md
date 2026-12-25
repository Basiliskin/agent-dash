---
title: Use the board from Claude
group: Automate
order: 155
---

The **Board MCP** lets Claude Code or the Claude desktop app on this Mac use the board for you: "make a card for the login bug with the build template and start it", "what needs me?", "send card 3d9b back with the reviewer's findings". It talks only to the running board, so the board must be running ([Install](install.md)).

## Add it

`npm run dev` builds it. Then add it to Claude Code once, with the full path to this repo:

```sh
claude mcp add agent-board -- node /path/to/agent-board/apps/mcp/dist/src/main.js
```

For the Claude desktop app, add the same command under `mcpServers` in its settings file. When the board's server is not on port 4311, set `AGENT_BOARD_URL`, such as `-e AGENT_BOARD_URL=http://localhost:4401` before `--`.

## What it can do

| Tool | What it does |
| --- | --- |
| `list_cards`, `needs_you` | Every card with its column; the cards waiting on you, with why |
| `show_card` | One card: goal, tasks, last handoff note and, when it waits on you, why and what answers it |
| `list_choices` | The projects, templates and agents a new card can use |
| `add_project` | Adds a project from a repo folder on this Mac, as **+ New project** does |
| `create_card` | Makes a card with a template, one agent or a chain of tasks, in a project named by name, and moves it to Ready if you ask. A project whose Backlog setting ticks **Cards you add** moves it there anyway ([Projects](projects.md)) |
| `move_to_ready` | Starts a Backlog card when a slot is free |
| `approve`, `send_back`, `answer_questions`, `ask_to_fix`, `stop_at_checkpoint` | The answers the card's own buttons give in Needs review. A card that made no changes can only be finished on the board |

A card is named by its id or the start of it, as `list_cards` shows it. Each action is the same server command the board's buttons send, so it records the same events and the board refuses the same things, such as sending back a card over its cost limit. Claude sees the refusal and the reason.

It never merges a pull request, deletes or archives a card, changes or archives a project, or changes settings: do those on the board.

## Only on this Mac

Claude starts the Board MCP on this machine, and it calls the board at `localhost`. Nothing outside this Mac can reach it.
