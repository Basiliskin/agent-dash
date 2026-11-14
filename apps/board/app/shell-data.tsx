'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { CapacityView, CardTileView, LessonView, ProjectView } from '@agent-board/events';
import { ANY_PROJECT } from '../lib/projects';
import { serverApi } from './server-api';
import { usePolling, useServerError } from './use-polling';

/** What every page shares: the cards, capacity and lessons polled every two seconds, the projects, and the picked project. */
export interface ShellData {
  readonly cards: CardTileView[] | undefined;
  readonly capacity: CapacityView | undefined;
  readonly lessons: LessonView[] | undefined;
  readonly projects: ProjectView[];
  readonly now: Date;
  readonly error: string | undefined;
  readonly clearError: () => void;
  readonly fail: (e: unknown) => void;
  readonly refresh: () => void;
  readonly project: string;
  readonly setProject: (project: string) => void;
}

const ShellContext = createContext<ShellData | undefined>(undefined);

/** The shared data, for a page inside the shell. */
export function useShell(): ShellData {
  const data = useContext(ShellContext);
  if (!data) throw new Error('useShell is used outside AppShell');
  return data;
}

function useShellData(): ShellData {
  const [cards, setCards] = useState<CardTileView[]>();
  const [capacity, setCapacity] = useState<CapacityView>();
  const [lessons, setLessons] = useState<LessonView[]>();
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [project, setProject] = useState(ANY_PROJECT);
  const [now, setNow] = useState(() => new Date());
  const { error, fail, clear } = useServerError();
  const pathname = usePathname();

  const refresh = useCallback(() => {
    setNow(new Date());
    serverApi.board().then(setCards, fail);
    serverApi.capacity().then(setCapacity, fail);
    serverApi.lessons().then(setLessons, fail);
  }, [fail]);
  usePolling(refresh);

  // Read again on each page change, so a project made on the Projects page shows on the Board.
  useEffect(() => {
    serverApi.projects().then(setProjects, fail);
  }, [fail, pathname]);

  return {
    cards,
    capacity,
    lessons,
    projects,
    now,
    error,
    clearError: clear,
    fail,
    refresh,
    project,
    setProject,
  };
}

/** Gives the pages and the sidebar the shared data. */
export function ShellProvider({ children }: { children: ReactNode }): ReactElement {
  return <ShellContext.Provider value={useShellData()}>{children}</ShellContext.Provider>;
}
