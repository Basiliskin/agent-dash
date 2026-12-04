# Issue trackers are read through tool servers, not each tracker's own API

The board follows Jira, and later Linear, by calling the tracker's remote MCP server as a client, set up as an ordinary tool server file under `tools/`, rather than writing a client for each tracker's REST API. One file then serves both the board's issue sync and the agents that read tickets while they work, the token stays named by an environment variable as every tool server secret is, and a new tracker is mostly a new file plus a small mapping of its tool names. It makes the board's own server an MCP client, which until now only `claude` sessions were, and it depends on the tracker allowing token sign-in to its MCP server (Atlassian requires an org admin to turn this on).

## Considered options

- **Each tracker's REST API.** Stable and well documented, but a separate client, sign-in and test fake per tracker, and agents would still need the tool server separately. Kept as the fallback for Jira when its MCP server refuses API tokens.
- **An agent does the sync on a schedule.** Reuses agents as they are, but spends a paid session every few minutes just to look for new tickets, and puts an agent's judgement where a plain read belongs.
