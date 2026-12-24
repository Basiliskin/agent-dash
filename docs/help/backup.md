---
title: Move the board to another Mac
group: Set up
order: 37
pages: settings
---

A backup is one file holding this board's settings, which you restore on the board of another Mac. It is not the board itself: cards and their history stay where they are. Agents, templates, tool servers, toolchains and services live in the board's repo, so they move with `git push` and a clone, not in a backup.

## Make a backup

On the **Settings** page, under **Backup and restore**, tick what goes in:

| Part | What it holds |
| --- | --- |
| Auto and limits | The Auto switch, the default limits and each agent's limits |
| Projects | Each active project with its description, colour, toolchains, services, tool servers, review steps and issue tracker, and the folder it is in on this Mac. Archived projects stay out |
| Schedules | Every schedule file that can be read |
| Webhooks | Every webhook file that can be read, and which variable holds its secret when the board does not keep it |
| Secrets | The webhook secrets the board keeps, and every line of the env file (`~/.config/agent-board/env`): your password hash, tokens such as `JIRA_API_TOKEN`, and the remote host |

Secrets are off unless you tick them. Then type a passphrase of at least 10 characters: the secrets are locked with it, and only that passphrase opens them again. Keep it somewhere other than the file. Without secrets the file holds no passwords or tokens.

Press **Download backup**. The file downloads as `agent-board-backup-<day>.json`.

Secrets go into a backup, and come out of one, only on the Mac the board runs on: a phone using the board through [remote access](phone.md) can back up and restore everything else.

## Restore it

On the other Mac, clone the board's repo and your projects' repos first, start the board, then on the **Settings** page press **Restore from a file…** and pick the backup.

The board compares the file with itself by name and lists each thing it holds:

- **Same**: nothing to do.
- **Add**: only the backup has it. Ticked unless it is a project whose folder is not on this Mac.
- **Keep this Mac's** or **Take the backup's**: both have it, and they differ. The backup's is picked, except for secrets, where this Mac's is.

A backup made before the board had services leaves each project's services here as they are.

Nothing on this board is ever deleted, and each Mac keeps its own folders. A project only the backup has needs its folder on this Mac: the board looks at the path it had, then for a folder of the same name beside your other projects, and fills it in when it finds a git repo there (**folder found** or **found by its name**). Check it, or type the right one. A project marked **not on this Mac** cannot be added until you clone it and give its folder.

If the backup holds secrets, type its passphrase and press **Show its secrets** to list them too. Each is shown by name only, never its value. Think twice before taking `AGENT_BOARD_REMOTE_HOST` from another Mac: it is that Mac's name on your network.

Press **Restore**. Each item is restored as if you had made the change on its own page, and checked the same way, so one the board refuses (an agent that is not here, a folder that is not a repo) is listed under **Not restored** with why, and the rest still come back.

## Afterwards

**Left for you** lists what the board cannot do itself:

- A webhook new on this board gets a new secret unless its secret came back with the backup's secrets: give its sender the new one, shown on the **Schedules** page. So does a webhook whose secret was in a variable here, when you take the backup's and the backup's keeps its secret on the board.
- A restored env file is read when the board starts: restart it.
- A webhook whose secret is in a variable that is not set here says so: set it in the env file, then restart.

The board records each backup and restore in its history, with what went in or came back, by name only.
