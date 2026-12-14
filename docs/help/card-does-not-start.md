---
title: A card does not start
group: Fix
order: 170
pages: board, fleet
---

A card in **Ready** starts by itself as soon as it can. Look at the foot of the sidebar:

| It says | Why it waits | What happens |
| --- | --- | --- |
| **Running 3 of 3** | Every slot is taken | It starts when a running card stops for you or finishes. Change the number of slots with `AGENT_BOARD_MAX_RUNNING` ([Server settings](server-settings.md)) |
| **Project busy** on the card | Its project runs one card at a time, and another of its cards is running | It starts when that card stops. Other projects' cards behind it take free slots meanwhile ([Projects](projects.md)) |
| **new starts wait until plan usage resets** | Your five-hour plan usage is at or above the hold, 80% by default | It starts by itself once the five-hour window resets. The board checks once a minute |

A card you answered, sent back or passed at a checkpoint waits the same way when no slot is free, or while its one-card-at-a-time project is busy. It shows under **Paused** on the **Fleet**, resuming when a slot frees, and starts ahead of the cards in Ready.

A card from To merge whose **Update from main** hits conflicts does not wait. If every slot is taken, the board pauses the running card least far through its chain to make room (its trace says "Paused to give its slot to a conflict task from To merge"). That card shows under **Paused** as resuming when a slot frees, and it goes on first once one does: before any held card and before the cards in Ready. Only while plan usage holds new starts, every running card is itself resolving conflicts, or another card of its one-card-at-a-time project is running, does the conflict task wait like any other.

A card in **Backlog** never starts by itself. Open it and click **Move to Ready**. The one exception is a card made from a ticket list that waits for other cards: the board moves it to Ready once they are merged ([Spec to cards](spec-to-cards.md)).

A card that started but failed while its task was being set up shows "Could not start the task" on the card. See [A task failed](task-failed.md).
