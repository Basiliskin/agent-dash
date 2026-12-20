---
title: Limits and cost
group: Use
order: 110
pages: settings, fleet
---

Agents run on your Claude plan. Limits keep one card from using too much of it.

## The limits

| Limit | What it caps | When it trips |
| --- | --- | --- |
| **Card budget** | What all of a card's sessions may cost, reruns included | The task fails with `cost_limit` |
| **Task cost limit** | What one run of a task may cost, from its start or a send-back. None unless you set one | The task fails with `task_cost_limit` |
| **Turns** | How many turns a task may take | The task fails with `turn_limit` |
| **Time** | How many minutes a task may run, from when its session starts | The task fails with `time_limit` |

Set the defaults under **Default limits** on the **Settings** page, and each agent's own under **Agents** there. An agent's own limits there win over its files, which win over the defaults. Time and cost changes reach running tasks at once; a turn limit applies from a task's next start.

A card past its budget shows **Raise limit** in its review panel. It gives that card its own, higher budget, and you can send the task back.

## How many run at once

Three cards run at once by default; the others wait in Ready. A card you send back, answer or pass at a checkpoint waits for a slot too, ahead of Ready. A conflict task from **Update from main** does not wait: it pauses the running card least far through its chain, which resumes first once a slot frees ([A card does not start](card-does-not-start.md)). New starts also wait while your five-hour plan usage is at 80% or more. The foot of the sidebar shows how many run, for example "Running 2 of 3", and says when plan usage holds new starts. A project can also limit how many of its own cards are working at once, in Running or Needs review ([Projects](projects.md)). To change these, see [Server settings](server-settings.md).

## Plan usage

The strip on top of every page shows your plan usage, as the agents' sessions last reported it:

| Meter | What it shows |
| --- | --- |
| **Session** | The five-hour window: how much is used, when it resets, and the dotted line at the hold, where new starts wait |
| **Weekly** | The seven-day window: how much is used and when it resets. It does not hold new starts |

The dark tick on each bar is where usage would be if it were spread evenly over the window. Past it, the words say **ahead of pace**. A meter turns amber when its window is 70% used or far ahead of pace, and red at the hold. While new starts wait, the whole strip turns amber. A meter shows once a session has reported its window, so after an update the Weekly meter appears with the next session.

## What a card cost

The card's **Timeline** shows the turns, time and cost of each run, and **Every event** under it those of each session. A task's **Session** tab lists its sessions, each with its turns and cost, when it has more than one. The **Fleet** shows what each running task has cost so far.

A send-back that goes on in the task's own session re-reads the whole session so far, so it costs more each time. A send-back on findings, or to a session that was already sent back twice or whose last run cost $3.00 or more, starts a fresh session instead and costs about as much as its own work ([When a card needs you](needs-you.md)).

A [failure analysis](task-failed.md) and a send-back draft cost a little too, outside the card's budget. A failure analysis's cost shows on the failed card.
