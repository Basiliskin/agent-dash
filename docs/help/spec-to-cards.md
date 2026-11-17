---
title: Spec to cards
group: Use
order: 55
pages: board
---

Some features are too big for one card. The **spec-tickets** template turns one into many: it questions you about the goal, writes a spec, cuts the spec into tickets, and makes one card per ticket when you approve.

## The chain

1. **griller** asks you questions, a few at a time, until you both understand the goal the same way. Answer them in **Needs review**; it ends by asking you to confirm what you agreed.
2. **spec-writer** writes the spec from those answers: the problem, the solution, user stories, decisions, how to test it, and what is left out. It may ask you once how the work should be tested. It changes no files.
3. **ticket-writer** cuts the spec into tickets. Each ticket is a thin piece that works end to end, with the template its card should use and the tickets it must wait for. It shows you the list as questions until you accept it.

## Review the cards

When ticket-writer finishes, the card stops in **Needs review** with **Cards to make when you approve**. Each one shows its template, what blocks it, and its goal.

- **Approve** makes the cards. Send back with a comment to change the list first, such as "Split card 3 into two".
- With [Auto](auto.md) on, the board approves the list for you.

## The cards it makes

Each card is made in the same project, with its own chain from its template and the spec attached as `spec.md`. Its card page links back to the card it came from (**Ticket 2 of …**).

- A card nothing blocks goes to **Ready** at once and starts as soon as a slot is free.
- A card blocked by others waits in **Backlog** with a **Waits for …** badge. When each card blocking it is done and its pull request merged, the board moves it to **Ready** by itself. A blocker approved with nothing to publish, or stopped at a checkpoint, counts as done.
- You can still move a waiting card to Ready yourself, or delete a blocker you no longer want; a deleted blocker holds nothing back.
