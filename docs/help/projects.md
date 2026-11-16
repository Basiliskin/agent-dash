---
title: Projects
group: Set up
order: 30
pages: projects
---

A **project** is a repo on your machine that cards work in. It has a name and a description, and agents are told the description.

## Add one

The board makes the first project the first time it starts, from the board's own repo, or from the folder `AGENT_BOARD_REPO` names ([Server settings](server-settings.md)). Add more on the **Projects** page with **+ New project**.

When you make a card, you pick its project. On the **Board**, the **Project** picker in the sidebar shows every project's cards, or one project's.

Projects are archived, never deleted, so the cards that worked in them keep their history.

## Tool servers for one project

Some tool servers are meant for one project only, such as a database. Those are off until you tick them on in the project's **Tool servers** section. Every other tool server is on for every card whose agent uses it. See [Agents and templates](agents.md).

## Branches

Each project's **Branches** table lists the branches tasks left behind and lets you delete the safe ones. See [Cleaning up](cleaning-up.md).
