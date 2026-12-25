# Routines read through listed tools, with no shell

A routine's agent reads text other people write (issues, pull requests, comments) while signed in as the user, so what it can do has to be limited by the board, not by its prompt. Its session gets none of Claude Code's built-in tools (`--tools ""`): no shell, no files, no web. It gets two tool servers at most. GitHub is a small one of the board's own, `gh-read-server`, whose single tool checks its arguments against a list of `gh` commands and flags and runs `gh` without a shell. That tool reaches github.com only: `gh` takes a host inside `--repo` or an item's address, and a host that planted text chose would receive whatever the agent wrote into the address. It also reads only a repo the agent names: a command without `--repo` or an item's address is refused, and `gh` is kept from finding a checkout around the session's folder, which by default is inside the board's own. Jira is `tools/atlassian.json`, cut down to those of its tools that are also on the board's list of tools that only read. Both lists are in code, and a routine's file has no field for tools. The session loads no settings file but the board's own (`--setting-sources ""`), because a checkout's local settings could allow more tools or run hooks. The briefing is the session's answer, checked by the server, so the agent never needs to write a file.

A briefing is not a card, so routines have state of their own: `routine_runs` (the last time dealt with, and the briefing being made) and `briefings`. They are written as [ADR 0001](0001-cqrs-with-state-tables-and-event-log.md) says, each change with its events in one transaction, filed under `routine:<name>`.

## Considered options

- **Bash with permission rules such as `Bash(gh pr list *)`.** Less code, but `gh` needs the user's login and network, so it would have to run outside the sandbox, where the rules would have to catch every redirect, substitution and flag by matching text. `--web` opens a browser and `--jq` can print the environment, and neither shows in the command's first words.
- **GitHub's own MCP server.** A second login to set up beside `gh`, and its list of tools is not the board's.

## Consequences

- A new `gh` command or flag, or a new Jira tool, needs a change to `domain/gh-reads.ts` or `domain/briefing-prompt.ts`.
- Jira is read only through Atlassian's MCP server. Where that server offers an ordinary API token no Jira tools, the issue sync falls back to Jira's REST API but a routine does not: its briefing is Partial and says why.
- The agent can still put misleading words in a briefing. Its links are held to the item's own page: the key itself on `github.com`, or `/browse/<key>` on an `atlassian.net` site. An item with any other link is left out and named.
