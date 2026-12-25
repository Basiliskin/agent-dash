---
title: When a card needs you
group: Use
order: 70
pages: board
---

A card stops in **Needs review** when an agent cannot go on without you. Open it: the **Overview** says why it stopped and shows what you can do.

| It stopped for | What you do |
| --- | --- |
| **Questions** | Answer them and click **Send answers**. Each question has a recommended answer; take it or write your own. The task goes on with your answers |
| **A plan edit** | An agent wants to change the card's chain, such as adding a task. **Approve plan edits** applies them; **Send back** drops them. When an edit adds work after the card's review or other checks, the board adds those checks again after it, marked as added by the board, so new work never skips them. When a checkpoint's own plan edits cancel everything after it, the card shows its **Try it** command so you can try the work before approving |
| **A checkpoint** | A step in the chain where you try the work before the rest runs. When the agent built an HTML prototype, **Open prototype** opens it in a new tab, from your phone too; otherwise copy its **Try it** command into a terminal on the Mac. **Pass checkpoint** with a note for the next task, or **Stop here**. After an agent that changes no files, such as architect or inventor, there is nothing to run or open, so the board gives no command to copy: pick one of its options from the handoff note and say which in your note |
| **Finished work** | Read the handoff notes and the change. **Approve** it, or **Send back** with a comment. If the last agent proposed cards, approving makes them ([Spec to cards](spec-to-cards.md)) |
| **No changes made** | The agents committed nothing, for example because the card waits for another one. The line beside it says what is left to do. **Send back** once the work can go on, or **Finish without changes** if there is nothing to change |
| **Blocking findings** | The reviewer found problems it could prove, such as a bug or a broken project rule; the task's handoff lists each one with its proof. **Send back** with the findings returns the work to the agent that wrote the code, and the reviewer checks again after it. A product reviewer's findings, made before any code, go back to the task that wrote the plan. **Approve anyway** if they are not blocking: the chain goes on, or the work is published at its end |
| **Review notes** | A review step held at **Strict** listed notes worth your time that it could not prove are blocking, such as a risk or a weaker design. Read them in the Overview. **Approve, notes noted** goes on as is; **Send back** with the notes you want fixed returns the work to the agent that wrote the code. Auto always leaves this stop to you |
| **A failed task** | See why it failed ([A task failed](task-failed.md)), then send it back with a comment, or stop |

## Suggested replies

Most stops offer whole replies you can send with one click, such as "All the recommended answers" or "Approve as is". Some come from the agent, some from the board. A sent reply waits a few seconds with **Undo** before it reaches the server.

With [Auto](auto.md) on, the board sends the obvious reply for you.

## When every slot is taken

Answers, a send-back, a passed checkpoint and approved plan edits all start the card again, and that needs a free slot like any other start. If every slot is taken, or plan usage holds new starts, the card goes to Running with its task waiting: the **Fleet** shows it under **Paused** as resuming when a slot frees. It starts before any card in Ready ([A card does not start](card-does-not-start.md)).

## Send back

**Send back** returns the work to the agent with your comment, and the task runs again. You can attach files to the comment, such as a screenshot of what is wrong.

Every time a task goes on in its own session, it reads the whole conversation so far again, so each send-back to a long session costs more than the last. So the board sends a task that finished back into a **fresh session**, in the same worktree and on the same branch, when:

- other tasks ran after it, such as a checker or reviewer whose findings you are sending back;
- its session was already sent back 2 times; or
- its last run cost $3.00 or more.

A fresh session starts with a short brief instead of the old conversation: the card's goal, the task's last handoff note, your comment and the commits it already made on its branch. The agent reads again only the code it needs. Otherwise the task goes on in its own session, where what it was doing is the point: a task you send back right after it finished, a failed task you tell to keep going, your answers to its questions, and **Ask <agent> to fix it**. If you stop a fresh session before it starts, or it cannot start, your next send-back starts a fresh session again and passes on the comment it never got. The card's **Timeline** says which happened and why, and the task's **Session** tab shows each of its sessions with its turns and cost.

When a task failed, the board writes a comment for you in a few seconds and puts it in the empty send-back box. Edit it or send it as it is. It never replaces text you typed; click **Replace my text with the suggested comment** if you want it.

Tick **Also suggest a change to <agent>'s instructions** to have the board draft a [lesson](lessons.md) from your comment, so the agent does better next time.

## Approve

Approving a repo card pushes its branch and opens a pull request ([Pull requests and merging](pull-requests.md)). Approving a card with no repo moves it to Done.
