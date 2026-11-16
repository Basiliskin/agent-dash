'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactElement } from 'react';
import type { HelpArticleView, HelpPageId } from '@agent-board/events';
import { articleHref, articlesForPage } from '../lib/help';
import { NAV_PAGES, activePage } from '../lib/nav';
import { HelpMarkdown } from './help-markdown';
import { serverApi } from './server-api';
import { useModal } from './use-modal';
import { useServerError } from './use-polling';
import './help/help.css';

/**
 * "? Help on this page" in the sidebar, on every page but Help ("?" when the sidebar is slim). It opens a drawer with
 * the help articles for the page, the same ones the Help page shows, each opening in place.
 */
export function HelpDrawer({ slim }: { readonly slim: boolean }): ReactElement | null {
  const page = activePage(usePathname());
  const [open, setOpen] = useState(false);
  if (page === 'help') return null;
  return (
    <>
      <button
        type="button"
        className="link-button"
        title="Help on this page"
        onClick={() => {
          setOpen(true);
        }}
      >
        {slim ? '?' : '? Help on this page'}
      </button>
      {open && (
        <Drawer
          page={page}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** The drawer itself: Esc or a click beside it closes it. */
function Drawer({ page, onClose }: { page: HelpPageId; onClose: () => void }): ReactElement {
  const modal = useModal(onClose);
  const [articles, setArticles] = useState<HelpArticleView[]>();
  const [shown, setShown] = useState<string>();
  const { error, fail } = useServerError();
  useEffect(() => {
    serverApi.help().then(setArticles, fail);
  }, [fail]);
  const router = useRouter();
  const label = NAV_PAGES.find((p) => p.id === page)?.label;
  const forPage = articlesForPage(articles ?? [], page);
  // A link to an article this page's drawer has opens it here; any other opens on the Help page.
  const openLinked = (id: string) => {
    if (forPage.some((a) => a.id === id)) {
      setShown(id);
      return;
    }
    onClose();
    router.push(articleHref(id));
  };
  return (
    <dialog className="ui help-drawer" aria-label={`Help: ${String(label)}`} {...modal}>
      <header>
        <h2>Help: {label}</h2>
        <button type="button" className="help-close" aria-label="Close help" onClick={onClose}>
          ×
        </button>
      </header>
      {error && <p className="error">{error}</p>}
      {articles && forPage.length === 0 && <p className="dim">No article is about this page yet.</p>}
      {forPage.map((article) => (
        <DrawerArticle
          key={article.id}
          article={article}
          shown={article.id === shown}
          onShow={setShown}
          onOpen={openLinked}
          onClose={onClose}
        />
      ))}
      <footer>
        <Link href="/help" onClick={onClose}>
          Open the full help →
        </Link>
      </footer>
    </dialog>
  );
}

interface ArticleProps {
  readonly article: HelpArticleView;
  readonly shown: boolean;
  readonly onShow: (id: string) => void;
  readonly onOpen: (id: string) => void;
  readonly onClose: () => void;
}

/** One article, folded to its title until it is clicked, with a link to it on the Help page. */
function DrawerArticle({ article, shown, onShow, onOpen, onClose }: ArticleProps): ReactElement {
  return (
    <details
      open={shown}
      onToggle={(e) => {
        if (e.currentTarget.open) onShow(article.id);
      }}
    >
      <summary>{article.title}</summary>
      <HelpMarkdown body={article.body} onOpen={onOpen} />
      <Link href={articleHref(article.id)} onClick={onClose}>
        Open on the Help page →
      </Link>
    </details>
  );
}
