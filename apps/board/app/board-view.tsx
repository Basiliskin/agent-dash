'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { AgentView, CardTileView, TemplateView } from '@agent-board/events';
import {
  BOARD_FILTERS,
  filterCounts,
  filterDot,
  initialFilter,
  listGroups,
  moveSelection,
  RUNNING_VIEWS,
  type BoardFilter,
  type CardGroup,
  type RunningView,
} from '../lib/board';
import { ANY_PROJECT, defaultProjectId, keepsProject, pickedProjectName, projectNames } from '../lib/projects';
import { archiveMergedLabel, countOf, mergedCards } from '../lib/archive';
import { ActButton } from './act-button';
import { BoardDetail } from './board-detail';
import { BoardTile } from './board-tile';
import { JumpButton } from './jump';
import { NewCardForm } from './new-card-form';
import { serverApi } from './server-api';
import { useShell } from './shell-data';
import { useServerAction, type ServerAction } from './use-server-action';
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

  const server = useServerAction(() => {
    clearError();
    refresh();
  });
  return { ...shell, agents, templates, setTemplates, server };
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
 * The list's filter and selection, over the project picked in the sidebar. The filter opens on what needs the
 * user; the selection stays in view. The filters count only the picked project's cards.
 */
function useBoardList(allCards: readonly CardTileView[] | undefined, project: string) {
  const cards = allCards?.filter((c) => keepsProject(c, project));
  const [chosenFilter, setFilter] = useState<BoardFilter>();
  useEffect(() => {
    if (cards && chosenFilter === undefined) setFilter(initialFilter(cards));
  }, [cards, chosenFilter]);
  const [chosenId, setSelected] = useState<string>();
  const [running, setRunning] = useState<RunningView>('all');
  const filter = chosenFilter ?? 'all';
  const groups = listGroups(cards ?? [], filter, running);
  const ids = groups.flatMap((g) => g.cards.map((c) => c.id));
  const selectedId = chosenId !== undefined && ids.includes(chosenId) ? chosenId : ids[0];
  useArrowKeys(ids, selectedId, setSelected);
  return {
    project,
    cards: cards ?? [],
    filter,
    setFilter,
    running,
    setRunning,
    groups,
    selectedId,
    setSelected,
  };
}

type NewCardDialogProps = Omit<Parameters<typeof NewCardForm>[0], 'busy' | 'error' | 'onCreate' | 'onSaveTemplate'> & {
  readonly refresh: () => void;
  /** The templates as they stand after one is saved. */
  readonly onTemplates: (templates: TemplateView[]) => void;
};

/**
 * The New Card form with its own server call, mounted only while the dialog is open: it shows only its add's error,
 * fresh each time it opens, never polling or older errors from the page behind it.
 */
function NewCardDialog({ refresh, onTemplates, ...form }: NewCardDialogProps): ReactElement {
  const server = useServerAction(refresh);
  return (
    <NewCardForm
      {...form}
      busy={server.busy}
      error={server.error}
      onCreate={(input, files) => {
        server.act(async () => serverApi.createCard(input, await files()), { done: form.onClose });
      }}
      onSaveTemplate={(body) => {
        server.act(
          async () => {
            onTemplates(await serverApi.createTemplate(body));
          },
          { toast: `Template ${body.name} saved` },
        );
      }}
    />
  );
}

