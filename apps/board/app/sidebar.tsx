'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactElement } from 'react';
import type { CapacityView, CardTileView, LessonView, ProjectView, RoutineView } from '@agent-board/events';
import { capacityLine } from '../lib/capacity';
import { lessonsToReview, waitsForUser } from '../lib/lessons';
import { NAV_PAGES, activePage, capacityShort, type NavPage } from '../lib/nav';
import { sidebarProjects } from '../lib/projects';
import { routinesBadge } from '../lib/routines';
import { HelpDrawer } from './help-drawer';
import { useShell } from './shell-data';
import { useAlerts } from './use-alerts';
import { usePhone } from './use-phone';

/** On a phone, whether the sidebar's menu is open; it closes on moving to another page or picking a project. */
function useMenu(pathname: string, project: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
  }, [pathname, project]);
  return [open, setOpen];
}

/**
 * The projects to filter every page by, the pages, with badges on Routines for the briefings to read and on Agents for the
 * agent changes to review, help on the page, how full the board is, and the notifications and sound switches. It shrinks to icons with «. On a phone it is a bar
 * across the top, and Menu opens the rest below it.
 */
export function Sidebar(): ReactElement {
  const shell = useShell();
  const pathname = usePathname();
  const phone = usePhone();
  const [menuOpen, setMenuOpen] = useMenu(pathname, shell.project);
  const { toggleSlim } = shell;
  // A phone has room for the words, and no sidebar to shrink.
  const slim = shell.slim && !phone;
  const alertsButton = useAlerts(shell.cards, shell.lessons, slim);
  return (
    <aside className={`sidebar${slim ? ' slim' : ''}${menuOpen ? ' menu-open' : ''}`} aria-label="Pages">
      <SidebarTop slim={slim} onSlim={toggleSlim} menuOpen={menuOpen} onMenu={setMenuOpen} />
      {!slim && (
        <ProjectList
          projects={shell.projects}
          cards={shell.cards ?? []}
          project={shell.project}
          onPick={shell.setProject}
        />
      )}
      <PageLinks
        current={activePage(pathname)}
        slim={slim}
        lessons={shell.lessons ?? []}
        routines={shell.routines ?? []}
      />
      <div className="sidebar-foot">
        <HelpDrawer slim={slim} />
        {shell.capacity && <Capacity capacity={shell.capacity} slim={slim} />}
        {alertsButton}
      </div>
    </aside>
  );
}

interface TopProps {
  readonly slim: boolean;
  readonly onSlim: () => void;
  readonly menuOpen: boolean;
  readonly onMenu: (open: boolean) => void;
}

/** The board's name, « or » to shrink or widen the sidebar, and on a phone Menu in their place. */
function SidebarTop({ slim, onSlim, menuOpen, onMenu }: TopProps): ReactElement {
  return (
    <div className="sidebar-top">
      <strong className="brand">{slim ? 'AB' : 'Agent Board'}</strong>
      <button
        type="button"
        className="sidebar-toggle"
        aria-label={slim ? 'Widen the sidebar' : 'Shrink the sidebar'}
        onClick={onSlim}
      >
        {slim ? '»' : '«'}
      </button>
      <button
        type="button"
        className="sidebar-menu"
        aria-expanded={menuOpen}
        onClick={() => {
          onMenu(!menuOpen);
        }}
      >
        {menuOpen ? '✕ Close' : '☰ Menu'}
      </button>
    </div>
  );
}

interface ProjectListProps {
  readonly projects: readonly ProjectView[];
  readonly cards: readonly CardTileView[];
  readonly project: string;
  readonly onPick: (project: string) => void;
}

/**
 * The project every page shows, picked from a list: All projects, or one, each with its colour and how many cards it
 * has on the Board. The pick holds from page to page.
 */
function ProjectList({ projects, cards, project, onPick }: ProjectListProps): ReactElement {
  return (
    <nav className="sidebar-projects" aria-label="Projects">
      <span className="sidebar-heading">Projects</span>
      {sidebarProjects(projects, cards).map((p) => (
        <button
          key={p.value}
          type="button"
          className={p.value === project ? 'on' : undefined}
          aria-pressed={p.value === project}
          title={p.label}
          onClick={() => {
            onPick(p.value);
          }}
        >
          <i
            className={`project-dot${p.color === undefined ? ' all' : ''}`}
            style={p.color === undefined ? undefined : { background: p.color }}
            aria-hidden
          />
          <span className="sidebar-label">{p.label}</span>
          <span className="sidebar-count">{p.count}</span>
        </button>
      ))}
    </nav>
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
  readonly routines: readonly RoutineView[];
}

/** A link to each page, the current one marked, with the count of what waits there on Routines and Agents. */
function PageLinks({ current, slim, lessons, routines }: LinksProps): ReactElement {
  const waiting = lessons.filter(waitsForUser).length;
  const toRead = routinesBadge(routines);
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
          {page.id === 'routines' && toRead && (
            <span className="sidebar-badge" title={toRead.title}>
              {toRead.count}
            </span>
          )}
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
