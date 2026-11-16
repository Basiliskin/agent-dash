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
| A task's copy of the repo (`<repo>-worktrees/<taskId>`) | Removed when you approve the card. Cards you never approve keep theirs |
| A task's branch (`task/<taskId>`) | Kept after approval; delete it from the Branches table |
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

## A worktree you never approved

Check that it holds no work first:

```sh
git rev-list --count main..task/<taskId>    # 0 means nothing would be lost
git worktree remove --force ../<repo>-worktrees/<taskId>
git branch -D task/<taskId>
```
