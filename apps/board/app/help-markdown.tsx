'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { articleHref, linkedArticle } from '../lib/help';

interface Props {
  readonly body: string;
  /** Opens a linked article in place; without it, a link goes to the Help page. */
  readonly onOpen?: (id: string) => void;
}

/** An article's Markdown. A link to another article (`auto.md`) opens it; any other link opens in a new tab. */
export function HelpMarkdown({ body, onOpen }: Props): ReactElement {
  const components: Components = {
    a: ({ href = '', children }) => {
      const id = linkedArticle(href);
      if (id === undefined) {
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      }
      return (
        <Link
          href={articleHref(id)}
          onClick={(e) => {
            if (onOpen === undefined) return;
            e.preventDefault();
            onOpen(id);
          }}
        >
          {children}
        </Link>
      );
    },
  };
  return (
    <div className="help-text">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {body}
      </Markdown>
    </div>
  );
}
