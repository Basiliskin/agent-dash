'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { AgentView, CapacityView, CardTileView, LessonView, ProjectView, TemplateView } from '@agent-board/events';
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
import { capacityLine } from '../lib/capacity';
import { lessonsToReview } from '../lib/lessons';
import { ANY_PROJECT, defaultProjectId, keepsProject, projectFilterChoices, projectNames } from '../lib/projects';
import { BoardDetail } from './board-detail';
import { BoardTile } from './board-tile';
import { NewCardForm } from './new-card-form';
import { serverApi } from './server-api';
import { useAlerts } from './use-alerts';
import { usePolling, useServerError } from './use-polling';
import './board.css';

/** The cards, capacity and lessons, refreshed every two seconds, and the agents, templates and projects, read once. */
function useBoardData() {
  const [cards, setCards] = useState<CardTileView[]>();
  const [capacity, setCapacity] = useState<CapacityView>();
  const [lessons, setLessons] = useState<LessonView[]>();
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [templates, setTemplates] = useState<TemplateView[]>([]);
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [now, setNow] = useState(() => new Date());
  const { error, fail, clear } = useServerError();

  const refresh = useCallback(() => {
    setNow(new Date());
    serverApi.board().then(setCards, fail);
    serverApi.capacity().then(setCapacity, fail);
    serverApi.lessons().then(setLessons, fail);
  }, [fail]);

  useEffect(() => {
    serverApi.agents().then(setAgents, fail);
    serverApi.templates().then(setTemplates, fail);
    serverApi.projects().then(setProjects, fail);
  }, [fail]);
  usePolling(refresh);

  const act = (action: () => Promise<unknown>, done?: () => void) => {
    clear();
    action().then(() => {
      done?.();
      refresh();
    }, fail);
  };
  return { cards, capacity, lessons, agents, templates, projects, now, error, act };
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
 * The list's project, filter, search and selection. The filter opens on what needs the user; the selection stays in
 * view. The filters count only the picked project's cards.
 */
function useBoardList(allCards: readonly CardTileView[] | undefined) {
  const [project, setProject] = useState(ANY_PROJECT);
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
    setProject,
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
  const list = useBoardList(data.cards);
  const [adding, setAdding] = useState(false);
  const selected = list.cards.find((c) => c.id === list.selectedId);
  return (
    <div className="ui board-page">
      <BoardHeader
        cards={list.cards}
        projects={data.projects}
        list={list}
        capacity={data.capacity}
        lessons={data.lessons}
        onAdd={() => {
          setAdding((open) => !open);
        }}
      />
      {adding && (
        <NewCardForm
          agents={data.agents}
          templates={data.templates}
          projects={data.projects}
          startProject={defaultProjectId(data.projects, list.project)}
          onCreate={(input) => {
            data.act(
              () => serverApi.createCard(input),
              () => {
                setAdding(false);
              },
            );
          }}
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
  readonly projects: readonly ProjectView[];
  readonly list: Pick<
    ReturnType<typeof useBoardList>,
    'project' | 'setProject' | 'filter' | 'setFilter' | 'search' | 'setSearch'
  >;
  readonly capacity: CapacityView | undefined;
  readonly lessons: readonly LessonView[] | undefined;
  readonly onAdd: () => void;
}

/** The project the board shows: all of them, or one. */
function ProjectFilter({ projects, list }: Pick<HeaderProps, 'projects' | 'list'>): ReactElement {
  return (
    <select
      className="project-filter"
      aria-label="Project"
      value={list.project}
      onChange={(e) => {
        list.setProject(e.target.value);
      }}
    >
      {projectFilterChoices(projects).map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

/** The project, the filters with their counts, search, how full the board is, lessons to review, alerts, and the other pages. */
function BoardHeader(props: HeaderProps): ReactElement {
  const counts = filterCounts(props.cards);
  const alertsButton = useAlerts(props.cards, props.lessons ? [...props.lessons] : undefined);
  const toReview = lessonsToReview(props.lessons ?? []);
  return (
    <header className="board-header">
      <strong className="brand">Agent Board</strong>
      <ProjectFilter projects={props.projects} list={props.list} />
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
      <input
        className="search"
        aria-label="Search cards"
        placeholder="Search cards…"
        value={props.list.search}
        onChange={(e) => {
          props.list.setSearch(e.target.value);
        }}
      />
      {props.capacity && <span className="dim">{capacityLine(props.capacity)}</span>}
      {toReview && (
        <Link href="/agents" className="to-review">
          {toReview}
        </Link>
      )}
      {alertsButton}
      <nav className="top-links">
        <Link href="/projects">Projects</Link>
        <Link href="/fleet">Fleet</Link>
        <Link href="/agents">Agents</Link>
        <Link href="/schedules">Schedules</Link>
      </nav>
      <button type="button" className="primary" onClick={props.onAdd}>
        + New card
      </button>
    </header>
  );
}
