import { Injectable } from '@nestjs/common';
import { JIRA_READ_TOOLS } from '../../domain/briefing-prompt.js';
import type { SourceCheck } from '../../domain/briefing.js';
import { ToolServerCatalog, type ToolServer } from '../tool-server-ports.js';
import { GitHubLogin, type SourceProblem } from './ports.js';

/** The tool server file that connects Jira. */
const ATLASSIAN = 'atlassian';

/** What a routine may read now, with the Jira tools it gets. */
export interface RoutineAccess {
  readonly sources: SourceCheck;
  readonly jira?: ToolServer;
}

/** One source: connected, or with why it is not. */
type Source = 'connected' | { readonly state: 'not_connected' | 'failed'; readonly problem: SourceProblem };

/** Looks at which accounts are connected where the board runs, before each briefing. */
@Injectable()
export class RoutineSources {
  constructor(
    private readonly login: GitHubLogin,
    private readonly servers: ToolServerCatalog,
  ) {}

  async check(): Promise<RoutineAccess> {
    const [github, jira] = await Promise.all([this.github(), this.jira()]);
    const checked = [
      { name: 'github' as const, source: github },
      { name: 'jira' as const, source: jira.source },
    ];
    const withState = (state: 'not_connected' | 'failed') =>
      checked.flatMap(({ source }) => (source !== 'connected' && source.state === state ? [source.problem] : []));
    return {
      sources: {
        connected: checked.flatMap(({ name, source }) => (source === 'connected' ? [name] : [])),
        notConnected: withState('not_connected'),
        failed: withState('failed'),
      },
      ...(jira.server === undefined ? {} : { jira: jira.server }),
    };
  }

  private async github(): Promise<Source> {
    const login = await this.login.check();
    if (login === 'connected') return login;
    const what =
      login.state === 'failed' ? `GitHub could not be read: ${login.why}` : `GitHub is not connected: ${login.why}`;
    const steps = [
      'Install the GitHub CLI, gh, if it is missing.',
      'Run gh auth login --hostname github.com in a terminal.',
    ];
    return { state: login.state, problem: { source: 'github', what, steps } };
  }

  private async jira(): Promise<{ source: Source; server?: ToolServer }> {
    const file = (await this.servers.list()).find((f) => f.name === ATLASSIAN);
    if (file === undefined) {
      const what = 'Jira is not connected: there is no tools/atlassian.json.';
      const steps = ['Follow the Jira article on the Help page, which gives the file and the token it needs.'];
      return { source: { state: 'not_connected', problem: { source: 'jira', what, steps } } };
    }
    if ('problem' in file) {
      const steps = ['Fix tools/atlassian.json, or set the variable it names in the env file, then restart the board.'];
      return broken(`Jira could not be read: tools/atlassian.json has a problem: ${file.problem}`, steps);
    }
    const tools = file.server.tools.filter((tool) => JIRA_READ_TOOLS.includes(tool));
    if (tools.length === 0) {
      return broken('Jira could not be read: tools/atlassian.json lists no Jira tool that only reads.', [
        'Add "searchJiraIssuesUsingJql" and "getJiraIssue" to "tools" in tools/atlassian.json.',
      ]);
    }
    return { source: 'connected', server: { ...file.server, tools } };
  }
}

function broken(what: string, steps: string[]): { source: Source } {
  return { source: { state: 'failed', problem: { source: 'jira', what, steps } } };
}
