---
title: GitHub issues
group: Automate
order: 160
pages: schedules
---

Label an issue `agent-board` on GitHub and the board makes a Backlog card from it, in the project whose repo it is on. A project can follow a Jira project instead ([Jira](jira.md)).

## What you need

- `gh` logged in ([Connect GitHub](github.md)).
- A project whose repo's `origin` is on GitHub.

The board reads open issues with the label when it starts and every 5 minutes after.

## Which issues become cards

- Only when the person who added the `agent-board` label has write access to the repo.
- Each issue makes one card. To run an issue again, make a card by hand.
- Another label picks the chain: `agent-board:<template or agent>`, such as `agent-board:full`. Without one, the project's usual chain is used (`build` unless you change it).
- `agent-board:general` makes it a no-repo card ([General work](general-work.md)).

## While the card waits

While the card is in Backlog, its title and goal follow the issue's. Closing the issue or removing the label is noted in the card's trace; the card stays. Nothing starts until you move it to Ready, unless the project's Backlog setting ticks **Issue cards** and the issue was opened by an account with write access to the repo: then the card moves to Ready as it is made and no longer follows the issue ([Projects](projects.md)). An issue anyone else opened still waits for you, since its author can change its text up to the moment the card is made; the card's history says so.

After you approve the card, the board posts one comment on the issue with the pull request's link. It never closes or edits issues.

## On the Schedules page

Each project has an entry under **Issues**. It shows the repo, when issues were last read, and each labelled issue that made no card, with why. There you can turn the sync off for that project, pick its usual chain, or have it follow a Jira project instead. A failed comment shows there too, and is tried again each minute.
