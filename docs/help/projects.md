---
title: Projects
group: Set up
order: 30
pages: projects
---

A **project** is a repo on your machine that cards work in. It has a name and a description, and agents are told the description.

## Add one

The board makes the first project the first time it starts, from the board's own repo, or from the folder `AGENT_BOARD_REPO` names ([Server settings](server-settings.md)). Add more on the **Projects** page with **+ New project**.

When you make a card, you pick its project.

## Show one project

The sidebar lists **All projects** and each project, with its colour and how many cards it has on the Board. Click a project to see only its cards on the **Board**, **Archive**, **Fleet**, **Stats** and **Schedules**. The pick stays as you move between those pages, and a **Showing only** strip on top of each one says which project it is; **Show all** there, or **All projects** in the sidebar, shows everything again. The **Projects** page and a card's own page always show everything.

On the **Fleet**, slots are shared by every project, so the running count still counts other projects' tasks and says how many of them are running. On **Stats**, clicking a project's row picks it in the sidebar too. A schedule or webhook whose file names no project shows only under **All projects**.

## Colours

Each project has a colour. Its cards on the Board take a light tint of it with a pill of the project's name, and the same pill marks its cards on the Archive and its schedules and webhooks. Until you pick one, the board works a colour out from the project, so two projects can end up with the same one. To pick another, open the project on the **Projects** page and click a colour under **Colour**; **Auto** goes back to the worked-out one.

Projects are archived, never deleted, so the cards that worked in them keep their history.

## Tool servers for one project

Some tool servers are meant for one project only, such as a database. Those are off until you tick them on in the project's **Tool servers** section. Every other tool server is on for every card whose agent uses it. See [Agents and templates](agents.md).

## Branches

Each project's **Branches** table lists the branches tasks left behind and lets you delete the safe ones. See [Cleaning up](cleaning-up.md).
