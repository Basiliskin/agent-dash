---
title: Your first card
group: Use
order: 50
pages: board
---

A **card** is one piece of work you ask for. Its **chain** is the agents that work on it, one **task** each, in order.

## Make it

1. On the **Board**, click **New card**.
2. Give it a title and a goal. Write the goal as you would to a colleague: what you want and how you will know it is right. Paste or drop screenshots and files into it; every task in the card can read them.
3. Pick where it works:
   - **Repo**: in a project's repo, on its own branch. The result is a change to the code.
   - **No repo**: in a folder of its own. The result is files and a report. See [General work](general-work.md).
4. Pick its chain: a template, such as investigator → planner → builder → reviewer, or **One agent alone**. Hover a template to see what it is for.
5. Click **Add to Backlog**.

## Start it

Open the card and click **Move to Ready**. It starts as soon as a slot is free. From there it runs by itself until it needs you.

A first card that changes no code, such as "List the npm scripts and what each does", is a cheap way to see the whole flow.

## Templates

| Template | Chain | For |
| --- | --- | --- |
| build | builder → reviewer | Work that is already clear |
| build-check | builder → checker → reviewer | Changes to pages people look at |
| full | investigator → planner → builder → reviewer | Work that needs understanding first |
| grill-build | griller → planner → builder → reviewer | A goal that is still vague |
| prototype | prototyper (checkpoint) → builder → reviewer | Work whose shape is not clear yet |
| spec-tickets | griller → spec-writer → ticket-writer | A feature too big for one card: it ends by making one card per ticket. See [Spec to cards](spec-to-cards.md) |

You can add your own; see [Agents and templates](agents.md).
