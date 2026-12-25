---
title: Cleaning up
group: Fix
order: 190
pages: projects, archive
---

The board keeps work on disk until you decide to remove it.

## What stays where

| Thing | When it goes |
| --- | --- |
| A task's copy of the repo (`<repo>-worktrees/<taskId>`) | Removed when you approve the card, stop it at a checkpoint or discard it. Other cards keep theirs |
| A task's branch (`task/<taskId>`) | Kept after approval; delete it from the Branches table |
| A task's own databases on a [service](projects.md#services): its MySQL database and user, and its Redis keys | Dropped with the task's copy of the repo: when you approve the card, stop it at a checkpoint or discard it. The next start of the board drops what is left |
| A Rust project's builds in the shared build folder (`~/.cache/cargo-target`) | Removed when you approve a card or stop it at a checkpoint, unless another task of the project is running; then at the project's next approve or stop. Downloaded crates stay built |
| A no-repo card's folder | Never removed by the board. Delete it yourself when you no longer need it |
| A card's attachments | Kept, even after you delete the card |

## Task branches

Each project on the **Projects** page has a **Branches** table of its `task/*` branches. It opens on **Safe to delete** and says why each branch is:

- **Safe to delete**: its work exists somewhere else, such as a merged pull request.
- **Check first**: its commits may be nowhere else.
- **Keep**: a worktree has it checked out, or its card is not Done.

**Select every safe one**, then **Delete**, removes them from your machine only. Nothing on GitHub changes. The table reads the remote's branches as last fetched, so run `git fetch --prune` first if you pushed or deleted branches elsewhere.

Every delete is recorded with each branch's last commit, so a deleted branch can be brought back within about two weeks, before git clears unreachable commits. `docs/playbook.md` shows how to read those commits from the board's database; then:

```sh
git branch task/<taskId> <commit>
```

## The shared build folder

Cargo builds a project's own crates again for every worktree, so each task adds a full set to `~/.cache/cargo-target`. The board deletes them after each approve, but a project with tasks always running, or cards you never approve, can still let the folder grow. It is safe to delete it by hand while no Rust task runs; the next build is only slower:

```sh
rm -rf ~/.cache/cargo-target
```

A project that ticks **Build folder per task** builds inside each worktree, so its builds go with the worktree.

## A task's databases

The card's trace shows each drop, and a failed one says why, such as a server that did not answer. A failed drop never stops an approve.

Each time the board starts, it asks every service that is running what tasks left there, and drops what belongs to a task whose worktree is gone, such as after a crash. So to clear a failed drop, start the servers and then restart the board. It drops only names of its own tasks, `task_` and 16 characters of the task's id. It leaves everything else, so another board can share the server. After you delete a board's data, its old databases are yours to drop:

```sh
/opt/homebrew/opt/mysql-client@8.4/bin/mysql -h 127.0.0.1 -u root -p -e "SHOW DATABASES LIKE 'task\_%'"
```

Then, for each one you no longer need, run ``DROP DATABASE `<name>`; DROP USER '<name>'@'%';`` in the same client.

## A worktree you never approved

Check that it holds no work first:

```sh
git rev-list --count main..task/<taskId>    # 0 means nothing would be lost
git worktree remove --force ../<repo>-worktrees/<taskId>
git branch -D task/<taskId>
```

Restart the board afterwards to drop the databases that task had.
