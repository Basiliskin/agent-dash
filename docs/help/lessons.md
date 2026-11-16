---
title: Lessons
group: Automate
order: 130
pages: agents
---

A **lesson** is a proposed change to one agent's instructions, drafted from your comment when you send its work back. It changes nothing until you accept it.

## Get one

When you click **Send back**, tick **Also suggest a change to <agent>'s instructions**. The board drafts a lesson in a few seconds. The sidebar shows a count on **Agents** while lessons wait for you.

## Review it

On the **Agents** page, each waiting lesson shows the change to the agent's `role.md`.

- **Accept** writes the change into `agents/<agent>/role.md`. Nothing commits it: look at `git diff agents/`, then commit it or undo it. Tasks already running keep the instructions they started with; tasks started after use the new ones.
- **Discard** drops it.
- If `role.md` changed since the lesson was drafted, for example because you edited it or accepted another lesson, Accept is refused. Click **Draft again**.
- A draft that failed says why on the lesson, usually that it timed out. Click **Draft again**.
