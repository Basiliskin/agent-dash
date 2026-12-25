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
4. Pick its chain, on the right of the dialog. Click a template to use it, or click agents under **Add** in the order they should work. Each template is one line: its name, its agents, with `*` after each one the card stops after, and what it is for, cut off when it is long. Hover a template to read all of it, or an agent to see its role. As you add agents, only the templates that start the same way stay, so adding agents is also how you find a template. On a narrow window the chain moves below the goal. See **Compose a chain** below.
5. Click **Add to Backlog**.

## Compose a chain

The row above **Add** is the card's chain. Each agent in it has **stop after**, which makes it a checkpoint: the card stops for you when that task is done. The last agent has none, since the card stops there anyway. Some agents stop by default: adding architect, prototyper or inventor presses **stop after** for you once another agent follows it, so you see their options or prototype before the rest runs. Click it to turn it off. A task an agent's plan edit adds for one of them stops the card too. **✕** takes an agent out and **Clear** empties the chain. With no chain, builder works alone.

Clicking a template copies its chain into the row, so you can change it from there. Below the templates the dialog says what the card gets:

- **the *name* template**: the chain is exactly that template, checkpoints included.
- ***agent* works alone** or **this chain, for this card only**: no template matches. The card gets the chain, and no template is made.

To keep such a chain, click **Save as template…**, give it a name and a line saying what it is for, such as "for a bug that needs finding first", and click **Save template**. The board writes `templates/<name>.json`, and the template shows on the board at once. Nothing commits it: check `git status templates/`, then commit it or delete the file. A name that is taken is refused, and the board never changes or deletes a template file.

## Start it

Open the card and click **Move to Ready**. It starts as soon as a slot is free. From there it runs by itself until it needs you.

A first card that changes no code, such as "List the npm scripts and what each does", is a cheap way to see the whole flow.

## Templates

| Template | Chain | For |
| --- | --- | --- |
| architect | architect (checkpoint) → planner → builder → reviewer | Work where how to build it is the open question: it compares approaches and you pick one |
| architect-check | architect (checkpoint) → planner → builder → reviewer → checker | A page change where how to build it is the open question |
| architect-prototype | architect (checkpoint) → prototyper (checkpoint) → builder → reviewer → checker | A page change where both how to build it and how it looks are open: you pick an approach, then try a prototype |
| build | builder → reviewer | Work that is already clear |
| build-check | builder → checker → reviewer | Changes to pages people look at |
| build-design | builder → checker → design reviewer → reviewer | A new or changed screen: the design reviewer judges it against the app's own look |
| full | investigator → planner → builder → reviewer | Work that needs understanding first |
| grill-build | griller → planner → builder → reviewer | A goal that is still vague |
| invent | inventor (checkpoint) → builder → reviewer | Finding unwritten rules and repeat bugs, and checks that guard them; you pick which to build |
| investigate-check | investigator → planner → builder → reviewer → checker | A page bug that needs understanding first |
| plan-product | planner → product reviewer → builder → reviewer | A feature where what its users need matters most: the plan is checked for them before anything is built |
| prototype | prototyper (checkpoint) → builder → reviewer | Work whose shape is not clear yet |
| prototype-check | prototyper (checkpoint) → builder → reviewer → checker | A page whose shape is not clear yet |
| setup | guardrails auditor → builder → reviewer | A repo new to the board: it writes what the repo is missing and proposes the project's toolchains, services and review steps. Tick the project's toolchain and services first. See [Projects](projects.md) |
| spec-tickets | griller → spec-writer → ticket-writer | A feature too big for one card: it ends by making one card per ticket. See [Spec to cards](spec-to-cards.md) |

You can save your own from the New card dialog or write one by hand; see [Agents and templates](agents.md).
