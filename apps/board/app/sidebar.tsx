'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactElement } from 'react';
import type { CapacityView, LessonView, ProjectView } from '@agent-board/events';
import { capacityLine } from '../lib/capacity';
import { lessonsToReview, waitsForUser } from '../lib/lessons';
import { NAV_PAGES, activePage, capacityShort, type NavPage } from '../lib/nav';
import { projectFilterChoices } from '../lib/projects';
import { useShell } from './shell-data';
import { useAlerts } from './use-alerts';

const SLIM_KEY = 'agent-board:sidebar-slim';

/** Whether the sidebar shows only icons, kept across visits. */
function useSlim(): [boolean, () => void] {
  const [slim, setSlim] = useState(false);
  // Read after mounting: the server render has no localStorage, and both renders must match.
  useEffect(() => {
    try {
      setSlim(localStorage.getItem(SLIM_KEY) === '1');
    } catch {
      // Storage blocked: the sidebar opens wide.
    }
  }, []);
  const toggle = () => {
    const next = !slim;
    setSlim(next);
    try {
      if (next) localStorage.setItem(SLIM_KEY, '1');
      else localStorage.removeItem(SLIM_KEY);
    } catch {
      // Storage blocked: the choice lasts until the tab closes.
    }
  };
  return [slim, toggle];
}

/**
 * The pages, with a badge on Agents for the agent changes to review, the project the Board shows, how full the board
 * is, and the notifications switch. It shrinks to icons with «.
 */
export function Sidebar(): ReactElement {
  const shell = useShell();
  const pathname = usePathname();
  const [slim, toggleSlim] = useSlim();
  const alertsButton = useAlerts(shell.cards, shell.lessons);
  return (
    <aside className={`sidebar${slim ? ' slim' : ''}`} aria-label="Pages">
      <div className="sidebar-top">
        <strong className="brand">{slim ? 'AB' : 'Agent Board'}</strong>
        <button
          type="button"
          className="sidebar-toggle"
          aria-label={slim ? 'Widen the sidebar' : 'Shrink the sidebar'}
          onClick={toggleSlim}
        >
          {slim ? '»' : '«'}
        </button>
      </div>
      {!slim && pathname === '/' && (
        <ProjectPicker projects={shell.projects} project={shell.project} onPick={shell.setProject} />
      )}
      <PageLinks current={activePage(pathname)} slim={slim} lessons={shell.lessons ?? []} />
      <div className="sidebar-foot">
        {shell.capacity && <Capacity capacity={shell.capacity} slim={slim} />}
        {!slim && alertsButton}
      </div>
    </aside>
  );
}

interface PickerProps {
  readonly projects: readonly ProjectView[];
  readonly project: string;
  readonly onPick: (project: string) => void;
}

/** The project the Board shows: all of them, or one. */
function ProjectPicker({ projects, project, onPick }: PickerProps): ReactElement {
  return (
    <label className="sidebar-project">
      <span className="sidebar-heading">Project</span>
      <select
        aria-label="Project"
        value={project}
        onChange={(e) => {
          onPick(e.target.value);
        }}
      >
        {projectFilterChoices(projects).map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** How full the board is: the full line, or "2/3" when slim; it links to the Fleet, which has the detail. */
function Capacity({ capacity, slim }: { readonly capacity: CapacityView; readonly slim: boolean }): ReactElement {
  const line = capacityLine(capacity);
  return (
    <Link href="/fleet" className={`sidebar-capacity${capacity.heldForUsage ? ' held' : ''}`} title={line}>
      {slim ? capacityShort(capacity) : line}
    </Link>
  );
}

interface LinksProps {
  readonly current: NavPage['id'];
  readonly slim: boolean;
  readonly lessons: readonly LessonView[];
}

/** A link to each page, the current one marked, with the count of agent changes to review on Agents. */
function PageLinks({ current, slim, lessons }: LinksProps): ReactElement {
  const waiting = lessons.filter(waitsForUser).length;
  return (
    <nav className="sidebar-nav">
      {NAV_PAGES.map((page) => (
        <Link
          key={page.id}
          href={page.href}
          className={page.id === current ? 'on' : undefined}
          aria-current={page.id === current ? 'page' : undefined}
          title={page.label}
        >
          <span className="sidebar-icon" aria-hidden>
            {page.icon}
          </span>
          {!slim && <span className="sidebar-label">{page.label}</span>}
          {page.id === 'agents' && waiting > 0 && (
            <span className="sidebar-badge" title={lessonsToReview(lessons)}>
              {waiting}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
