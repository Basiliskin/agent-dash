import type { CSSProperties, ReactElement } from 'react';
import type { ProjectTag } from '../lib/projects';

/** A card's project as a pill in the project's colour, the same on every page. */
export function ProjectPill({
  tag,
  className,
}: {
  readonly tag: ProjectTag;
  readonly className?: string;
}): ReactElement {
  return (
    <span
      className={`project-pill${className === undefined ? '' : ` ${className}`}`}
      style={{ '--pc': tag.color } as CSSProperties}
      title={`Project ${tag.name}`}
    >
      {tag.name}
    </span>
  );
}
