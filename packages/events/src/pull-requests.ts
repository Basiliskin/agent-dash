/** A Done card's pull request as GitHub sees it now. */
export interface PullRequestView {
  readonly url: string;
  readonly state: 'open' | 'merged' | 'closed';
  /** Whether GitHub can merge it into its base: unknown while GitHub is still working that out. */
  readonly mergeable: 'clean' | 'conflicts' | 'unknown';
  /** The branch it merges into, such as "main". */
  readonly base: string;
  /** Its checks on GitHub, added up: all passed (or there are none), one still running, or one failed. */
  readonly checks: 'passing' | 'pending' | 'failing';
}
