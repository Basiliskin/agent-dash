'use client';

import { usePathname } from 'next/navigation';
import type { CSSProperties, ReactElement } from 'react';
import { filtersByProject } from '../lib/nav';
import { ANY_PROJECT, pickedProjectTag } from '../lib/projects';
import { useShell } from './shell-data';

/**
 * "Showing only <project>" on top of each page the sidebar's project filter narrows, with Show all, so a filter
 * picked on one page is not forgotten on the next.
 */
export function FilterStrip(): ReactElement | null {
  const { projects, project, setProject } = useShell();
  const pathname = usePathname();
  const tag = pickedProjectTag(projects, project);
  if (tag === undefined || !filtersByProject(pathname)) return null;
  return (
    <div className="filter-strip" style={{ '--pc': tag.color } as CSSProperties}>
      <i className="project-dot" style={{ background: tag.color }} aria-hidden />
      <span>
        Showing only <strong>{tag.name}</strong>
      </span>
      <button
        type="button"
        onClick={() => {
          setProject(ANY_PROJECT);
        }}
      >
        Show all
      </button>
    </div>
  );
}
