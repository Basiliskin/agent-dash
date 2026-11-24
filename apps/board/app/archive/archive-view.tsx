'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactElement } from 'react';
import type { CardTileView } from '@agent-board/events';
import {
  ARCHIVED_WHEN_CHOICES,
  NO_FILTER,
  PULL_REQUEST_CHOICES,
  archiveCount,
  archivedFacts,
  countOf,
  deleteManyQuestion,
  filterArchive,
  pickedShown,
  pullRequestState,
  togglePicked,
  type ArchiveFilter,
} from '../../lib/archive';
import { projectNames, projectTags, type ProjectTag } from '../../lib/projects';
import { ActButton } from '../act-button';
import { PutAwayButtons } from '../board-tile';
import { ProjectPill } from '../project-pill';
import { ConfirmButton } from '../confirm-button';
import { serverApi } from '../server-api';
import { useShell } from '../shell-data';
import { usePolling, useServerError } from '../use-polling';
import { useServerAction, type ServerAction } from '../use-server-action';
import './archive.css';

/**
 * The archived cards: a search and filters on top, then a row per card with Restore and Delete. Only the project
 * picked in the sidebar shows.
 */
export function ArchiveView(): ReactElement {
  const shell = useShell();
  const { cards, error, server } = useArchived();
  const [filter, setFilter] = useState<ArchiveFilter>(NO_FILTER);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const names = projectNames(shell.projects);
  const tags = projectTags(shell.projects);
  const shown = filterArchive(cards ?? [], { ...filter, project: shell.project }, names, shell.now);
  const problem = server.error ?? error;
  return (
    <main className="ui archive-page">
      <header className="archive-head">
        <h1>Archive</h1>
        <span className="dim">{cards && archiveCount(shown.length, cards.length)}</span>
      </header>
      <ArchiveFilters filter={filter} onFilter={setFilter} />
      {problem !== undefined && <p className="error">{problem}</p>}
      {cards?.length === 0 && (
        <p className="hint archive-empty">No archived cards. Archive a Done card from the Board.</p>
      )}
      {shown.length > 0 && <BulkBar shown={shown} picked={picked} onPick={setPicked} server={server} />}
      <ul className="archive-list">
        {shown.map((card) => (
          <ArchiveRow
            key={card.id}
            card={card}
            project={tags.get(card.projectId ?? '')}
            picked={picked.has(card.id)}
            onPick={() => {
              setPicked(togglePicked(picked, card.id));
            }}
            now={shell.now}
            server={server}
          />
        ))}
      </ul>
    </main>
  );
}

/** The archived cards, read again every two seconds and after every action. */
function useArchived(): { cards: CardTileView[] | undefined; error: string | undefined; server: ServerAction } {
  const [cards, setCards] = useState<CardTileView[]>();
  const { error, fail } = useServerError();
  const load = useCallback(() => {
    serverApi.archived().then(setCards, fail);
  }, [fail]);
  usePolling(load);
  return { cards, error, server: useServerAction(load) };
}

interface RowProps {
  readonly card: CardTileView;
  readonly project: ProjectTag | undefined;
  readonly picked: boolean;
  readonly onPick: () => void;
  readonly now: Date;
  readonly server: ServerAction;
}

function ArchiveRow({ card, project, picked, onPick, now, server }: RowProps): ReactElement {
  return (
    <li className="archive-row">
      <input type="checkbox" aria-label={`Pick ${card.title}`} checked={picked} onChange={onPick} />
      <div className="archive-what">
        <Link href={`/cards/${card.id}`} className="archive-title">
          {card.title}
        </Link>
        <span className="dim">
          {project && <ProjectPill tag={project} />}
          {pullRequestWords(card)}
        </span>
      </div>
      <span className="archive-facts">{archivedFacts(card, now)}</span>
      <div className="archive-actions">
        <PutAwayButtons card={card} server={server} archived />
      </div>
    </li>
  );
}

const PULL_REQUEST_WORDS = { merged: 'Merged', open: 'Pull request', none: undefined } as const;

/** What came of the card's pull request, as its tile's badge says it. */
function pullRequestWords(card: CardTileView): string | undefined {
  return PULL_REQUEST_WORDS[pullRequestState(card)];
}

interface BulkBarProps {
  readonly shown: readonly CardTileView[];
  readonly picked: ReadonlySet<string>;
  readonly onPick: (picked: ReadonlySet<string>) => void;
  readonly server: ServerAction;
}

/** Picks every shown card at once, and acts on the picked ones. */
function BulkBar({ shown, picked, onPick, server }: BulkBarProps): ReactElement {
  const chosen = pickedShown(shown, picked);
  const allPicked = chosen.length === shown.length;
  return (
    <div className="archive-bulk">
      <label>
        <input
          type="checkbox"
          checked={allPicked}
          onChange={() => {
            onPick(allPicked ? new Set() : new Set(shown.map((card) => card.id)));
          }}
        />
        {chosen.length === 0 ? 'Pick all shown' : `${countOf(chosen.length)} picked`}
      </label>
      {chosen.length > 0 && (
        <BulkActions
          cards={chosen}
          server={server}
          onDone={() => {
            onPick(new Set());
          }}
        />
      )}
    </div>
  );
}

interface BulkProps {
  readonly cards: readonly CardTileView[];
  readonly server: ServerAction;
  readonly onDone: () => void;
}

/** Restore or Delete for every picked card at once. Delete asks first and has no Undo. */
function BulkActions({ cards, server, onDone }: BulkProps): ReactElement {
  const ids = cards.map((card) => card.id);
  return (
    <>
      <ActButton
        server={server}
        id="restore-picked"
        label={`Restore ${countOf(ids.length)}`}
        busyLabel="Restoring…"
        toast={`Restored ${countOf(ids.length)} to the Board`}
        undo={{ call: () => serverApi.archiveMany(ids, true), toast: 'Archived again' }}
        call={() => serverApi.archiveMany(ids, false)}
        done={onDone}
      />
      <ConfirmButton
        label={`Delete ${countOf(ids.length)}`}
        ask={deleteManyQuestion(cards)}
        busy={server.busy}
        onYes={() => {
          server.act(() => serverApi.deleteMany(ids), {
            key: 'delete-picked',
            toast: `Deleted ${countOf(ids.length)} for good`,
            done: onDone,
          });
        }}
      />
    </>
  );
}

interface FiltersProps {
  readonly filter: ArchiveFilter;
  readonly onFilter: (filter: ArchiveFilter) => void;
}

/** The search and the page's own filters; the project is picked in the sidebar, for every page. */
function ArchiveFilters({ filter, onFilter }: FiltersProps): ReactElement {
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
      <Choice
        label="Pull request"
        value={filter.pullRequest}
        choices={PULL_REQUEST_CHOICES}
        onPick={(pullRequest) => {
          onFilter({ ...filter, pullRequest });
        }}
      />
      <Choice
        label="Archived when"
        value={filter.archived}
        choices={ARCHIVED_WHEN_CHOICES}
        onPick={(archived) => {
          onFilter({ ...filter, archived });
        }}
      />
    </div>
  );
}

interface ChoiceProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly choices: readonly { value: T; label: string }[];
  readonly onPick: (value: T) => void;
}

/** A select over fixed choices; it only ever picks one of them. */
function Choice<T extends string>({ label, value, choices, onPick }: ChoiceProps<T>): ReactElement {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => {
        const picked = choices.find((c) => c.value === e.target.value);
        if (picked) onPick(picked.value);
      }}
    >
      {choices.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}
