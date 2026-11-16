'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactElement } from 'react';
import type { CardTileView } from '@agent-board/events';
import {
  NO_FILTER,
  PULL_REQUEST_CHOICES,
  archiveCount,
  archivedFacts,
  filterArchive,
  pullRequestState,
  type ArchiveFilter,
} from '../../lib/archive';
import { projectFilterChoices, projectNames } from '../../lib/projects';
import { PutAwayButtons } from '../board-tile';
import { serverApi } from '../server-api';
import { useShell } from '../shell-data';
import { usePolling, useServerError } from '../use-polling';
import { useServerAction } from '../use-server-action';
import './archive.css';

/** The archived cards: a search and filters on top, then a row per card with Restore and Delete. */
export function ArchiveView(): ReactElement {
  const shell = useShell();
  const [cards, setCards] = useState<CardTileView[]>();
  const { error, fail } = useServerError();
  const load = useCallback(() => {
    serverApi.archived().then(setCards, fail);
  }, [fail]);
  usePolling(load);
  const server = useServerAction(load);
  const [filter, setFilter] = useState<ArchiveFilter>(NO_FILTER);
  const names = projectNames(shell.projects);
  const shown = filterArchive(cards ?? [], filter, names);
  return (
    <main className="ui archive-page">
      <header className="archive-head">
        <h1>Archive</h1>
        <span className="dim">{cards && archiveCount(shown.length, cards.length)}</span>
      </header>
      <ArchiveFilters filter={filter} onFilter={setFilter} projects={projectFilterChoices(shell.projects)} />
      {(server.error ?? error) !== undefined && <p className="error">{server.error ?? error}</p>}
      {cards?.length === 0 && (
        <p className="hint archive-empty">No archived cards. Archive a Done card from the Board.</p>
      )}
      <ul className="archive-list">
        {shown.map((card) => (
          <li key={card.id} className="archive-row">
            <div className="archive-what">
              <Link href={`/cards/${card.id}`} className="archive-title">
                {card.title}
              </Link>
              <span className="dim">
                {[names.get(card.projectId ?? ''), pullRequestWords(card)].filter(Boolean).join(' · ')}
              </span>
            </div>
            <span className="archive-facts">{archivedFacts(card, shell.now)}</span>
            <div className="archive-actions">
              <PutAwayButtons card={card} server={server} archived />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

const PULL_REQUEST_WORDS = { merged: 'Merged', open: 'Pull request', none: undefined } as const;

/** What came of the card's pull request, as its tile's badge says it. */
function pullRequestWords(card: CardTileView): string | undefined {
  return PULL_REQUEST_WORDS[pullRequestState(card)];
}

interface FiltersProps {
  readonly filter: ArchiveFilter;
  readonly onFilter: (filter: ArchiveFilter) => void;
  readonly projects: readonly { value: string; label: string }[];
}

function ArchiveFilters({ filter, onFilter, projects }: FiltersProps): ReactElement {
  return (
    <div className="archive-filters">
      <input
        type="search"
        aria-label="Search archived cards"
        placeholder="Search by title or project…"
        value={filter.query}
        onChange={(e) => {
          onFilter({ ...filter, query: e.target.value });
        }}
      />
      <select
        aria-label="Project"
        value={filter.project}
        onChange={(e) => {
          onFilter({ ...filter, project: e.target.value });
        }}
      >
        {projects.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Pull request"
        value={filter.pullRequest}
        onChange={(e) => {
          const picked = PULL_REQUEST_CHOICES.find((c) => c.value === e.target.value);
          onFilter({ ...filter, pullRequest: picked?.value ?? 'any' });
        }}
      >
        {PULL_REQUEST_CHOICES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
}
