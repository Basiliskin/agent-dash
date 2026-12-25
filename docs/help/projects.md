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

Tick the project's toolchain and [services](#services) first if you know which it needs, such as `rust` for a Rust app, or `php-composer` with `mysql` and `redis` for a Laravel app: without them the setup card's agents cannot run the repo's own builds and tests, so the checks they write go untried.

The last task also proposes the project's toolchains, services, review steps and strictness. It picks the services from the repo, such as `DB_CONNECTION` in `.env.example`, `config/database.php` and the `REDIS_` keys, out of the files in `services/`. The card shows them in Needs review under **Approving sets the project's settings**. Approving opens the pull request and then sets them, as if you had saved them on this page; sending the card back drops them. Auto never approves such a card for you.

## Show one project

The sidebar lists **All projects** and each project, with its colour and how many cards it has on the Board. Click a project to see only its cards on the **Board**, **Archive**, **Fleet**, **Stats** and **Schedules**. The pick stays as you move between those pages, and a **Showing only** strip on top of each one says which project it is; **Show all** there, or **All projects** in the sidebar, shows everything again. The **Projects** page and a card's own page always show everything.

On the **Fleet**, slots are shared by every project, so the running count still counts other projects' tasks and says how many of them are running. On **Stats**, clicking a project's row picks it in the sidebar too. A schedule or webhook whose file names no project shows only under **All projects**.

## Colours

Each project has a colour. Its cards on the Board take a light tint of it with a pill of the project's name, and the same pill marks its cards on the Archive and its schedules and webhooks. Until you pick one, the board works a colour out from the project, so two projects can end up with the same one. To pick another, open the project on the **Projects** page and click a colour under **Colour**; **Auto** goes back to the worked-out one.

Projects are archived, never deleted, so the cards that worked in them keep their history.

## Working cards

Some projects should have one card at work at a time, so their cards do not build on top of each other or open pull requests that conflict. Set **Limit** under **Working cards** on the project and save; leave it empty for no limit.

A card counts as working while it is in **Running**, paused included, or in **Needs review**, waiting for you. Once the project has that many, its next card waits in **Ready** with a **Project at limit** chip, and the **Fleet** says it "waits for its project’s limit". It starts by itself when one of them is approved and moves to Done, or is stopped at a checkpoint. Cards of other projects behind it in Ready still start.

The limit only holds cards in Ready. A card already working is never paused, and one you answer or send back goes on even when it takes the project over its limit, since it was counted all along. Slots and plan usage still apply on top ([A card does not start](card-does-not-start.md)).

## Tool servers for one project

Some tool servers are meant for one project only, such as a database. Those are off until you tick them on in the project's **Tool servers** section. Every other tool server is on for every card whose agent uses it. See [Agents and templates](agents.md).

## Toolchains

A card's agents work in a sandbox that keeps them out of your home folder. To build and test a project in another language, such as Rust or Python, tick its toolchain in the project's **Toolchains** section and save. Each toolchain is a file in `toolchains/` that names what its agents need:

- the folders where the language's programs live, which they may read but never change, such as `~/.cargo/bin`;
- the download caches and build folder they may write, such as `~/.cargo/registry`;
- the websites they may reach to download packages, such as crates.io;
- the install the board runs in each new worktree before the agent starts, such as `cargo fetch` when the repo has a `Cargo.lock`. It runs outside the sandbox, like `npm ci`. When the program is missing or the install fails, the task still starts and its first event says why;
- whether its tools may use Unix sockets (`"unixSockets": true`), which tools such as the Firebase emulators and `tsx` need. They may, but only in the task's own socket folder, which `$AGENT_BOARD_SOCKET_DIR` names. Run such a tool as `TMPDIR=$AGENT_BOARD_SOCKET_DIR firebase emulators:start`, for example by saying so in the project's `CLAUDE.md`. This works on macOS only: on Linux, sockets stay closed. When the agent's session ends, however it ends, the board stops every emulator, server or watcher it started, so none is left holding its ports for the next task or check;
- optionally, how to start the app (`"startHint"`): one line of text, with `{{port}}` where the task's port goes. The board adds it to the prompt of each task that has a port, such as the checker's, and never runs it itself. A hint of more than one line, or without `{{port}}`, is a problem with the file.

