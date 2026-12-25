'use client';

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { NEW_PROJECT, initialProjectPane, projectColor, projectLine, projectsHeadline } from '../../lib/projects';
import { serverApi } from '../server-api';
import { useShell } from '../shell-data';
import { useServerError } from '../use-polling';
import { ProjectBranches } from './project-branches';
import { ProjectColor } from './project-color';
import { ProjectBacklog } from './project-backlog';
import { ProjectCheck } from './project-check';
import { ProjectLimit } from './project-limit';
import { ProjectPane } from './project-pane';
import { ProjectToolServers } from './project-tool-servers';
import { ProjectReview } from './project-review';
import { ProjectServices } from './project-services';
import { ProjectToolchains } from './project-toolchains';
import './projects.css';

/**
 * The projects cards work on: a rail with each project and a new one, and the picked one's form beside it. Projects
 * are archived, never deleted, so their cards keep their names.
 */
export function ProjectsView(): ReactElement {
  const { projects, error, load } = useProjects();
  const [picked, setPicked] = useState<string>();
  const known = picked === NEW_PROJECT || projects.some((p) => p.id === picked);
  const pane = picked !== undefined && known ? picked : initialProjectPane(projects);
  const project = projects.find((p) => p.id === pane);
  return (
    <main className="ui projects-page">
      <header className="projects-head">
        <h1>Projects</h1>
        <span className="dim">{projectsHeadline(projects)}</span>
      </header>
      {error && <p className="error">{error}</p>}
      <div className="projects-split">
        <ProjectsRail projects={projects} pane={pane} onPane={setPicked} />
        <section className="projects-pane">
          <ProjectPane
            key={project?.id ?? NEW_PROJECT}
            project={project}
            onSaved={(saved) => {
              load();
              setPicked(saved.id);
            }}
          />
          {project && <ProjectSections project={project} onSaved={load} />}
        </section>
      </div>
    </main>
  );
}

/**
 * The picked project's colour, working-card limit, tool servers, toolchains, services, check, Backlog setting, review steps and, while
 * it is active, task branches; each saves on its own.
 */
function ProjectSections({ project, onSaved }: { readonly project: ProjectView; readonly onSaved: () => void }) {
  const { reloadProjects } = useShell();
  return (
    <>
      <ProjectColor
        key={`color-${project.id}`}
        project={project}
        onSaved={() => {
          onSaved();
          reloadProjects();
        }}
      />
      <ProjectLimit key={`limit-${project.id}`} project={project} onSaved={onSaved} />
      <ProjectToolServers key={`tools-${project.id}`} project={project} onSaved={onSaved} />
      <ProjectToolchains key={`toolchains-${project.id}`} project={project} onSaved={onSaved} />
      <ProjectServices key={`services-${project.id}`} project={project} onSaved={onSaved} />
      <ProjectCheck key={`check-${project.id}`} project={project} onSaved={onSaved} />
      <ProjectBacklog key={`backlog-${project.id}`} project={project} onSaved={onSaved} />
      <ProjectReview key={`review-${project.id}`} project={project} onSaved={onSaved} />
      {!project.archived && <ProjectBranches key={`branches-${project.id}`} project={project} />}
    </>
  );
}

function useProjects(): { projects: ProjectView[]; error?: string; load: () => void } {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const { error, fail } = useServerError();
  const load = useCallback(() => {
    serverApi.projects().then(setProjects, fail);
  }, [fail]);
  useEffect(load, [load]);
  return { projects, ...(error ? { error } : {}), load };
}

interface RailProps {
  readonly projects: readonly ProjectView[];
  readonly pane: string;
  readonly onPane: (pane: string) => void;
}

function ProjectsRail({ projects, pane, onPane }: RailProps): ReactElement {
  return (
    <nav className="projects-rail">
      {projects.map((project) => (
        <button
          key={project.id}
          type="button"
          className={`${pane === project.id ? 'on' : ''}${project.archived ? ' archived' : ''}`}
          onClick={() => {
            onPane(project.id);
          }}
        >
          <b>
            <i className="project-dot" style={{ background: projectColor(project) }} aria-hidden /> {project.name}
          </b>
          <small>{projectLine(project)}</small>
        </button>
      ))}
      <button
        type="button"
        className={pane === NEW_PROJECT ? 'on' : ''}
        onClick={() => {
          onPane(NEW_PROJECT);
        }}
      >
        <b>+ New project</b>
      </button>
    </nav>
  );
}
