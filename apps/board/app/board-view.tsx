'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { AgentView, CardTileView, TemplateView } from '@agent-board/events';
import {
  BOARD_FILTERS,
  cardAction,
  filterCounts,
  initialFilter,
  listGroups,
  moveSelection,
  type BoardFilter,
  type CardAction,
  type CardGroup,
} from '../lib/board';
import type { NewCardInput } from '../lib/new-card';
import { ANY_PROJECT, defaultProjectId, keepsProject, pickedProjectName, projectNames } from '../lib/projects';
import { BoardDetail } from './board-detail';
import { BoardTile } from './board-tile';
import { NewCardForm } from './new-card-form';
import { serverApi } from './server-api';
import { useShell } from './shell-data';
import { useServerError } from './use-polling';
import './board.css';

/** The shared cards and projects, and the agents and templates, read once. */
function useBoardData() {
  const shell = useShell();
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [templates, setTemplates] = useState<TemplateView[]>([]);
  const { fail, clearError, refresh } = shell;

  useEffect(() => {
    serverApi.agents().then(setAgents, fail);
    serverApi.templates().then(setTemplates, fail);
  }, [fail]);

  const act = (action: () => Promise<unknown>, done?: () => void) => {
    clearError();
    action().then(() => {
      done?.();
      refresh();
    }, fail);
  };
  return { ...shell, agents, templates, act };
}

/** The ↑ and ↓ keys move the selection through the list, except while typing. */
function useArrowKeys(ids: readonly string[], selected: string | undefined, select: (id: string) => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
      const next = moveSelection(ids, selected, event.key === 'ArrowDown' ? 1 : -1);
      if (next === undefined) return;
      event.preventDefault();
      select(next);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [ids, selected, select]);
}

/**
 * The list's filter, search and selection, over the project picked in the sidebar. The filter opens on what needs the
 * user; the selection stays in view. The filters count only the picked project's cards.
 */
function useBoardList(allCards: readonly CardTileView[] | undefined, project: string) {
  const cards = allCards?.filter((c) => keepsProject(c, project));
  const [chosenFilter, setFilter] = useState<BoardFilter>();
  useEffect(() => {
    if (cards && chosenFilter === undefined) setFilter(initialFilter(cards));
  }, [cards, chosenFilter]);
  const [search, setSearch] = useState('');
  const [chosenId, setSelected] = useState<string>();
  const filter = chosenFilter ?? 'all';
  const groups = listGroups(cards ?? [], filter, search);
  const ids = groups.flatMap((g) => g.cards.map((c) => c.id));
  const selectedId = chosenId !== undefined && ids.includes(chosenId) ? chosenId : ids[0];
  useArrowKeys(ids, selectedId, setSelected);
  return {
    project,
    cards: cards ?? [],
    filter,
    setFilter,
    search,
    setSearch,
    groups,
    selectedId,
    setSelected,
  };
}

/** The server call behind each tile's quick action. */
const QUICK_CALLS: Record<CardAction['kind'], ((id: string) => Promise<unknown>) | undefined> = {
  ready: (id) => serverApi.moveToReady(id),
  approve: (id) => serverApi.approve(id),
  kill: (id) => serverApi.kill(id),
  none: undefined,
};

/**
 * The New Card dialog: whether it is shown, and its own add's error, cleared when it opens, so it never shows
 * polling or older action errors from the page behind it.
 */
function useAdding(refresh: () => void) {
  const [shown, setShown] = useState(false);
  const { error, fail, clear } = useServerError();
  const close = () => {
    setShown(false);
  };
  const open = () => {
    clear();
    setShown(true);
  };
  const create = (input: NewCardInput) => {
    clear();
    serverApi.createCard(input).then(() => {
      close();
      refresh();
    }, fail);
  };
  return { shown, error, open, close, create };
}

/** Runs a tile's quick action, if it has one. */
function quickAction(act: (action: () => Promise<unknown>) => void): (card: CardTileView) => void {
  return (card) => {
    const call = QUICK_CALLS[cardAction(card).kind];
    if (call) act(() => call(card.id));
  };
}

