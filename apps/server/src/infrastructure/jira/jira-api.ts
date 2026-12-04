import { commentDocument, ISSUE_FIELDS, SEARCH_FIELDS, type RawIssue } from './jira-issues.js';

/** A page of a search, and the token for the next page when there is one. */
export interface SearchPage {
  readonly issues: readonly RawIssue[];
  readonly next?: string;
}

/** The four things the board asks of Jira, on one site, such as "acme.atlassian.net". */
export interface JiraApi {
  /** One page of the issues `jql` finds, with the search fields. */
  search(site: string, jql: string, next?: string): Promise<SearchPage>;
  /** One issue's status, labels and creator, with its change history, newest first. */
  issue(site: string, key: string): Promise<RawIssue>;
  /** The account the token belongs to. */
  me(site: string): Promise<string>;
  /** Comments on the issue, and returns the comment's id. */
  comment(site: string, key: string, text: string): Promise<string>;
}

/** A page of search results as both ways into Jira give it, with the token for the next when it is not the last. */
export function searchPage(answer: unknown): SearchPage {
  const page = answer as { issues?: RawIssue[]; nextPageToken?: string; isLast?: boolean };
  const more = page.isLast === false && page.nextPageToken !== undefined;
  return { issues: page.issues ?? [], ...(more ? { next: page.nextPageToken } : {}) };
}

/** Jira Cloud's REST API, version 3, with the same Authorization header as Atlassian's MCP server. */
export class RestJiraApi implements JiraApi {
  constructor(
    private readonly authorization: string,
    private readonly fetchFn: typeof fetch,
    /** The address for a site; tests point it at a local server. */
    private readonly base: (site: string) => string = (site) => `https://${site}`,
  ) {}

  async search(site: string, jql: string, next?: string): Promise<SearchPage> {
    const body = {
      jql,
      fields: SEARCH_FIELDS,
      maxResults: 100,
      ...(next === undefined ? {} : { nextPageToken: next }),
    };
    return searchPage(await this.send(site, 'POST', '/rest/api/3/search/jql', body));
  }

  async issue(site: string, key: string): Promise<RawIssue> {
    const query = `fields=${ISSUE_FIELDS.join(',')}&expand=changelog`;
    return (await this.send(site, 'GET', `/rest/api/3/issue/${encodeURIComponent(key)}?${query}`)) as RawIssue;
  }

  async me(site: string): Promise<string> {
    return ((await this.send(site, 'GET', '/rest/api/3/myself')) as { accountId: string }).accountId;
  }

  async comment(site: string, key: string, text: string): Promise<string> {
    const path = `/rest/api/3/issue/${encodeURIComponent(key)}/comment`;
    return ((await this.send(site, 'POST', path, { body: commentDocument(text) })) as { id: string }).id;
  }

  private async send(site: string, method: string, path: string, body?: object): Promise<unknown> {
    const response = await this.fetchFn(`${this.base(site)}${path}`, {
      method,
      headers: {
        Authorization: this.authorization,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Jira answered ${String(response.status)}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as unknown;
  }
}
