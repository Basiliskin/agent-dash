'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { HelpArticleView, HelpStepView } from '@agent-board/events';
import { checklistLine, goToPage, helpContents, neighbours, shownArticle, stepsLeft } from '../../lib/help';
import { hashPick } from '../../lib/jump';
import { HelpMarkdown } from '../help-markdown';
import { serverApi } from '../server-api';
import { useServerError } from '../use-polling';
import './help.css';

/**
 * The Help page: a searchable contents list grouped Get started to Reference, and the picked article. Until every
 * step is done, the Getting started checklist sits above the article. The hash names the article: `/help#auto`.
 */
export function HelpView(): ReactElement {
  const { articles, steps, error } = useHelp();
  const [search, setSearch] = useState('');
  const [picked, open] = usePickedArticle();
  const checklistShowing = stepsLeft(steps) > 0;
  const article = shownArticle(articles, picked, checklistShowing);
  return (
    <main className="ui help-page">
      <header className="help-head">
        <h1>Help</h1>
        <span className="dim">Setting up the board and using it</span>
      </header>
      {error && <p className="error">{error}</p>}
      <div className="help-body">
        <Contents articles={articles} search={search} onSearch={setSearch} picked={article?.id} onOpen={open} />
        <div className="help-article">
          {checklistShowing && <Checklist steps={steps} onOpen={open} />}
          {article && <Article article={article} articles={articles} onOpen={open} />}
        </div>
      </div>
    </main>
  );
}

/** The articles and the checklist, empty until they load. */
function useHelp(): { articles: HelpArticleView[]; steps: HelpStepView[]; error: string | undefined } {
  const [articles, setArticles] = useState<HelpArticleView[]>([]);
  const [steps, setSteps] = useState<HelpStepView[]>([]);
  const { error, fail } = useServerError();
  useEffect(() => {
    serverApi.help().then(setArticles, fail);
    serverApi.gettingStarted().then(setSteps, fail);
  }, [fail]);
  return { articles, steps, error };
}

/** The article the hash names, followed through back and forward, and a way to open another. */
function usePickedArticle(): [string | undefined, (id: string) => void] {
  const [picked, setPicked] = useState<string>();
  useEffect(() => {
    const read = () => {
      setPicked(hashPick(window.location.hash));
    };
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    return () => {
      window.removeEventListener('hashchange', read);
      window.removeEventListener('popstate', read);
    };
  }, []);
  const open = useCallback((id: string) => {
    window.history.pushState(window.history.state, '', `#${id}`);
    setPicked(id);
    document.querySelector('.help-article')?.scrollTo(0, 0);
  }, []);
  return [picked, open];
}

interface ContentsProps {
  readonly articles: readonly HelpArticleView[];
  readonly search: string;
  readonly onSearch: (search: string) => void;
  readonly picked: string | undefined;
  readonly onOpen: (id: string) => void;
}

/** The search box, then each group's articles, the picked one marked. */
function Contents({ articles, search, onSearch, picked, onOpen }: ContentsProps): ReactElement {
  const groups = helpContents(articles, search.trim());
  return (
    <nav className="help-contents" aria-label="Help articles">
      <input
        type="search"
        placeholder="Search help"
        aria-label="Search help"
        value={search}
        onChange={(e) => {
          onSearch(e.target.value);
        }}
      />
      {groups.length === 0 && articles.length > 0 && <p className="dim">No article mentions that.</p>}
      {groups.map(({ group, articles: inGroup }) => (
        <section key={group}>
          <h2>{group}</h2>
          {inGroup.map((a) => (
            <button
              key={a.id}
              type="button"
              className={a.id === picked ? 'on' : undefined}
              aria-current={a.id === picked ? 'page' : undefined}
              onClick={() => {
                onOpen(a.id);
              }}
            >
              {a.title}
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
}

/** The Getting started steps, each ticked when the board saw it done, with how far through. */
function Checklist({ steps, onOpen }: { steps: readonly HelpStepView[]; onOpen: (id: string) => void }): ReactElement {
  return (
    <section className="help-checklist" aria-label="Getting started">
      <header>
        <h2>Getting started</h2>
        <span className="dim">{checklistLine(steps)}. This goes away once every step is done.</span>
      </header>
      <ol>
        {steps.map((step) => (
          <li key={step.id} className={step.done ? 'done' : undefined}>
            <span className="help-tick" aria-label={step.done ? 'Done' : 'To do'}>
              {step.done ? '✓' : '○'}
            </span>
            <div>
              <strong>{step.title}</strong>
              {!step.done && <HelpMarkdown body={step.body} onOpen={onOpen} />}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface ArticleProps {
  readonly article: HelpArticleView;
  readonly articles: readonly HelpArticleView[];
  readonly onOpen: (id: string) => void;
}

/** One article: its title with a link to its page, its text, then the previous and next articles. */
function Article({ article, articles, onOpen }: ArticleProps): ReactElement {
  const page = goToPage(article);
  const { previous, next } = neighbours(articles, article.id);
  return (
    <article>
      <header className="help-article-head">
        <h2>{article.title}</h2>
        {page && <Link href={page.href}>Go to {page.label} →</Link>}
      </header>
      <HelpMarkdown body={article.body} onOpen={onOpen} />
      <footer className="help-pager">
        {previous && (
          <button
            type="button"
            onClick={() => {
              onOpen(previous.id);
            }}
          >
            ← {previous.title}
          </button>
        )}
        {next && (
          <button
            type="button"
            className="help-next"
            onClick={() => {
              onOpen(next.id);
            }}
          >
            {next.title} →
          </button>
        )}
      </footer>
    </article>
  );
}
