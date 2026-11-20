---
title: The board
group: Use
order: 40
pages: board, archive
---

The **Board** lists your cards, grouped by where each one is. Chips at the top filter the list: **Needs you**, **Running**, **Queued**, **To merge**, **Done** and **All**. When any card needs you, the board opens on **Needs you**.

## Where a card can be

| Where | What it means |
| --- | --- |
| **Backlog** | Written but not asked to run. Nothing happens here |
| **Ready** | Asked to run. It starts when a slot is free and plan usage allows ([A card does not start](card-does-not-start.md)) |
| **Running** | An agent is working on one of its tasks |
| **Needs review** | It stopped for you: a question, a plan edit, a checkpoint, finished work or a failed task |
| **Done** | You approved it |

**Needs you** gathers the cards in Needs review and any running card whose task [looks stuck](watch-a-card.md). **Queued** is Backlog and Ready together.

## Edit a queued card

Until a card starts, you can change its title and goal: click **Edit** on the card's page or in the panel beside the Board, change them, and click **Save**. You can add screenshots and files to the goal as when you made the card: paste or drop them into the goal, or click **📎 Attach**. They are numbered after the card's own files, and every task gets them. A Ready card keeps its place in the queue. Its project and earlier files stay as they are, and so does its chain, except that a first task named after the card takes the new title too. The card's history says what you changed. If the card starts before you save, Save is refused and says so under the form. A card made from a GitHub issue has no Edit, since its title and goal follow the issue: edit the issue instead. Once a card is Running, its goal is what its agents were given; send it back with a comment to change course.

**To merge** holds the Done cards whose pull request is still open, so you can merge them from the board. Its chip has a dot while any card waits there. See [Pull requests and merging](pull-requests.md).

## Put cards away

- **Archive** a Done card to take it off the Board. **Archive all merged** does it for every Done card whose pull request you merged from the board. The **Archive** page lists archived cards with search, filters and **Restore**. Archiving changes nothing on GitHub.
- **Delete** a card in Backlog or Done to remove it for good, after one confirm. It cannot be restored. Its history, attachments, branches and pull request are kept. A card in Ready, Running or Needs review cannot be deleted.

## Find anything

Press **⌘K** on any page to jump to a card, project, agent, schedule or page by name, or to run a card's quick action, such as **Move to Ready**, **Approve** or **Merge PR**. With nothing typed, it shows the cards that need you.

## Notifications

The switch at the foot of the sidebar turns on browser notifications for cards that need you.

A card that comes to need you, because it waits in Needs review or looks stuck, also plays a short chime. **Sound on** below the notifications switch turns it off, and back on; the board remembers your choice. The browser stays silent until you have clicked the board once since opening it.

## Help

**Help** in the sidebar opens these articles, with a search box over all of them. Until every step is done, the [Getting started](getting-started.md) checklist sits at the top. **? Help on this page**, at the foot of the sidebar, opens the articles about the page you are on without leaving it.
