import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ISSUE_LABEL } from '../domain/issue-cards.js';
import { IssueTracker, NotOnGitHubError, type TrackedIssue } from '../application/ports.js';

const run = promisify(execFile);

/** Permissions on GitHub that let an account push, so its label counts. */
const WRITERS = new Set(['admin', 'maintain', 'write']);

interface GhIssue {
  number: number;
  title: string;
  body: string | null;
  url: string;
  labels: { name: string }[];
  author: { login: string } | null;
}

/**
 * GitHub Issues on a project's repo, through `gh` run in the project's folder. A repo whose `origin` is not on GitHub
 * has no issues to sync. Only `gh issue comment` writes anything.
 */
export class GhIssueTracker extends IssueTracker {
  /** Each folder's "owner/name", once read. */
  private readonly names = new Map<string, string>();

  constructor(private readonly ghBin: string) {
    super();
  }

  async repo(folder: string): Promise<string> {
    const known = this.names.get(folder);
    if (known !== undefined) return known;
    const origin = await run('git', ['-C', folder, 'remote', 'get-url', 'origin']).then(
      ({ stdout }) => stdout.trim(),
      () => '',
    );
    if (!/github\.com[:/]/.test(origin)) throw new NotOnGitHubError(folder);
    const name = await this.gh(folder, ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).catch(
      (error: unknown) => {
        throw new Error(`gh cannot read the repo: ${(error as Error).message}`);
      },
    );
    this.names.set(folder, name);
    return name;
  }

  async labelled(folder: string): Promise<TrackedIssue[]> {
    const fields = 'number,title,body,url,labels,author';
    const out = await this.gh(folder, [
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
      ...(issue.author ? { author: issue.author.login } : {}),
    }));
  }

  async state(folder: string, issue: number): Promise<{ open: boolean; labels: string[] }> {
    const out = await this.gh(folder, ['issue', 'view', String(issue), '--json', 'state,labels']);
    const { state, labels } = JSON.parse(out) as { state: string; labels: { name: string }[] };
    return { open: state === 'OPEN', labels: labels.map((label) => label.name) };
  }

  async labelledByWriter(folder: string, issue: number): Promise<boolean> {
    const repo = await this.repo(folder);
    const jq = `.[] | select(.event == "labeled" and .label.name == "${ISSUE_LABEL}") | .actor.login`;
    const actors = await this.gh(folder, [
      'api',
      '--paginate',
      `repos/${repo}/issues/${String(issue)}/events`,
      '--jq',
      jq,
    ]);
    const login = actors.split('\n').filter(Boolean).at(-1);
    return login === undefined ? false : this.canWrite(folder, login);
  }

  async canWrite(folder: string, login: string): Promise<boolean> {
    const repo = await this.repo(folder);
    const permission = await this.gh(folder, [
      'api',
      `repos/${repo}/collaborators/${login}/permission`,
      '--jq',
      '.permission',
    ]).catch(() => 'none');
    return WRITERS.has(permission);
  }

  async comment(folder: string, issue: number, body: string): Promise<string> {
    const out = await this.gh(folder, ['issue', 'comment', String(issue), '--body', body]);
    return out.split('\n').at(-1) ?? '';
  }

  private async gh(folder: string, args: string[]): Promise<string> {
    const { stdout } = await run(this.ghBin, args, { cwd: folder, maxBuffer: 16 * 1024 * 1024 });
    return stdout.trim();
  }
}
