---
title: Watch a card run
group: Use
order: 60
pages: board, fleet
---

## On the card

Open a card to see its chain on the left and the selected task on the right. Each task has tabs:

- **Session**: what the agent is doing, as **turns**, newest first, with the newest open. A turn is one message from the agent and the tool uses after it. Search the session to find a word. When the task ran more than once, a divider marks where each **run** starts, and for a send-back it shows who sent the work back and the comment it came with.
- **Handoff**: the note the task ended with, in four parts: **Done**, **Found**, **Left** and **Risks**. The next task reads it.
- **Replay**: plays a finished task's session back line by line, to see how it got there. Nothing runs again.
- **Details**: its status, branch, turns, run time and cost.

The card's **Overview** is where you answer it when it needs you. It also shows the goal, where the card works, its pull request, and its **Timeline**: the story of the card, top to bottom.

- Each **run** of a task is a block: the agent and run number, when it ran, its turns, time and cost, any questions it asked you and your answers, and how it ended. A run lasts from the task's start, or from a send-back, to its handoff note, failure or kill.
- Between runs, a red block shows each **send-back**: who sent the work back (you or Auto), after whose run, and the comment, such as a reviewer's blocking findings.
- The card's own steps, such as moving to Ready or stopping for review, are quiet lines between the blocks, and the last line says which tasks run next.
- **Open this run's session** opens the task's Session tab at the divider where that run starts.
- **Every event**, folded under the timeline, is the full list of steps, with the turns, time and cost of each session.

## On the Fleet

The **Fleet** page shows every task that is running or paused right now, with what each has cost so far.

A task **looks stuck** when it has been quiet for a while or keeps making the same tool call. That is only a warning: the task keeps running, and the card shows under **Needs you** so you can decide.

## Pause and Kill

- **Pause** stops a running task so you can continue it later in the same session. It gives up its slot, and its time limit counts only the time it ran. **Resume** continues it.
- **Kill** stops a running or paused task for good. The task fails and the card goes to Needs review, where you can send it back or [discard it](task-failed.md). Killing a card that was waiting for a slot before its task ever started leaves that task to start fresh when you send it back, with your comment.
