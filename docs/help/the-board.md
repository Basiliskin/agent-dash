---
title: The board
group: Use
order: 40
pages: board, archive
---

The **Board** lists your cards, grouped by where each one is. Chips at the top filter the list: **Needs you**, **Running**, **Queued**, **To merge**, **Done** and **All**. When any card needs you, the board opens on **Needs you**. Each chip is a link, so you can bookmark a filter or open it in a new tab. On a phone the chips are tabs, and a card opens over the whole screen; see [Use the board from your phone](phone.md).

A card in a project is tinted with the project's colour and shows its name in a pill. Click a project in the sidebar to see only its cards, here and on the other pages; see [Projects](projects.md).

## Where a card can be

| Where | What it means |
| --- | --- |
| **Backlog** | Written but not asked to run. Nothing happens here, unless its project starts that kind of card at once ([Projects](projects.md)) |
| **Ready** | Asked to run. It starts when a slot is free and plan usage allows ([A card does not start](card-does-not-start.md)) |
| **Running** | An agent is working on one of its tasks |
| **Needs review** | It stopped for you: a question, a plan edit, a checkpoint, finished work or a failed task |
| **Done** | You approved it |

**Needs you** gathers the cards in Needs review and any running card whose task [looks stuck](watch-a-card.md). **Queued** is Backlog and Ready together.

The **Running** heading has its own switch: **All**, **Running** or **Paused**, each with its count. **Running** keeps the cards whose agent is at work, a stuck one included. **Paused** keeps the cards you paused and those waiting for a free slot to start again. The switch works under any chip that shows the Running heading, and the other headings stay as they are.

## Edit a card

Until a card starts, you can change its title and goal: click **Edit** on the card's page or in the panel beside the Board, change them, and click **Save**. You can add screenshots and files to the goal as when you made the card: paste or drop them into the goal, or click **📎 Attach**. They are numbered after the card's own files, and every task gets them. A Ready card keeps its place in the queue. Its project and earlier files stay as they are, and a first task named after the card takes the new title too. If the card starts before you save, Save is refused and says so under the form. A card made from a GitHub issue keeps the title and goal of its issue: edit the issue instead. Once a card is Running, its goal is what its agents were given; send it back with a comment to change course.

The same form edits the card's chain: the tasks that have not started yet. You can do this before the card starts, while it runs, and while it waits for you in Needs review, until it is Done:

- **Move a task:** drag it onto a **+**, or use **‹** and **›**. On a phone the tasks run down the screen and **↑** and **↓** move one.
- **Add an agent:** click the **+** where it should go and pick the agent. Its task gets the title the templates give that agent, such as "Check it in a browser". An architect, prototyper or inventor gets **stop after** turned on, unless it is last.
- **Give a task another agent:** click the agent's name and pick another one; the task you're changing is outlined while you pick. The task takes that agent's usual title, and its **stop after** is on only if the new agent stops by default.
- **Remove a task:** click **✕**. A task that ran before you sent the card back stays in the list as cancelled, so its earlier run still shows on the card.
- **Stop after:** when it's on, the button is filled in, and the card stops for you after that task, as at a [checkpoint](needs-you.md). The next task starts fresh, except after an architect or inventor turned on for you: they change no code, so the next task carries on from the work before them. The last task never has one, since the card stops there anyway.

Tasks that have started, finished or been cancelled are greyed out and stay where they are, and nothing can go before them. The card must keep at least one task that has not started. Below the chain, a line says which template it matches, if any. While an agent's plan edits wait for you, the chain can't be edited: approve them or send the card back first. If a task you moved, removed, swapped, retitled or gave a stop starts while the form is open, Save is refused, so your change to it is never lost without notice: close the form and open it again. The card's history records each chain edit.

**To merge** holds the Done cards whose pull request is still open, so you can merge them from the board. Its chip has a dot while any card waits there. See [Pull requests and merging](pull-requests.md).

## Put cards away

- **Archive** a Done card to take it off the Board. **Archive all merged** does it for every Done card whose pull request you merged from the board. The **Archive** page lists archived cards with search, filters and **Restore**. Archiving changes nothing on GitHub.
- **Delete** a card in Backlog or Done to remove it for good, after one confirm. It cannot be restored. Its history, attachments, branches and pull request are kept. A card in Ready, Running or Needs review cannot be deleted.
- **Discard** a card in Needs review whose task failed, when you have given up on it, after one confirm. Nothing more runs and nothing is pushed; it moves to Done marked **Discarded**, from where you archive or delete it. See [A task failed](task-failed.md).

## Find anything

Press **⌘K** on any page to jump to a card, project, agent, schedule or page by name, or to run a card's quick action, such as **Move to Ready**, **Approve** or **Merge PR**. With nothing typed, it shows the cards that need you.

## Notifications

The switch at the foot of the sidebar turns on browser notifications for cards that need you.

A card that comes to need you, because it waits in Needs review or looks stuck, also plays a short chime. **Sound on** below the notifications switch turns it off, and back on; the board remembers your choice. The browser stays silent until you have clicked the board once since opening it.

## Help

**Help** in the sidebar opens these articles, with a search box over all of them. Until every step is done, the [Getting started](getting-started.md) checklist sits at the top. **? Help on this page**, at the foot of the sidebar, opens the articles about the page you are on without leaving it.
