/** Help: the articles in `docs/help/` and the Getting started checklist, as the board shows them. Types only. */

/** Where an article sits in the Help page's contents, in this order. */
export type HelpGroup = 'Get started' | 'Set up' | 'Use' | 'Automate' | 'Fix' | 'Reference';

/** A sidebar page whose `?` drawer can show an article. */
export type HelpPageId =
  'board' | 'routines' | 'archive' | 'projects' | 'fleet' | 'stats' | 'agents' | 'schedules' | 'settings';

/** One help article: its id is its file's name without `.md`. Its body is Markdown, header left out. */
export interface HelpArticleView {
  id: string;
  title: string;
  group: HelpGroup;
  /** Its place in the whole list, lowest first. */
  order: number;
  /** The pages whose `?` drawer shows it; the first is where its "Go to" link leads. */
  pages: HelpPageId[];
  body: string;
}

/** One step of the Getting started checklist, a `##` heading of `getting-started.md`, and whether it is done. */
export interface HelpStepView {
  /** The heading as a slug. */
  id: string;
  title: string;
  body: string;
  /** The board saw it done: Claude Code answers, a project exists, a card was made, started or reviewed. */
  done: boolean;
  /** The checklist is finished without it, such as connecting GitHub. */
  optional: boolean;
}