The board ships `rust`, `python-uv`, `php-composer` and `firebase-web` (the Firebase emulators and Playwright's Chromium; it opens Unix sockets). Chromium cannot start inside the sandbox on macOS, so run browser tests as the project's [check](#check). Every other socket, such as Docker's or the SSH agent's, stays closed whatever you tick. Every other folder in your home folder, such as `~/.ssh` or `~/.npmrc`, stays closed whatever you tick. A toolchain the board cannot read shows its problem, and a task whose project ticked it does not start until you fix the file.

`php-composer` uses the PHP and Composer you installed with Homebrew, whichever version `php -v` shows; the board expects 8.4. When the repo has a `composer.lock`, the board runs `composer install --no-interaction` before each task. Agents download from Packagist and GitHub into `~/.cache/composer` and never see your own Composer folder, so a login in `~/.composer/auth.json` stays closed to them. The board's install runs outside the sandbox as you, so it does use that login.

Its start hint tells agents that open a Laravel app to run `npm run build`, then `php artisan serve` on the task's port, with `php artisan queue:work` beside it when the app uses queues. They start neither the Vite dev server nor the scheduler. Each worktree has a copy of the repo's git-ignored `.env`, so `queue:work` may take real jobs, emails included, from the database or Redis that file names. Point it at a queue that is safe to use.

**Build folder per task:** by default, every task of a project builds in one shared folder, such as Rust's `~/.cache/cargo-target`, to save disk space. Tick this to give each task its own build folder inside its worktree: cards that run at once no longer wait on each other, but each takes its own disk space. In the shared folder, the board deletes the project's own builds each time you approve a card or stop it at a checkpoint, keeping the downloaded crates' builds; see [Cleaning up](cleaning-up.md).

A change applies from each task's next session.

## Services

Some projects need a database server, such as MySQL or Redis. Tick each one in the project's **Services** section and save. Each service is a file in `services/`, one per engine, that names where the server answers, the commands that create, drop and list tasks' own databases there, and the `.env` keys it sets. The board ships `mysql` (MySQL 8.4) and `redis` (Redis 7).

Before each task of a repo card starts, the board gives it its own database on each ticked service:

- MySQL gets a database `task_` and 16 characters of the task's id, with a user of the same name, a random password, and rights on that database only. Redis gets the same name as a key prefix.
- Each run drops what the task kept there and makes it afresh, so a task that runs again starts with an empty database, as it starts with a fresh worktree. The card's trace shows each one. They are dropped when the task's worktree is removed ([Cleaning up](cleaning-up.md#a-tasks-databases)).
- The task's `.env` is the repo's copy with the service's keys, such as `DB_DATABASE` and `DB_PASSWORD`, rewritten to point at its own database. Keys that would win over those, `DB_URL`, `DATABASE_URL`, `DB_SOCKET` and `REDIS_URL`, are left empty. A repo with no `.env` starts from its `.env.example`, and `php-composer` then runs `php artisan key:generate --force`.
- When the repo has an `artisan` file, `php-composer` then runs `php artisan migrate --seed --force`. The two get 10 minutes together. When one fails or runs out of time, the task still starts and its agent is told why.
- `key:generate` and migrate run only when a ticked service makes the task its own database, as MySQL does. With only Redis ticked, the task's `.env` still names the repo's own database, so the board leaves it alone rather than migrate and seed it.

A service that does not answer on its host and port, or whose database cannot be made, fails the task with "Could not start the task" and the service's name ([A task failed](task-failed.md)). A card that works in a folder rather than a repo gets no databases.

You run the servers; the board never starts or stops them, and agents never reach Docker. To set up the two the board ships:

1. Install their command-line clients with `brew install mysql-client@8.4 redis`. Do not start Homebrew's own Redis: only its `redis-cli` is used.
2. Add a line `AGENT_BOARD_MYSQL_ADMIN_PASSWORD=` with a password you choose to the board's env file, `~/.config/agent-board/env`. Use letters and digits only, because Docker reads the same line and treats other characters its own way. Then restart the board.
3. With Docker or OrbStack running, start the servers from the board's folder:

```sh
docker compose --env-file ~/.config/agent-board/env -f services/compose.yml up -d
```

Both answer on this Mac only: MySQL on port 3306, and Redis on 6380 so it stays apart from any Redis you already run on 6379. Redis has no password. MySQL takes its admin password the first time it starts, so changing the line later does not change the server's.

To use a server elsewhere, change `host` and `port` in the service's file. A service the board cannot use, such as `mysql` before its password is set, shows its problem, and a task whose project ticked it does not start until you fix it.

A change applies from each task's next session.

## Check

Some checks cannot run in the sandbox: on macOS, a browser such as Playwright's Chromium cannot start there. Put such a check under **Check** on the project, as one command, such as `npm run test:e2e`, with a time limit in minutes (15 when empty, at most 120), and save. **Remove check** takes it off.

After each task that commits, before its card goes on, the board runs the command in the task's worktree, outside the sandbox. A task that changed no files, such as a reviewer's, is not checked, nor is a task whose card works in a folder rather than a repo. The command gets the variables of the project's toolchains, such as `JAVA_HOME`, but none of the board's secrets. One check runs at a time across the board; the others wait their turn. The card's trace shows when the check started and how it ended.

If the command fails or runs out of time, the board stops it with whatever it started, and the card stops in **Needs review** with a blocking finding that quotes the end of its output. Any plan edits or cards the task proposed are set aside. Send the card back to have the agent fix it, or with **Auto** on, the board sends it back for you, as for any blocking finding ([Needs you](needs-you.md), [Auto](auto.md)). Agents are told about the check and do not run it themselves.

If you pause or stop the task while its check runs, the board drops the check's result.

## Start cards from Backlog

New cards wait in Backlog until you move them to Ready. To have a project start some of them without you, open it on the **Projects** page, tick **Move these cards to Ready at once** in its **Backlog** section, pick the kinds of card, and click **Save Backlog setting**:

- **Cards you add**, from **+ New card** or the [Board MCP](board-mcp.md);
- **Issue cards**, from [GitHub](github-issues.md) or [Jira](jira.md) issues, but only when the issue's text comes from someone the board trusts: on GitHub, an issue opened by an account with write access to the repo; in Jira, an issue created by the board's own account, whose summary and description nobody else changed. Any other issue card waits in Backlog, and its history says why;
- **Auditor findings**, the cards an [audit](audit.md) makes;
- **Prevention cards**, made after a [failed task](task-failed.md);
- **Rule check card**: once it starts, the next merge begins a new one.

Turning it on ticks cards you add and issue cards. The others wait by default, since they come from the board rather than from you and each one is a paid run.

A ticked card moves to Ready the moment it is made, and starts when a slot is free; its tile says **Started by project** while it is Ready or Running, and its history says the project's Backlog setting moved it. That leaves no time to edit it or add files in Backlog, so add files with the card. Saving changes only cards made after it: cards already in Backlog stay there. A [ticket card](spec-to-cards.md) with blockers still waits for them, and schedules and webhooks start their cards anyway.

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
