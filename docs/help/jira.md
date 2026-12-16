---
title: Jira
group: Automate
order: 165
pages: schedules
---

A project can follow a Jira project instead of its repo's GitHub issues. Label a Jira issue `agent-board` and the board makes a Backlog card from it, as it does for [GitHub issues](github-issues.md).

## What you need

- A Jira Cloud site, such as `acme.atlassian.net`. Jira on your own server is not supported.
- An Atlassian API token for your account, made at id.atlassian.com under **Security → API tokens**.
- Your email and the token in the board's env file, `~/.config/agent-board/env`, read when the board starts ([Server settings](server-settings.md)):

  ```sh
  JIRA_EMAIL=you@example.com
  JIRA_API_TOKEN=your-token
  ```

  Make the file readable by you alone with `chmod 600 ~/.config/agent-board/env`. Setting the two before `npm run dev` works too; agents get neither either way, since `tools/atlassian.json` names them as secrets.
- The file `tools/atlassian.json`, which tells the board how to reach Atlassian:

```json
{
  "url": "https://mcp.atlassian.com/v1/mcp",
  "type": "http",
  "basicAuth": { "user": "JIRA_EMAIL", "token": "JIRA_API_TOKEN" },
  "tools": ["searchJiraIssuesUsingJql", "getJiraIssue"]
}
```

The file names the variables, never the token itself. It is also a tool server, so an agent whose `agent.json` names `atlassian` can read Jira issues while it works, using only the tools the file lists ([Agents](agents.md)).

The board tries Atlassian's MCP server first. When the server refuses the token, or takes it but offers none of Jira's tools (as it does for an ordinary API token unless your org admin has set it up), the board reads Jira's REST API with the same token instead, and the Schedules page says so. Either way works the same.

## Pick the Jira project

On the **Schedules** page, open the project's line, set **From** to **a Jira project**, fill in the site and the project key (such as `SHOP`), and press **Save**. The project then stops reading its GitHub issues, and its cards from GitHub issues no longer show there. The Jira project is read within a minute, then every 5 minutes.

A project whose repo is not on GitHub shows as **Not followed** until you pick a Jira project for it.

## Which issues become cards

- Issues in that Jira project with the `agent-board` label whose status is not in Jira's Done category.
- Only when the label was added by you: the account whose token the board uses. An issue labelled by someone else makes no card and shows on the Schedules page with why.
- A second label picks the chain, as on GitHub: `agent-board:<template or agent>`, or `agent-board:general` for a no-repo card.

## While the card waits

While the card is in Backlog, its title and goal follow the issue's summary and description. Moving the issue to Done or removing the label is noted in the card's trace; the card stays. When the project's Backlog setting ticks **Issue cards**, the card moves to Ready as it is made instead ([Projects](projects.md)), but only if the board's own account created the issue and no other account changed its summary or description. An issue with more than 100 changes always waits, because Jira sends only the newest 100 and an older edit could be anyone's. Any card that doesn't move waits for you, and the card's history says why.

After you approve the card, the board posts one comment on the issue with the pull request's link. It never changes an issue's status, assignee or fields.
