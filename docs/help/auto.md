---
title: Auto
group: Use
order: 100
pages: settings, board
---

**Auto** lets the board send the reply you would at a stop that has an obvious one, so a card with nothing to decide does not sit waiting for you. It is on by default.

## What it answers

- Questions: it sends the recommended answers.
- Plan edits: it applies them, unless one cancels a task.
- A failed task: it sends it back with the suggested comment, twice at most per task.
- Blocking findings: it sends the work back with the findings, twice at most for the same review, then leaves the card to you. Findings from a task that nothing ran before, such as a product reviewer first in its chain, are always left to you, unless they are that task's own failed [project check](projects.md#check).
- Finished work: it approves it, which opens the pull request.
- A pull request that conflicts: it clicks **Update from main**.

## What always waits for you

Checkpoints, a strict review's notes, plan edits that cancel a task, a setup card's project settings, **Merge PR**, a card over its card budget, a task you killed, and a task that looks stuck.

Merging is not part of Auto. To have a card merge its own pull request, turn on its **Auto merge** switch: see [Pull requests and merging](pull-requests.md).

## Undo

Each reply waits five seconds first. The card's tile shows the reply with a countdown, **Undo** and **Send now**. After Undo, or when Auto cannot answer, the card says why and waits in Needs you.

The wait happens in the board's server, so Auto works with no board open. After a restart, each waiting reply gets a fresh five seconds.

## Turn it off

- For every card: the **Auto** switch on the **Settings** page.
- For one card: the switch on that card. A card follows Settings until you set its own switch; **Follow Settings** puts it back.