/** The board: what needs the user first, every card as a tile grouped by column, and the selected card beside it. */
export function BoardView(): ReactElement {
  const data = useBoardData();
  const list = useBoardList(data.cards, data.project);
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
        onAdd={() => {
          data.setAdding(true);
        }}
      />
      {data.adding && (
        <NewCardDialog
          agents={data.agents}
          templates={data.templates}
          projects={data.projects}
          startProject={defaultProjectId(data.projects, list.project)}
          refresh={data.refresh}
          onTemplates={data.setTemplates}
          onClose={() => {
            data.setAdding(false);
          }}
        />
      )}
      {(data.server.error ?? data.error) !== undefined && <p className="error">{data.server.error ?? data.error}</p>}
      <main className="board-split">
        <CardList
          groups={list.groups}
          names={projectNames(data.projects)}
          selectedId={list.selectedId}
          now={data.now}
          loaded={data.cards !== undefined}
          running={list.running}
          onRunning={list.setRunning}
          onSelect={list.setSelected}
          server={data.server}
        />
        {selected && <BoardDetail tile={selected} now={data.now} server={data.server} />}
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
  /** What the switch on the Running heading keeps. */
  readonly running: RunningView;
  readonly onRunning: (view: RunningView) => void;
  readonly onSelect: (id: string) => void;
  /** Runs the tiles' quick actions, one call at a time across the page. */
  readonly server: ServerAction;
}

/** The kept cards as tiles, under a heading for each column. */
function CardList(props: CardListProps): ReactElement {
  const { groups, names, selectedId, now, loaded, onSelect, server } = props;
  return (
    <div className="board-list">
      {groups.map((group) => (
        <section key={group.id} aria-label={group.label}>
          <h2 className="group-heading">
            {group.label} <span>{group.cards.length}</span>
            {group.id === 'done' && <ArchiveMerged cards={group.cards} server={server} />}
            {group.running && <RunningSwitch counts={group.running} view={props.running} onChange={props.onRunning} />}
          </h2>
          {group.cards.length === 0 && (
            <p className="empty">None {props.running === 'paused' ? 'paused' : 'at work'}.</p>
          )}
          {group.cards.map((card) => (
            <BoardTile
              key={card.id}
              card={card}
              project={card.projectId === undefined ? undefined : names.get(card.projectId)}
              selected={card.id === selectedId}
              now={now}
              onSelect={onSelect}
              server={server}
            />
          ))}
        </section>
      ))}
      {loaded && groups.length === 0 && <p className="empty">Nothing here.</p>}
    </div>
  );
}

/** The switch on the Running heading: every running card, only those at work, or only the paused ones. */
function RunningSwitch(props: {
  readonly counts: Record<RunningView, number>;
  readonly view: RunningView;
  readonly onChange: (view: RunningView) => void;
}): ReactElement {
  return (
    <span className="group-switch" role="group" aria-label="Show running cards">
      {RUNNING_VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          aria-pressed={v.id === props.view}
          onClick={() => {
            props.onChange(v.id);
          }}
        >
          {v.label} <span>{props.counts[v.id]}</span>
        </button>
      ))}
    </span>
  );
}

/** Archives every Done card whose pull request was merged from the board, with an Undo. */
function ArchiveMerged(props: { readonly cards: readonly CardTileView[]; readonly server: ServerAction }) {
  const ids = mergedCards(props.cards).map((card) => card.id);
  if (ids.length === 0) return null;
  return (
    <ActButton
      server={props.server}
      id="archive-merged"
      className="group-action"
      label={archiveMergedLabel(ids.length)}
      busyLabel="Archiving…"
      toast={`Archived ${countOf(ids.length)}`}
      undo={{ call: () => serverApi.archiveMany(ids, false), toast: 'Back on the Board' }}
      call={() => serverApi.archiveMany(ids, true)}
    />
  );
}

interface HeaderProps {
  readonly cards: readonly CardTileView[];
  readonly list: Pick<ReturnType<typeof useBoardList>, 'filter' | 'setFilter'>;
  /** The picked project's name, shown while the sidebar is slim and hides its picker. */
  readonly project: string | undefined;
  readonly onShowAllProjects: () => void;
  readonly onAdd: () => void;
}

/**
 * The filters with their counts, Jump (⌘K) to find anything, and a new card. The pages, project and capacity are in the sidebar; while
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
            {filterDot(f.id, counts) && <i className="filter-dot" aria-hidden="true" />}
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
      <JumpButton />
      <button type="button" className="primary" onClick={props.onAdd}>
        + New card
      </button>
    </header>
  );
}
