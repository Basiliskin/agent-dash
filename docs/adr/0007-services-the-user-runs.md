# Services are servers the user runs, each described by a file

A Laravel app needs a database server and often Redis, and three tasks sharing one database would break it for each other. A Service is a file in `services/`, one per engine, that a project ticks beside its toolchains. It names the server's host and port, the commands that create and drop a task's own database, the variable in the board's env file that holds the admin login, and the `.env` keys it sets. One shared server runs for every project, started by the user from `services/compose.yml` or anywhere else the file names; the board never starts or stops it.

The commands are programs on the Mac, such as `mysql`, that the server runs with a list of arguments and no shell. `create` and `drop` may hold `{{task}}`, `{{password}}`, `{{host}}` and `{{port}}`, and any other placeholder makes the file broken. `{{task}}` is `task_` and the first 16 hex digits of the task's id: MySQL user names stop at 32 characters, and the whole id would not fit.

Agents never reach Docker. Its socket is as good as root on the Mac, so the sandbox keeps it closed, and a task gets only a host, a port and a login that opens its own database.

## Considered options

- **The same files, with the commands run through `docker compose exec`.** Nothing to install, but the server itself would need Docker, and a service on another host could not be used.
- **SQL in the file, run by Node database drivers.** No command-line tools, but two new dependencies, and code in the server for each new engine, where a file should be enough.
- **A container for each task.** The strongest separation, but slow to start, heavy with several tasks at once, and the board would have to run Docker.

## Consequences

- The user installs each engine's command-line client, and starts the servers.
- The admin login is a secret. It reaches a command in a variable, never in its arguments, and `secretVariables` keeps the variable that holds it from agents, installs and project checks. A service file cannot name the board's password hash.
- A service whose file is broken, or whose admin login is not set, shows its problem on the Projects page, and a task whose project ticked it does not start.
- Each run of a task drops its database and makes it again before its worktree is set up, recording `task.service_created` for each service, never with the password. The event is recorded even when the user stopped the task while its database was made, and the task gets no more services after that. Unless all its services were made, it then gets no worktree either: its `.env` would still name the repo's own database, which the toolchain's database steps would migrate and seed. A database made just before a worktree setup that then fails, or for a task stopped meanwhile, stays until its card's worktrees are removed or the server starts again.
- Wherever a card's worktrees are removed, the server then drops what its tasks still keep on services, found by `task.service_created` with no later `task.service_dropped`. A drop that fails is `task.service_drop_failed`, with the exit code and the first line of output, the admin login masked; it never stops the approve. Only a name of `task_` and 16 hex digits is ever dropped.
- On start, the server sweeps what a crash or a failed drop left. A service file's optional `list` command prints the names or keys on its server, so the server needs no code per engine; a service without it is not swept. A name is dropped only when it belongs to a task of this board that has no worktree. Any other `task_*` name stays, since it may be another board's on the same server, and there is no card to record its drop on. So the databases of a board whose data was deleted are the user's to drop. A task that starts during the sweep is left alone, or waits for the drop of its name to end, as it has its databases before its worktree.
- A migrate must never reach another database than the task's. So the service's keys replace every line of the `.env` that sets them, a service file blanks the keys that would win over them, such as `DB_URL` and `DB_SOCKET`, and the database steps also get the keys as variables, over any the board was started with. The `.env` is always written as a new file, never through a link the branch holds, and a copied `.env*` file is skipped when its folder in the worktree is a link that leads outside. The steps share a 10-minute limit, which ends as a note to the agent.
- The task's password is in the arguments of `create` while it runs, so `ps` shows it for that moment. On a one-user Mac this is accepted; the failure text and events are built from the command's output with the password masked, never from the command line.
- Redis has no user per task, so its tasks are kept apart by key prefix alone: a task that runs `FLUSHALL`, or an app that ignores the prefix, reaches the others' keys. It listens on 127.0.0.1 only, on port 6380, away from a Redis already on 6379.
