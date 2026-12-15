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

## Set one up

To bring a repo new to the board up to its standard, make a repo card in its project with the **setup** template. The guardrails auditor lists the repo's rules that nothing checks; the builder writes what is missing, such as CLAUDE.md, a CI file with security and dependency scanners, and a short design guide for an app with screens; the reviewer checks it.

Tick the project's toolchain first if you know which it needs, such as `rust` for a Rust app: without it the setup card's agents cannot run the repo's own builds and tests, so the checks they write go untried.

The last task also proposes the project's toolchains, review steps and strictness. The card shows them in Needs review under **Approving sets the project's settings**. Approving opens the pull request and then sets them, as if you had saved them on this page; sending the card back drops them. Auto never approves such a card for you.

## Show one project

The sidebar lists **All projects** and each project, with its colour and how many cards it has on the Board. Click a project to see only its cards on the **Board**, **Archive**, **Fleet**, **Stats** and **Schedules**. The pick stays as you move between those pages, and a **Showing only** strip on top of each one says which project it is; **Show all** there, or **All projects** in the sidebar, shows everything again. The **Projects** page and a card's own page always show everything.

On the **Fleet**, slots are shared by every project, so the running count still counts other projects' tasks and says how many of them are running. On **Stats**, clicking a project's row picks it in the sidebar too. A schedule or webhook whose file names no project shows only under **All projects**.

## Colours

Each project has a colour. Its cards on the Board take a light tint of it with a pill of the project's name, and the same pill marks its cards on the Archive and its schedules and webhooks. Until you pick one, the board works a colour out from the project, so two projects can end up with the same one. To pick another, open the project on the **Projects** page and click a colour under **Colour**; **Auto** goes back to the worked-out one.

Projects are archived, never deleted, so the cards that worked in them keep their history.

## One card at a time

Some projects should have only one card worked on at once, so two agents never change the same code side by side. Tick **Run one card at a time** under **Cards at once** for that project. It saves at once.

While one of its cards is running, its other cards wait in **Ready** with a **Project busy** chip, and the **Fleet** says each waits for its project's running card. Other projects' cards behind them still take the free slots. When the running card stops (for your review, a question or a failure), the project's next card in Ready starts.

Only a card with a task running holds the project. A paused card does not, nor does a card in **Needs review** or **To merge**, so two of its pull requests can be open at once. A card you answer, send back or update from main waits for the project like a Ready card does. Clearing the tick starts the waiting cards at once, as slots allow.

## Tool servers for one project

Some tool servers are meant for one project only, such as a database. Those are off until you tick them on in the project's **Tool servers** section. Every other tool server is on for every card whose agent uses it. See [Agents and templates](agents.md).

## Toolchains

A card's agents work in a sandbox that keeps them out of your home folder. To build and test a project in another language, such as Rust or Python, tick its toolchain in the project's **Toolchains** section and save. Each toolchain is a file in `toolchains/` that names what its agents need:

- the folders where the language's programs live, which they may read but never change, such as `~/.cargo/bin`;
- the download caches and build folder they may write, such as `~/.cargo/registry`;
- the websites they may reach to download packages, such as crates.io;
- the install the board runs in each new worktree before the agent starts, such as `cargo fetch` when the repo has a `Cargo.lock`. It runs outside the sandbox, like `npm ci`. When the program is missing or the install fails, the task still starts and its first event says why.

The board ships `rust` and `python-uv`. Every other folder in your home folder, such as `~/.ssh` or `~/.npmrc`, stays closed whatever you tick. A toolchain the board cannot read shows its problem, and a task whose project ticked it does not start until you fix the file.

**Build folder per task:** by default, every task of a project builds in one shared folder, such as Rust's `~/.cache/cargo-target`, to save disk space. Tick this to give each task its own build folder inside its worktree: cards that run at once no longer wait on each other, but each takes its own disk space. In the shared folder, the board deletes the project's own builds each time you approve a card or stop it at a checkpoint, keeping the downloaded crates' builds; see [Cleaning up](cleaning-up.md).

A change applies from each task's next session.

## Review steps

A project's **Review steps** are the review agents every new repo card in it gets after its work, in order, such as `reviewer` and then `security-reviewer`. Add, move or remove them in the project's **Review steps** section and save. Only agents whose `agent.json` says `"reviews": true` can be steps ([Agents and templates](agents.md)).

- A card's template that already has a step's agent after its work keeps that task and marks it; the other steps are added at the end.
- A chain that changes no files, a chain whose last task proposes cards, and general work get no steps.
- A card keeps the steps it was made with: saving changes only cards made after it. You can still edit a card's chain by hand.
- A plan edit may move a step, but cannot cancel or split it.

**Strictness** says how hard the steps hold a card:

| Strictness | What sends the work back |
| --- | --- |
| **Light** | Only proven bugs and security holes |
| **Normal** (the default) | Those, and a broken written project rule, such as one in CLAUDE.md or a design guide |
| **Strict** | As Normal. Every other note the reviewer lists stops the card for you as **Review notes**, without sending it back ([When a card needs you](needs-you.md)) |

A blocking finding needs proof at every level. A step can have its own strictness, such as Strict for `security-reviewer` while the project stays Normal.

## Branches

Each project's **Branches** table lists the branches tasks left behind and lets you delete the safe ones. See [Cleaning up](cleaning-up.md).
