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
| **new starts wait until plan usage resets** | Your five-hour plan usage is at or above the hold, 80% by default | It starts by itself once the five-hour window resets. The board checks once a minute |

A card can also wait for its project: the **Fleet**'s **Up next from Ready** says "waits for its project’s limit", and the card on the **Board** shows **Project at limit**, when its project already has as many cards in Running or Needs review as its **Working cards** limit. It starts once one of them leaves Needs review for Done; a card waiting there for you holds its place until you decide it. Change or clear the limit on the **Projects** page ([Projects](projects.md)).

A card you answered, sent back or passed at a checkpoint waits the same way when no slot is free. It shows under **Paused** on the **Fleet**, resuming when a slot frees, and starts ahead of the cards in Ready.

A card from To merge whose **Update from main** hits conflicts does not wait. If every slot is taken, the board pauses the running card least far through its chain to make room (its trace says "Paused to give its slot to a conflict task from To merge"). That card shows under **Paused** as resuming when a slot frees, and it goes on first once one does: before any held card and before the cards in Ready. Only while plan usage holds new starts, or every running card is itself resolving conflicts, does the conflict task wait like any other.

A card in **Backlog** never starts by itself. Open it and click **Move to Ready**. There are two exceptions: a card made from a ticket list that waits for other cards, which the board moves to Ready once they are merged ([Spec to cards](spec-to-cards.md)); and a new card of a kind its project's Backlog setting ticks, which never waits in Backlog at all ([Projects](projects.md)).

A card that started but failed while its task was being set up shows "Could not start the task" on the card. See [A task failed](task-failed.md).

When its project ticks a service, the message names the service, such as `The service mysql (services/mysql.json) does not answer on 127.0.0.1:3306`. Start the servers ([Projects](projects.md#services)), then send the task back.
