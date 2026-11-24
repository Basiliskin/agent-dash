---
title: Stats
group: Use
order: 65
pages: stats
---

The **Stats** page shows how each project went over the last **7 days**, **30 days** or **90 days**: what got done, what it cost, and where cards needed rework. Pick the period at the top. The numbers come from what the board already records, so there is nothing to set up.

## Compare projects

The table has a row per project, with **All projects** on top. All projects also counts cards that are in no project. Click a column's name to sort by it, highest first. Click a project's name to show its details below the table; that also picks the project in the sidebar, so the other pages show only it too ([Projects](projects.md)). Click **All projects** to go back.

| Column | What it counts |
| --- | --- |
| **Done** | Cards that reached Done in the period, counted once even if they reached it again |
| **Spend** | What the sessions that ended in the period cost |
| **Per done card** | What a card done in the period cost on average, counting all its sessions, including those before the period |
| **Ready → Done** | The median time from **Move to Ready** to Done, so time a card waited in Backlog does not count |
| **First try** | The share of done cards that reached Done without a send-back |
| **Task failures** | The share of task runs that failed or were killed, out of those that ended in the period |
| **Open** | Cards on the Board now that are not Done, whatever the period |

A dash means there was nothing to count, such as no card done in the period. Costs are Claude Code's estimates, as on the rest of the board. Archived and deleted cards still count, since their work happened. An archived project shows only if something happened in it during the period.

## Flow and spend

Below the table are details for the project you clicked, or for all of them:

- **How far cards made in the period got**: how many were made, started, reached review, reached Done, and had their pull request merged from the board, up to now.
- **Send-backs per done card**: how many done cards needed no send-back, one, two, or three or more. Under it is what **rework** cost. Rework is any session that ran again after a send-back, plus any session from a run that failed.
- **Spend by agent over time**: the period in equal steps, with a coloured bar for each agent's spend in each step.
- **By agent**: each agent's sessions, spend and failed runs, and its median session length and turns.
- **Most expensive done cards**: the five cards done in the period that cost the most in all. Click one to open it.

For what is running right now, see the **Fleet** ([Watch a card run](watch-a-card.md)). For one agent's record over all time, see the **Agents** page ([Agents and templates](agents.md)).
