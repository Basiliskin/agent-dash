import type { HelpArticleView, HelpGroup, HelpPageId, HelpStepView } from '@agent-board/events';

/** The groups of the Help page's contents, in order. */
const HELP_GROUPS: readonly HelpGroup[] = ['Get started', 'Set up', 'Use', 'Automate', 'Fix', 'Reference'];

const HELP_PAGES: readonly HelpPageId[] = [
  'board',
  'routines',
  'archive',
  'projects',
  'fleet',
  'stats',
  'agents',
  'schedules',
  'settings',
];

/** The article that is the Getting started checklist. */
export const GETTING_STARTED = 'getting-started';

/** An article's id: its file's name without `.md`. */
export const ARTICLE_ID = /^[a-z][a-z0-9-]*$/;

/**
 * Reads one article file: a header between `---` lines with `title`, `group`, `order` and optionally `pages`, then the
 * Markdown body. Throws, naming the file, when the header is missing or a field is wrong.
 */
export function parseArticle(id: string, text: string): HelpArticleView {
  const where = `docs/help/${id}.md`;
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (match === null) throw new Error(`${where} needs a header between --- lines`);
  const [header, body] = match.slice(1) as [string, string];
  const fields = new Map(
    header.split(/\r?\n/).flatMap((line) => {
      const field = /^([a-z]+):\s*(.*)$/.exec(line.trim());
      return field === null ? [] : [field.slice(1) as [string, string]];
    }),
  );
  const title = fields.get('title')?.trim() ?? '';
  if (title === '') throw new Error(`${where} needs "title"`);
  const group = fields.get('group')?.trim() as HelpGroup;
  if (!HELP_GROUPS.includes(group)) throw new Error(`${where}: "group" is one of ${HELP_GROUPS.join(', ')}`);
  const order = fields.get('order')?.trim() ?? '';
  if (!/^\d+$/.test(order)) throw new Error(`${where}: "order" is a whole number`);
  return { id, title, group, order: Number(order), pages: articlePages(where, fields.get('pages')), body: body.trim() };
}

/** The `pages` field's pages, comma-separated; none when it is left out. */
function articlePages(where: string, field = ''): HelpPageId[] {
  const pages = field.split(',').flatMap((p) => (p.trim() === '' ? [] : [p.trim()]));
  const unknown = pages.find((p) => !HELP_PAGES.includes(p as HelpPageId));
  if (unknown !== undefined) {
    throw new Error(`${where}: "${unknown}" is not a page; pick from ${HELP_PAGES.join(', ')}`);
  }
  return pages as HelpPageId[];
}

/** Every article in contents order: by `order`, then by id. */
export function sortArticles(articles: readonly HelpArticleView[]): HelpArticleView[] {
  return [...articles].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** A heading as a step id: lower case, words joined by `-`, such as "github-is-connected-optional". */
export function slug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** What the board knows that ticks the checklist's steps. */
export interface SetupFacts {
  /** `claude` answers on the server's PATH. */
  readonly claude: boolean;
  /** `gh` is logged in. */
  readonly github: boolean;
  readonly projects: number;
  /** A card was ever made, a task ever started, a card ever reached Done. */
  readonly cardMade: boolean;
  readonly taskStarted: boolean;
  readonly cardReviewed: boolean;
}

/** Which fact ticks each step, by the step's id. A step not listed here is never ticked. */
const STEP_CHECKS: Readonly<Record<string, (facts: SetupFacts) => boolean>> = {
  'claude-code-is-installed-and-logged-in': (f) => f.claude,
  'a-project-is-set-up': (f) => f.projects > 0,
  'github-is-connected-optional': (f) => f.github,
  'make-your-first-card': (f) => f.cardMade,
  'move-it-to-ready-and-watch-it-run': (f) => f.taskStarted,
  'review-what-it-did': (f) => f.cardReviewed,
};

/** The step ids the board can tick. */
export const CHECKED_STEPS: readonly string[] = Object.keys(STEP_CHECKS);

/**
 * The checklist's steps: each `##` heading of its body and the text under it, done by what the board knows. A step
 * whose heading ends in "(optional)" does not keep the checklist open.
 */
export function checklist(body: string, facts: SetupFacts): HelpStepView[] {
  return body
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [heading = '', ...rest] = section.split('\n');
      const title = heading.trim();
      const id = slug(title);
      return {
        id,
        title,
        body: rest.join('\n').trim(),
        done: STEP_CHECKS[id]?.(facts) ?? false,
        optional: /\(optional\)$/i.test(title),
      };
    });
}
