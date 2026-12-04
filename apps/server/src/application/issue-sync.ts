import { Injectable } from '@nestjs/common';
import type { IssueSyncView, ProjectId } from '@agent-board/events';
import { ProjectStore } from './ports.js';
import { IssueSources, ProjectIssues } from './project-issues.js';

/** How often issues are read, in minutes; 0 turns the sync off. */
export class IssueSyncSettings {
  constructor(readonly everyMinutes: number) {}
}

const MINUTE_MS = 60_000;

/**
 * Keeps issue cards in step with each project's issue tracker, one project at a time: the Jira project it follows, or
 * else its repo's GitHub Issues, is read every few minutes, and comments approved cards are owed are posted every
 * minute.
 */
@Injectable()
export class IssueSync {
  private readonly byProject = new Map<ProjectId, ProjectIssues>();
  /** A tick still going when the next comes; the next waits for it instead of making the same card twice. */
  private current: Promise<void> | undefined;

  constructor(
    private readonly sources: IssueSources,
    private readonly projects: ProjectStore,
    private readonly settings: IssueSyncSettings,
  ) {}

  /** Each active project with an issue tracker, or one line saying why nothing is synced. */
  views(): IssueSyncView[] {
    if (this.settings.everyMinutes <= 0) return [idle('Issue sync is off: AGENT_BOARD_ISSUE_SYNC_MINUTES is 0', 0)];
    // The stored project, not the one read at the last tick, so a change to its settings shows at once.
    const views = this.projects
      .list()
      .flatMap((project) => this.byProject.get(project.id)?.view(project, this.settings.everyMinutes) ?? []);
    return views.length > 0 ? views : [idle('No project yet', this.settings.everyMinutes)];
  }

  tick(): Promise<void> {
    this.current ??= this.runTick().finally(() => {
      this.current = undefined;
    });
    return this.current;
  }

  private async runTick(): Promise<void> {
    if (this.settings.everyMinutes <= 0) return;
    for (const project of this.projects.list()) {
      const issues = this.byProject.get(project.id) ?? new ProjectIssues(this.sources, project);
      this.byProject.set(project.id, issues);
      await issues.tick(project, this.settings.everyMinutes * MINUTE_MS);
    }
  }
}

function idle(error: string, everyMinutes: number): IssueSyncView {
  return { error, everyMinutes, problems: [], cards: [] };
}
