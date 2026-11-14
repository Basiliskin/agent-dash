import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ISSUE_LABEL } from '../domain/issue-cards.js';
import { IssueTracker, type TrackedIssue } from '../application/ports.js';

const run = promisify(execFile);

/** Permissions on GitHub that let an account push, so its label counts. */
const WRITERS = new Set(['admin', 'maintain', 'write']);

interface GhIssue {
  number: number;
  title: string;
  body: string | null;
  url: string;
  labels: { name: string }[];
}

/**
 * GitHub Issues on the board's repo, through `gh` run in the repo. A repo whose `origin` is not on GitHub has no
 * issues to sync. Only `gh issue comment` writes anything.
 */
export class GhIssueTracker extends IssueTracker {
  private nameWithOwner: string | undefined;

  constructor(
    private readonly ghBin: string,
    private readonly repoPath: string,
  ) {
    super();
  }

  async repo(): Promise<string> {
    if (this.nameWithOwner !== undefined) return this.nameWithOwner;
    const origin = await run('git', ['-C', this.repoPath, 'remote', 'get-url', 'origin']).then(
      ({ stdout }) => stdout.trim(),
      () => '',
    );
    if (!/github\.com[:/]/.test(origin)) throw new Error('The board’s repo has no GitHub origin');
    const name = await this.gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).catch(
      (error: unknown) => {
        throw new Error(`gh cannot read the repo: ${(error as Error).message}`);
      },
    );
    this.nameWithOwner = name;
    return name;
  }

  async labelled(): Promise<TrackedIssue[]> {
    const fields = 'number,title,body,url,labels';
    const out = await this.gh([
      'issue',
      'list',
      '--label',
      ISSUE_LABEL,
      '--state',
      'open',
      '--limit',
      '200',
      '--json',
      fields,
    ]);
    return (JSON.parse(out) as GhIssue[]).map((issue) => ({
      number: issue.number,
      title: issue.title,
      body: issue.body ?? '',
      url: issue.url,
      labels: issue.labels.map((label) => label.name),
    }));
  }

  async state(issue: number): Promise<{ open: boolean; labels: string[] }> {
    const out = await this.gh(['issue', 'view', String(issue), '--json', 'state,labels']);
    const { state, labels } = JSON.parse(out) as { state: string; labels: { name: string }[] };
    return { open: state === 'OPEN', labels: labels.map((label) => label.name) };
  }

  async labelledByWriter(issue: number): Promise<boolean> {
    const repo = await this.repo();
    const jq = `.[] | select(.event == "labeled" and .label.name == "${ISSUE_LABEL}") | .actor.login`;
    const actors = await this.gh(['api', '--paginate', `repos/${repo}/issues/${String(issue)}/events`, '--jq', jq]);
    const login = actors.split('\n').filter(Boolean).at(-1);
    if (login === undefined) return false;
    const permission = await this.gh([
      'api',
      `repos/${repo}/collaborators/${login}/permission`,
      '--jq',
      '.permission',
    ]).catch(() => 'none');
    return WRITERS.has(permission);
  }

  async comment(issue: number, body: string): Promise<string> {
    const out = await this.gh(['issue', 'comment', String(issue), '--body', body]);
    return out.split('\n').at(-1) ?? '';
  }

  private async gh(args: string[]): Promise<string> {
    const { stdout } = await run(this.ghBin, args, { cwd: this.repoPath, maxBuffer: 16 * 1024 * 1024 });
    return stdout.trim();
  }
}
