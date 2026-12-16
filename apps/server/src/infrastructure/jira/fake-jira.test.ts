// A Jira Cloud site on a local port for the integration tests: Jira's REST API under /rest/api/3, and Atlassian's MCP
// server's four tools the board calls under /mcp, both reading the same issues. Not a test suite itself.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { RawHistory, RawIssue } from './jira-issues.js';
import { JIRA_TOOLS } from './jira-mcp.js';

/** A issue on the fake site. The REST API gives its description as a document tree, the MCP server as text. */
export interface FakeJiraIssue {
  key: string;
  summary: string;
  description: string;
  labels: string[];
  done?: boolean;
  creator: string;
  histories?: RawHistory[];
  /** How many changes the issue really has, when more than the answer holds, as when Jira cuts it to 100. */
  changeCount?: number;
}

export const ME = 'acc-me';
export const AUTHORIZATION = `Basic ${Buffer.from('me@acme.com:t0k').toString('base64')}`;

export interface FakeJiraSite {
  url: string;
  issues: FakeJiraIssue[];
  /** Comments posted, through either way in. */
  comments: { key: string; text: string; via: 'rest' | 'mcp' }[];
  /** Searches made, with the JQL. */
  searches: { jql: string; via: 'rest' | 'mcp' }[];
  /** Makes /mcp answer 401, as when the org has not allowed API tokens there. */
  mcpRefuses: boolean;
  /** Makes /mcp take the token but offer none of Jira's tools, as Atlassian's server does for some API tokens. */
  mcpWithoutJira: boolean;
  /** Issues per search page. */
  pageSize: number;
  close(): Promise<void>;
}

/** Starts the fake site; close it when done. */
export async function fakeJiraSite(issues: FakeJiraIssue[] = []): Promise<FakeJiraSite> {
  const site: Omit<FakeJiraSite, 'url' | 'close'> = {
    issues,
    comments: [],
    searches: [],
    mcpRefuses: false,
    mcpWithoutJira: false,
    pageSize: 100,
  };
  const server: Server = createServer((req, res) => {
    void handle(site, req, res).catch((error: unknown) => {
      res.writeHead(500).end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return Object.assign(site, {
    url: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  });
}

async function handle(site: Omit<FakeJiraSite, 'url' | 'close'>, req: IncomingMessage, res: ServerResponse) {
  if (req.headers.authorization !== AUTHORIZATION) return void res.writeHead(401).end('{"message":"bad token"}');
  const body = await readBody(req);
  if (req.url?.startsWith('/mcp')) {
    if (site.mcpRefuses) return void res.writeHead(401).end('{"error":"API tokens are not allowed"}');
    return mcp(site, req, res, body);
  }
  const answer = rest(site, req.method ?? 'GET', req.url ?? '/', body);
  res.writeHead(answer === undefined ? 404 : 200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(answer ?? { errorMessages: ['not found'] }));
}

function rest(site: Omit<FakeJiraSite, 'url' | 'close'>, method: string, url: string, body: unknown): unknown {
  const path = url.split('?')[0] ?? '';
  if (method === 'GET' && path === '/rest/api/3/myself') return { accountId: ME };
  if (method === 'POST' && path === '/rest/api/3/search/jql') return restSearch(site, body);
  const key = decodeURIComponent(/\/issue\/([^/]+)/.exec(path)?.[1] ?? '');
  const issue = site.issues.find((t) => t.key === key);
  if (!issue) return undefined;
  return method === 'POST' ? restComment(site, key, body) : full(issue);
}

function restSearch(site: Omit<FakeJiraSite, 'url' | 'close'>, body: unknown): unknown {
  const { jql, nextPageToken } = body as { jql: string; nextPageToken?: string };
  site.searches.push({ jql, via: 'rest' });
  return search(site, Number(nextPageToken ?? 0), (t) => ({ type: 'doc', content: paragraphs(t.description) }));
}

function restComment(site: Omit<FakeJiraSite, 'url' | 'close'>, key: string, body: unknown): unknown {
  const doc = (body as { body: { content: { content: { text: string }[] }[] } }).body;
  site.comments.push({ key, text: doc.content.flatMap((p) => p.content.map((c) => c.text)).join(''), via: 'rest' });
  return { id: '100' };
}

function search(
  site: Omit<FakeJiraSite, 'url' | 'close'>,
  from: number,
  description: (t: FakeJiraIssue) => unknown,
): unknown {
  const open = site.issues.filter((t) => t.labels.includes('agent-board') && t.done !== true);
  const page = open.slice(from, from + site.pageSize);
  const more = from + site.pageSize < open.length;
  return {
    issues: page.map((t) => ({
      key: t.key,
      fields: { summary: t.summary, description: description(t), labels: t.labels, status: status(t) },
    })),
    isLast: !more,
    ...(more ? { nextPageToken: String(from + site.pageSize) } : {}),
  };
}

function full(t: FakeJiraIssue): RawIssue {
  return {
    key: t.key,
    fields: { labels: t.labels, status: status(t), creator: { accountId: t.creator } },
    changelog: { histories: t.histories ?? [], total: t.changeCount ?? t.histories?.length ?? 0 },
  };
}

function status(t: FakeJiraIssue) {
  return { name: t.done ? 'Done' : 'To Do', statusCategory: t.done ? { key: 'done', name: 'Done' } : { key: 'new' } };
}

function paragraphs(text: string) {
  return text.split('\n').map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }));
}

/** Each MCP request gets its own server, as a stateless streamable HTTP server does. */
async function mcp(
  site: Omit<FakeJiraSite, 'url' | 'close'>,
  req: IncomingMessage,
  res: ServerResponse,
  body: unknown,
) {
  const server = new McpServer({ name: 'fake-atlassian', version: '1' }, { capabilities: { tools: {} } });
  const names = site.mcpWithoutJira ? ['getTeamworkGraphContext'] : [...JIRA_TOOLS, 'getTeamworkGraphContext'];
  const tools = names.map((name) => ({ name, inputSchema: { type: 'object' as const } }));
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.server.setRequestHandler(CallToolRequestSchema, (request) => {
    const args = (request.params.arguments ?? {}) as Record<string, string>;
    const data = tool(site, request.params.name, args);
    if (data === undefined)
      return { content: [{ type: 'text', text: `No such issue ${args['issueIdOrKey'] ?? ''}` }], isError: true };
    return { content: [{ type: 'text', text: JSON.stringify({ data }) }] };
  });
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}

function tool(site: Omit<FakeJiraSite, 'url' | 'close'>, name: string, args: Record<string, string>): unknown {
  if (name === 'atlassianUserInfo') return { accountId: ME };
  if (name === 'searchJiraIssuesUsingJql') {
    site.searches.push({ jql: args['jql'] ?? '', via: 'mcp' });
    return search(site, Number(args['nextPageToken'] ?? 0), (t) => t.description);
  }
  const issue = site.issues.find((t) => t.key === args['issueIdOrKey']);
  if (!issue) return undefined;
  if (name === 'addOrEditJiraIssueComment') {
    site.comments.push({ key: issue.key, text: args['commentBody'] ?? '', via: 'mcp' });
    return { commentId: '200' };
  }
  return full(issue);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? undefined : (JSON.parse(text) as unknown);
}
