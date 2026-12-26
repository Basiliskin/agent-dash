'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { CapacityView, CardTileView, LessonView, ProjectView, RoutineView } from '@agent-board/events';
import { withAuto } from '../lib/auto';
import { ANY_PROJECT } from '../lib/projects';
import { serverApi } from './server-api';
import { usePolling, useServerError } from './use-polling';

/**
 * What every page shares: the cards (with what Auto does with each), capacity, lessons and routines polled every two
 * seconds,
 * the projects, and the picked project.
 */
export interface ShellData {
  readonly cards: CardTileView[] | undefined;
  readonly capacity: CapacityView | undefined;
  readonly lessons: LessonView[] | undefined;
  /** Every routine with its briefings, for the Routines page and its badge. */
  readonly routines: RoutineView[] | undefined;
  readonly projects: ProjectView[];
  /** Reads the projects again, such as after one's colour is picked on the Projects page. */
  readonly reloadProjects: () => void;
  readonly now: Date;
  readonly error: string | undefined;
  readonly clearError: () => void;
  readonly fail: (e: unknown) => void;
  readonly refresh: () => void;
  /** Reads the cards, capacity, lessons and routines again now; settles once they are in. */
  readonly reload: () => Promise<void>;
  /** The project every page is filtered to, picked in the sidebar; it holds from page to page. */
  readonly project: string;
  readonly setProject: (project: string) => void;
  /** Whether the sidebar shows only icons. */
  readonly slim: boolean;
  readonly toggleSlim: () => void;
  /** Whether Jump, the ⌘K box, is open. */
  readonly jumping: boolean;
  readonly setJumping: (open: boolean) => void;
  /** Whether the Board shows the New card dialog; Jump's New card asks for it from any page. */
  readonly adding: boolean;
  readonly setAdding: (open: boolean) => void;
}

const ShellContext = createContext<ShellData | undefined>(undefined);

/** The shared data, for a page inside the shell. */
export function useShell(): ShellData {
  const data = useContext(ShellContext);
  if (!data) throw new Error('useShell is used outside AppShell');
  return data;
}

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
 * The error from the shell's own reads. It is kept apart from the errors of actions, and the next read that works
 * clears it, so a blip while on another page does not stay on the Board.
 */
function usePollError(): { error: string | undefined; failed: (e: unknown) => void; worked: () => void } {
  const [error, setError] = useState<string>();
  const failed = useCallback((e: unknown) => {
    setError(String(e));
  }, []);
  const worked = useCallback(() => {
    setError(undefined);
  }, []);
  return { error, failed, worked };
}

/**
 * The cards, with what Auto does with each, capacity, lessons and routines, read every two seconds and whenever
 * `reload` is called.
 */
function usePolledBoard(poll: { failed: (e: unknown) => void; worked: () => void }) {
  const [cards, setCards] = useState<CardTileView[]>();
  const [capacity, setCapacity] = useState<CapacityView>();
  const [lessons, setLessons] = useState<LessonView[]>();
  const [routines, setRoutines] = useState<RoutineView[]>();
  const [now, setNow] = useState(() => new Date());
  const { failed, worked } = poll;
  const reload = useCallback(async () => {
    setNow(new Date());
    await Promise.all([
      Promise.all([serverApi.board(), serverApi.auto()]).then(([board, auto]) => {
        setCards(withAuto(board, auto));
      }),
      serverApi.capacity().then(setCapacity),
      serverApi.lessons().then(setLessons),
      serverApi.routines().then(setRoutines),
    ]).then(worked, failed);
  }, [failed, worked]);
  const refresh = useCallback(() => {
    void reload();
  }, [reload]);
  usePolling(refresh);
  return { cards, capacity, lessons, routines, now, reload, refresh };
}

function useShellData(): ShellData {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [project, setProject] = useState(ANY_PROJECT);
  const { error, fail, clear } = useServerError();
  const poll = usePollError();
  const [slim, toggleSlim] = useSlim();
  const [jumping, setJumping] = useState(false);
  const [adding, setAdding] = useState(false);
  const pathname = usePathname();
  const { failed } = poll;
  const { cards, capacity, lessons, routines, now, reload, refresh } = usePolledBoard(poll);

  const reloadProjects = useCallback(() => {
    serverApi.projects().then(setProjects, failed);
  }, [failed]);

  // Read again on each page change, so a project made on the Projects page shows on the Board.
  useEffect(() => {
    reloadProjects();
  }, [reloadProjects, pathname]);

  // The New card form belongs to the Board: leaving it (say, through Jump while the form is open) closes the form, so
  // it does not pop up on the next visit.
  useEffect(() => {
    if (pathname !== '/') setAdding(false);
  }, [pathname]);

  return {
    cards,
    capacity,
    lessons,
    routines,
    projects,
    reloadProjects,
    now,
    error: error ?? poll.error,
    clearError: clear,
    fail,
    refresh,
    reload,
    project,
    setProject,
    slim,
    toggleSlim,
    jumping,
    setJumping,
    adding,
    setAdding,
  };
}

/** Gives the pages and the sidebar the shared data. */
export function ShellProvider({ children }: { children: ReactNode }): ReactElement {
  return <ShellContext.Provider value={useShellData()}>{children}</ShellContext.Provider>;
}
