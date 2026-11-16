import type { HelpArticleView, HelpGroup, HelpPageId, HelpStepView } from '@agent-board/events';
import { NAV_PAGES, type NavPage } from './nav';

/** The Help page's address for one article. */
export function articleHref(id: string): string {
  return `/help#${id}`;
}

/** The article a link in an article's body names, `auto.md` or `auto.md#x`; none for any other link. */
export function linkedArticle(href: string): string | undefined {
  return /^([a-z][a-z0-9-]*)\.md(#.*)?$/.exec(href)?.[1];
}

/** True when the article holds every word of the search in its title or text, in any case. */
export function matchesSearch(article: HelpArticleView, search: string): boolean {
  const text = `${article.title}\n${article.body}`.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** One group of the contents and its articles. */
export interface ContentsGroup {
  readonly group: HelpGroup;
  readonly articles: readonly HelpArticleView[];
}

/** The articles that match the search, grouped in the order the groups first appear. */
export function helpContents(articles: readonly HelpArticleView[], search: string): ContentsGroup[] {
  const groups: { group: HelpGroup; articles: HelpArticleView[] }[] = [];
  for (const article of articles.filter((a) => matchesSearch(a, search))) {
    const last = groups.at(-1);
    if (last?.group === article.group) last.articles.push(article);
    else groups.push({ group: article.group, articles: [article] });
  }
  return groups;
}

/** The Getting started article, whose `##` steps the checklist shows. */
const GETTING_STARTED = 'getting-started';

/**
 * The article the Help page shows: the one the hash names, else the first in the contents. With no hash, while the
 * checklist is showing, Getting started is passed over, since the checklist above already shows its steps.
 */
export function shownArticle(
  articles: readonly HelpArticleView[],
  picked: string | undefined,
  checklistShowing: boolean,
): HelpArticleView | undefined {
  const named = articles.find((a) => a.id === picked);
  if (named) return named;
  return checklistShowing ? articles.find((a) => a.id !== GETTING_STARTED) : articles[0];
}

/** The articles a page's `?` drawer shows: those that name it, in contents order. */
export function articlesForPage(articles: readonly HelpArticleView[], page: HelpPageId): HelpArticleView[] {
  return articles.filter((a) => a.pages.includes(page));
}

/** The articles before and after one in the contents, for its previous and next links. */
export function neighbours(
  articles: readonly HelpArticleView[],
  id: string,
): { previous?: HelpArticleView; next?: HelpArticleView } {
  const at = articles.findIndex((a) => a.id === id);
  if (at < 0) return {};
  const previous = articles[at - 1];
  const next = articles[at + 1];
  return { ...(previous && { previous }), ...(next && { next }) };
}

/** Where an article's "Go to" link leads: the first page it names. */
export function goToPage(article: HelpArticleView): NavPage | undefined {
  return NAV_PAGES.find((p) => p.id === article.pages[0]);
}

/** The steps still to do, optional ones left out. The checklist shows until this is 0. */
export function stepsLeft(steps: readonly HelpStepView[]): number {
  return steps.filter((s) => !s.done && !s.optional).length;
}

/** How far through the checklist, such as "2 of 5 done", optional steps left out. */
export function checklistLine(steps: readonly HelpStepView[]): string {
  const required = steps.filter((s) => !s.optional);
  return `${String(required.length - stepsLeft(steps))} of ${String(required.length)} done`;
}
