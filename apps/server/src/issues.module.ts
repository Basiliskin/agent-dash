import type { Provider } from '@nestjs/common';
import { GetIssueSyncHandler } from './application/issue-queries.js';
import { IssueSync, IssueSyncSettings } from './application/issue-sync.js';
import { IssueTracker, JiraTracker } from './application/ports.js';
import { IssueSources } from './application/project-issues.js';
import { ToolServerCatalog } from './application/tool-server-ports.js';
import type { ServerConfig } from './infrastructure/config.js';
import { GhIssueTracker } from './infrastructure/gh-issue-tracker.js';
import { JiraIssueTracker, jiraWays } from './infrastructure/jira/jira-issue-tracker.js';

/** Issue cards, for BoardModule: GitHub Issues through `gh`, Jira through `tools/atlassian.json`, and the sync. */
export function issueProviders(config: symbol): Provider[] {
  return [
    { provide: IssueTracker, useFactory: (c: ServerConfig) => new GhIssueTracker(c.ghBin), inject: [config] },
    {
      provide: JiraTracker,
      useFactory: (servers: ToolServerCatalog) => new JiraIssueTracker(servers, jiraWays(fetch)),
      inject: [ToolServerCatalog],
    },
    {
      provide: IssueSyncSettings,
      useFactory: (c: ServerConfig) => new IssueSyncSettings(c.issueSyncMinutes),
      inject: [config],
    },
    IssueSync,
    IssueSources,
    GetIssueSyncHandler,
  ];
}
