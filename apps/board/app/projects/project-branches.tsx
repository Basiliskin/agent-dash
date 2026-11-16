'use client';

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { BranchView, ProjectBranchesView, ProjectView } from '@agent-board/events';
import {
  DEFAULT_BRANCH_FILTER,
  STATUS_LABELS,
  STATUS_TONES,
  branchCardLine,
  branchCardTitle,
  branchFilters,
  branchesSizeLine,
  canTick,
  checkFirst,
  commitAge,
  deleteLabel,
  deleteQuestion,
  deletedToast,
  everySafe,
  keptSelection,
  placesLine,
  selectedLine,
  shortBranch,
  shownBranches,
  toggled,
  type BranchFilter,
} from '../../lib/branches';
import { ConfirmButton } from '../confirm-button';
import { serverApi } from '../server-api';
import { useServerAction } from '../use-server-action';

type Toggle = (names: readonly string[], on: boolean) => void;

/** The project's task branches: which are safe to delete, ticked and deleted from a footer that stays in view. */
export function ProjectBranches({ project }: { readonly project: ProjectView }): ReactElement {
  const { view, error, load, selected, setSelected } = useBranches(project.id);
  const [filter, setFilter] = useState<BranchFilter>(DEFAULT_BRANCH_FILTER);
  const all = view?.branches ?? [];
  return (
    <section className="project-branches">
      <h2>Branches in {project.name}</h2>
      {error && <p className="error">{error}</p>}
      {view && <p className="dim">{branchesSizeLine(view)}</p>}
      <div className="branch-filters" role="group" aria-label="Filter branches">
        {branchFilters(all).map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={f.value === filter}
            onClick={() => {
              setFilter(f.value);
            }}
          >
            {f.label} <span>{f.count}</span>
          </button>
        ))}
      </div>
      <BranchTable
        rows={shownBranches(all, filter)}
        base={view?.base ?? 'main'}
        selected={selected}
        toggle={(names, on) => {
          setSelected(toggled(selected, names, on));
        }}
      />
      <BranchesFoot projectId={project.id} all={all} selected={selected} setSelected={setSelected} load={load} />
    </section>
  );
}

/** Loads the branches, and on each load drops ticks from branches that are gone or now kept. */
function useBranches(projectId: string) {
  const [view, setView] = useState<ProjectBranchesView>();
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const load = useCallback(() => {
    serverApi.projectBranches(projectId).then(
      (loaded) => {
        setView(loaded);
        setError(undefined);
        setSelected((now) => keptSelection(now, loaded.branches));
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  }, [projectId]);
  useEffect(load, [load]);
  return { view, error, load, selected, setSelected };
}

interface FootProps {
  readonly projectId: string;
  readonly all: readonly BranchView[];
  readonly selected: ReadonlySet<string>;
  readonly setSelected: (selected: Set<string>) => void;
  readonly load: () => void;
}

/**
 * The count, "Select every safe one" and Delete, which asks once more. The table loads again whether the server
 * deleted them all or refused partway, since it records what it deleted either way.
 */
function BranchesFoot({ projectId, all, selected, setSelected, load }: FootProps): ReactElement {
  const action = useServerAction();
  const remove = () => {
    const names = [...selected];
    const confirm = checkFirst(selected, all).length > 0;
    action.act(() => serverApi.deleteBranches(projectId, names, confirm).finally(load), {
      toast: deletedToast(names.length),
      done: () => {
        setSelected(new Set());
      },
    });
  };
  return (
    <div className="branches-foot">
      <span>{selectedLine(selected.size)}</span>
      {action.error && <span className="error">{action.error}</span>}
      <span className="spacer" />
      <button
        type="button"
        disabled={action.busy}
        onClick={() => {
          setSelected(everySafe(all));
        }}
      >
        Select every safe one
      </button>
      <ConfirmButton
        label={deleteLabel(selected.size)}
        ask={deleteQuestion(selected, all)}
        busy={action.busy || selected.size === 0}
        onYes={remove}
      />
    </div>
  );
}

interface TableProps {
  readonly rows: readonly BranchView[];
  readonly base: string;
  readonly selected: ReadonlySet<string>;
  readonly toggle: Toggle;
}

function BranchTable({ rows, base, selected, toggle }: TableProps): ReactElement {
  const tickable = rows.filter(canTick).map((b) => b.name);
  const allOn = tickable.length > 0 && tickable.every((name) => selected.has(name));
  const now = new Date();
  return (
    <table className="branch-table">
      <thead>
        <tr>
          <th>
            <input
              type="checkbox"
              aria-label="Select all shown"
              checked={allOn}
              disabled={tickable.length === 0}
              onChange={(e) => {
                toggle(tickable, e.target.checked);
              }}
            />
          </th>
          {['Branch', 'Card', 'Agent', 'Last commit', 'Where else', 'Status'].map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((b) => (
          <BranchRow key={b.name} branch={b} base={base} now={now} ticked={selected.has(b.name)} toggle={toggle} />
        ))}
      </tbody>
    </table>
  );
}

interface RowProps {
  readonly branch: BranchView;
  readonly base: string;
  readonly now: Date;
  readonly ticked: boolean;
  readonly toggle: Toggle;
}

function BranchRow({ branch: b, base, now, ticked, toggle }: RowProps): ReactElement {
  return (
    <tr>
      <td>
        <input
          type="checkbox"
          aria-label={`Select ${b.name}`}
          checked={ticked}
          disabled={!canTick(b)}
          onChange={(e) => {
            toggle([b.name], e.target.checked);
          }}
        />
      </td>
      <td>
        <code title={b.name}>{shortBranch(b)}</code>
      </td>
      <td>
        {branchCardTitle(b)}
        <div className="dim">{branchCardLine(b)}</div>
      </td>
      <td>{b.agent ?? ''}</td>
      <td className="dim">{commitAge(b, now)}</td>
      <td className="dim">{placesLine(b.places, base)}</td>
      <td>
        <span className={`chip tone-${STATUS_TONES[b.status]}`}>{STATUS_LABELS[b.status]}</span>
        <div className="dim">{b.reason}</div>
      </td>
    </tr>
  );
}
