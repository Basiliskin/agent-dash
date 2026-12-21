---
title: Agents and templates
group: Automate
order: 120
pages: agents
---

## Agents

An **agent** is a named role a task is given, such as investigator, planner, builder, reviewer or checker. Each one is a folder under `agents/` in the board's repo:

- `role.md`: its instructions, in plain words.
- `agent.json`: the tools it may use, its tool servers, and its limits if it has its own. `"checkpoint": true` makes the card stop after this agent's tasks by default, as architect, prototyper and inventor do: a task added for it in a chain, by you or by a plan edit, is a checkpoint. The next task starts fresh unless `"then": "continue"` is set too, as for architect and inventor, which change no code: then it carries on from the work before the stop. An agent without `Edit` or `Write` in its tools changes no files, so at a checkpoint it gives options to pick from, never a **Try it** command. `"reviews": true` marks an agent that reviews work, as the reviewer, security reviewer and design reviewer do: its tasks are told how to sort what they find at the card's strictness, and a project can make it one of its review steps ([Projects](projects.md)). `"makesCards": true` lets the chain's last task propose cards that approving makes, as the ticket writer does ([Spec to cards](spec-to-cards.md)); `"makesCards": "findings"` lets it propose at most five, which all wait in Backlog unless the project's Backlog setting ticks **Auditor findings** ([Projects](projects.md)), as the auditor does ([Audit a project](audit.md)).
- `skills/`: any Claude Code skills only this agent gets.

The **prototyper** builds one HTML file that links the project's own stylesheets and copies a real page's markup, so it looks like the app. Its variants sit in numbered tabs at the top: press 1, 2 or 3 to switch, and reply with the number you pick, such as "go with variant 2". **Open prototype** on the card opens it in a new tab, served from the task's branch through the board's own address, so it works from your phone and still works after the card is done, until you delete the branch. The page runs sandboxed: its scripts cannot act on the board as you, and it cannot keep anything in the browser's storage.

The **Agents** page shows each agent with its role, tools, skills, limits and the tasks it ran. The board never edits these files by itself: you change them in your editor and commit them like any other file. The two exceptions are below, and both need you to click.

## Make an agent from a skill

**+ Agent from skill** on the Agents page makes a new agent folder from a Claude Code skill folder: a `role.md`, an `agent.json` and a copy of the skill. Nothing commits it: check `git status agents/`, then commit it or delete the folder. Cards use the new agent from the next task they start.

## Lessons

When you send work back, you can have the board draft a change to the agent's instructions from your comment. See [Lessons](lessons.md).

## Templates

A **template** is a named chain a new card can start from. Each is a file in `templates/`, listing its tasks in order; a task can be marked as a checkpoint, where the card stops for you before the rest runs. See [Your first card](first-card.md) for the ones that come with the board. **Save as template…** in the New card dialog writes a new file there from a chain you composed; nothing commits it, and the board never changes or deletes a template file.

## Tool servers

Two agents review what users get rather than the code:

- The **product reviewer** checks a card's plan before the builder starts: that it does what the goal asks for the people who will use it, and what they can do next. It changes no files. Its blocking findings go back to the task that wrote the plan, such as the planner, and it checks again after. When nothing ran before it, its findings are about the card's goal itself, so they wait for you. The `plan-product` template has it.
- The **design reviewer** opens the finished screens in a browser, as the checker does, and judges whether they fit the app's look and are easy to use. It follows the app's design guide when one is written, and the app's own pages when not. A broken rule of a written guide is blocking at Normal strictness; taste never is. An app that is not a web page is looked at in its web version. Make it one of a project's review steps, or use the `build-design` template.

A **tool server** gives chosen agents extra tools, such as a headless browser for the checker. Each is a file in `tools/`. An agent gets one only if its `agent.json` names it. A tool server runs on this machine or is reached at a URL, and one marked for a single project stays off until that project ticks it on ([Projects](projects.md)). A file can name a `check`, a command run from the board's folder, as `["node", "tools/playwright-browser.mjs"]` checks that the browser is installed. When the check fails, the Agents page shows its output as the server's problem, and a task whose agent needs the server stops before its session starts.

The builder names `nimvarya`, a browser tool server that runs `nimvarya-mcp` from the PATH. It stays off until a project ticks it on, so the board works without it installed.