/** The board: what needs the user first, every card as a tile grouped by column, and the selected card beside it. */
export function BoardView(): ReactElement {
  const data = useBoardData();
  const list = useBoardList(data.cards, data.project);
  const adding = useAdding(data.refresh);
  const selected = list.cards.find((c) => c.id === list.selectedId);
  return (
    <div className="ui board-page">
      <BoardHeader
        cards={list.cards}
        list={list}
        project={data.slim ? pickedProjectName(data.projects, data.project) : undefined}
        onShowAllProjects={() => {
          data.setProject(ANY_PROJECT);
        }}
        onAdd={adding.open}
      />
      {adding.shown && (
        <NewCardForm
          agents={data.agents}
          templates={data.templates}
          projects={data.projects}
          startProject={defaultProjectId(data.projects, list.project)}
          error={adding.error}
          onCreate={adding.create}
          onClose={adding.close}
        />
      )}
      {data.error && <p className="error">{data.error}</p>}
      <main className="board-split">
        <CardList
          groups={list.groups}
          names={projectNames(data.projects)}
          selectedId={list.selectedId}
          now={data.now}
          loaded={data.cards !== undefined}
          onSelect={list.setSelected}
          onAction={quickAction(data.act)}
        />
        {selected && <BoardDetail tile={selected} now={data.now} act={data.act} />}
      </main>
    </div>
  );
}

interface CardListProps {
  readonly groups: readonly CardGroup[];
  readonly names: ReadonlyMap<string, string>;
  readonly selectedId: string | undefined;
  readonly now: Date;
  readonly loaded: boolean;
  readonly onSelect: (id: string) => void;
  readonly onAction: (card: CardTileView) => void;
}

/** The kept cards as tiles, under a heading for each column. */
function CardList({ groups, names, selectedId, now, loaded, onSelect, onAction }: CardListProps): ReactElement {
  return (
    <div className="board-list">
      {groups.map((group) => (
        <section key={group.column} aria-label={group.label}>
          <h2 className="group-heading">
            {group.label} <span>{group.cards.length}</span>
          </h2>
          {group.cards.map((card) => (
            <BoardTile
              key={card.id}
              card={card}
              project={card.projectId === undefined ? undefined : names.get(card.projectId)}
              selected={card.id === selectedId}
              now={now}
              onSelect={onSelect}
              onAction={onAction}
            />
          ))}
        </section>
      ))}
      {loaded && groups.length === 0 && <p className="empty">Nothing here.</p>}
    </div>
  );
}

interface HeaderProps {
  readonly cards: readonly CardTileView[];
  readonly list: Pick<ReturnType<typeof useBoardList>, 'filter' | 'setFilter' | 'search' | 'setSearch'>;
  /** The picked project's name, shown while the sidebar is slim and hides its picker. */
  readonly project: string | undefined;
  readonly onShowAllProjects: () => void;
  readonly onAdd: () => void;
}

/**
 * The filters with their counts, search, and a new card. The pages, project and capacity are in the sidebar; while
 * it is slim, a picked project shows here as a chip that × removes.
 */
function BoardHeader(props: HeaderProps): ReactElement {
  const counts = filterCounts(props.cards);
  return (
    <header className="board-header">
      <div className="filters" role="group" aria-label="Filter">
        {BOARD_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={f.id === props.list.filter}
            onClick={() => {
              props.list.setFilter(f.id);
            }}
          >
            {f.label} <span>{counts[f.id]}</span>
          </button>
        ))}
      </div>
      {props.project !== undefined && (
        <span className="project-chip">
          Project: <strong title={props.project}>{props.project}</strong>
          <button
            type="button"
            aria-label="Show all projects"
            title="Show all projects"
            onClick={props.onShowAllProjects}
          >
            ×
          </button>
        </span>
      )}
      <input
        className="search"
        aria-label="Search cards"
        placeholder="Search cards…"
        value={props.list.search}
        onChange={(e) => {
          props.list.setSearch(e.target.value);
        }}
      />
      <button type="button" className="primary" onClick={props.onAdd}>
        + New card
      </button>
    </header>
  );
}
