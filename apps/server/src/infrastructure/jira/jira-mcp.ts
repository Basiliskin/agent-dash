import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { searchPage, type JiraApi, type SearchPage } from './jira-api.js';
import { ISSUE_FIELDS, SEARCH_FIELDS, type RawIssue } from './jira-issues.js';

/** The tools the board calls; with an API token, Atlassian's server may offer none of them. */
export const JIRA_TOOLS = [
  'searchJiraIssuesUsingJql',
  'getJiraIssue',
  'atlassianUserInfo',
  'addOrEditJiraIssueComment',
];

/**
 * Atlassian's MCP server would not take the token, or offers it none of the tools the board calls, so the board reads
 * Jira's REST API instead.
 */
export class McpRefusedError extends Error {
  constructor(reason: string) {
    super(`Atlassian's MCP server refused the connection: ${reason}`);
    this.name = 'McpRefusedError';
  }
}

/**
 * Jira through Atlassian's remote MCP server, as a client of it over streamable HTTP. Its tools answer with JSON text
 * holding `data`. One connection is kept, and made again after a call fails. The site is passed as the tools' cloudId,
 * which takes a site's host name.
 */
export class McpJiraApi implements JiraApi {
  private client: Promise<Client> | undefined;

  constructor(
    private readonly url: string,
    private readonly headers: Readonly<Record<string, string>>,
  ) {}

  async search(site: string, jql: string, next?: string): Promise<SearchPage> {
    return searchPage(
      await this.call('searchJiraIssuesUsingJql', {
        cloudId: site,
        jql,
        fields: SEARCH_FIELDS,
        view: 'evidence',
        maxResults: 100,
        ...(next === undefined ? {} : { nextPageToken: next }),
      }),
    );
  }

  async issue(site: string, key: string): Promise<RawIssue> {
    const args = { cloudId: site, issueIdOrKey: key, fields: ISSUE_FIELDS, expand: 'changelog', view: 'full' };
    return (await this.call('getJiraIssue', args)) as RawIssue;
  }

  async me(): Promise<string> {
    return ((await this.call('atlassianUserInfo', {})) as { accountId: string }).accountId;
  }

  async comment(site: string, key: string, text: string): Promise<string> {
    const answer = (await this.call('addOrEditJiraIssueComment', {
      cloudId: site,
      issueIdOrKey: key,
      commentBody: text,
    })) as { commentId?: string | number; id?: string | number };
    return String(answer.commentId ?? answer.id ?? '');
  }

  /** Connects, or rejects with McpRefusedError when the server will not take the token. */
  connect(): Promise<Client> {
    this.client ??= this.open().catch((error: unknown) => {
      this.client = undefined;
      throw new McpRefusedError((error as Error).message);
    });
    return this.client;
  }

  private async open(): Promise<Client> {
    const client = new Client({ name: 'agent-board', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(this.url), { requestInit: { headers: this.headers } });
    await client.connect(transport);
    const { tools } = await client.listTools();
    const missing = JIRA_TOOLS.filter((name) => !tools.some((tool) => tool.name === name));
    if (missing.length > 0) {
      await client.close();
      throw new Error(`with this token it offers no ${missing.join(', ')}`);
    }
    return client;
  }

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const client = await this.connect();
    try {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { type: string; text?: string }[] | undefined)?.find(
        (c) => c.type === 'text',
      )?.text;
      if (result.isError === true) throw new Error(`Jira's ${name} failed: ${text ?? 'no reason given'}`);
      const parsed = JSON.parse(text ?? '{}') as { data?: unknown };
      return parsed.data ?? parsed;
    } catch (error) {
      // A broken connection is made again at the next call.
      this.client = undefined;
      await client.close().catch(() => undefined);
      throw error;
    }
  }
}
