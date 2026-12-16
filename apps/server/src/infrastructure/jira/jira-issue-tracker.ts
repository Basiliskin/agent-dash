import type { JiraProject } from '@agent-board/events';
import { JiraTracker, type TrackedIssue } from '../../application/ports.js';
import { ToolServerCatalog } from '../../application/tool-server-ports.js';
import { RestJiraApi, type JiraApi } from './jira-api.js';
import { McpJiraApi, McpRefusedError } from './jira-mcp.js';
import { isDone, labelledJql, labelsOf, lastLabeller, textWriters, trackedJiraIssue } from './jira-issues.js';

/** The tool server file the board reads Jira through: `tools/atlassian.json`. */
export const ATLASSIAN_SERVER = 'atlassian';

/** The most labelled issues read at once, as for GitHub issues. */
const MOST_ISSUES = 200;

/** How the board reaches Jira, and why it is not through the MCP server when it is not. */
interface Reach {
  readonly api: JiraApi;
  readonly note?: string;
}

/** Builds the two ways into Jira: Atlassian's MCP server, and Jira's REST API with the same Authorization header. */
export interface JiraWays {
  mcp(url: string, headers: Readonly<Record<string, string>>): McpJiraApi;
  rest(authorization: string): JiraApi;
}

/** The real ways in, reaching Jira over the network with `fetchFn`. */
export function jiraWays(fetchFn: typeof fetch): JiraWays {
  return {
    mcp: (url, headers) => new McpJiraApi(url, headers),
    rest: (authorization) => new RestJiraApi(authorization, fetchFn),
  };
}

/**
 * Jira Cloud issues, through Atlassian's MCP server as set up in `tools/atlassian.json`, or through Jira's REST API
 * with the same Authorization header when the MCP server refuses the token (an org admin has to allow API tokens
 * there). How it is reached is worked out once per file content and kept. Only a comment is ever written.
 */
export class JiraIssueTracker extends JiraTracker {
  private reach: { key: string; value: Promise<Reach> } | undefined;
  /** The token's account on each site, once read. */
  private readonly me = new Map<string, string>();

  constructor(
    private readonly servers: ToolServerCatalog,
    /** Builds the two ways in; tests point them at local servers. */
    private readonly make: JiraWays,
  ) {
    super();
  }

  async describe(project: JiraProject): Promise<string> {
    const { note } = await this.api();
    return `${project.key} on ${project.site}${note === undefined ? '' : ` (${note})`}`;
  }

  async labelled(project: JiraProject): Promise<TrackedIssue[]> {
    const { api } = await this.api();
    const issues: TrackedIssue[] = [];
    let next: string | undefined;
    do {
      const page = await api.search(project.site, labelledJql(project), next);
      issues.push(...page.issues.map((issue) => trackedJiraIssue(project.site, issue)));
      next = page.next;
    } while (next !== undefined && issues.length < MOST_ISSUES);
    return issues.slice(0, MOST_ISSUES);
  }

  async state(project: JiraProject, key: string): Promise<{ open: boolean; labels: string[] }> {
    const issue = await (await this.api()).api.issue(project.site, key);
    return { open: !isDone(issue), labels: labelsOf(issue) };
  }

  async labelledByMe(project: JiraProject, key: string): Promise<boolean> {
    const { api } = await this.api();
    const labeller = lastLabeller(await api.issue(project.site, key));
    return labeller !== undefined && labeller === (await this.myId(api, project.site));
  }

  async writtenByMe(project: JiraProject, key: string): Promise<boolean> {
    const { api } = await this.api();
    const writers = textWriters(await api.issue(project.site, key));
    const me = await this.myId(api, project.site);
    return writers.every((writer) => writer === me);
  }

  async comment(project: JiraProject, key: string, body: string): Promise<string> {
    const id = await (await this.api()).api.comment(project.site, key, body);
    return `https://${project.site}/browse/${key}?focusedCommentId=${id}`;
  }

  /** The account id the token belongs to on the site, asked once. */
  private async myId(api: JiraApi, site: string): Promise<string> {
    let me = this.me.get(site);
    if (me === undefined) {
      me = await api.me(site);
      this.me.set(site, me);
    }
    return me;
  }

  /** The way in for the file as it is now; a changed file is worked out again. */
  private async api(): Promise<Reach> {
    const file = (await this.servers.list()).find((f) => f.name === ATLASSIAN_SERVER);
    if (!file) throw new Error(`Jira is read through tools/${ATLASSIAN_SERVER}.json, which does not exist`);
    if ('problem' in file) throw new Error(`tools/${ATLASSIAN_SERVER}.json cannot be used: ${file.problem}`);
    const { server } = file;
    if (server.kind !== 'remote') throw new Error(`tools/${ATLASSIAN_SERVER}.json must give the server's "url"`);
    const key = JSON.stringify([server.url, server.headers]);
    if (this.reach?.key !== key) {
      const value = this.choose(server.url, server.headers);
      this.reach = { key, value };
      value.catch(() => {
        if (this.reach?.value === value) this.reach = undefined;
      });
    }
    return this.reach.value;
  }

  private async choose(url: string, headers: Readonly<Record<string, string>>): Promise<Reach> {
    const mcp = this.make.mcp(url, headers);
    try {
      await mcp.connect();
      return { api: mcp };
    } catch (error) {
      if (!(error instanceof McpRefusedError)) throw error;
      const authorization = headers['Authorization'];
      if (authorization === undefined) throw error;
      return { api: this.make.rest(authorization), note: `through Jira's REST API: ${error.message}` };
    }
  }
}
