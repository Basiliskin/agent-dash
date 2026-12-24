import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type {
  BacklogCardKind,
  JiraProject,
  ProjectCheck,
  ProjectEvent,
  ProjectId,
  ProjectReview,
} from '@agent-board/events';
import { ProjectStore } from '../../application/ports.js';
import type { Project, ProjectChange } from '../../domain/project.js';
import { inTransaction } from './database.js';

/**
 * Projects as a state table, with each change's event appended to the same log as card events, in the same
 * transaction (ADR 0001). A project's events use its id as their stream, where a card's use the card's.
 */
export class SqliteProjectStore extends ProjectStore {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  get(id: ProjectId): Project | undefined {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    return row ? toProject(row) : undefined;
  }

  list(): Project[] {
    return this.db.prepare('SELECT * FROM projects ORDER BY created_seq').all().map(toProject);
  }

  save(change: ProjectChange): void {
    const { project, event } = change;
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO projects (id, name, description, folder, archived, issues_on, issues_chain, issues_jira,
             tool_servers, toolchains, build_per_task, review, color, ready_at_once, card_limit, project_check,
             services, created_seq)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COUNT(*) FROM projects))
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
             folder = excluded.folder, archived = excluded.archived, issues_on = excluded.issues_on,
             issues_chain = excluded.issues_chain, issues_jira = excluded.issues_jira, tool_servers = excluded.tool_servers,
             toolchains = excluded.toolchains, build_per_task = excluded.build_per_task, review = excluded.review,
             color = excluded.color, ready_at_once = excluded.ready_at_once, card_limit = excluded.card_limit,
             project_check = excluded.project_check, services = excluded.services`,
        )
        .run(
          project.id,
          project.name,
          project.description,
          project.folder,
          project.archived ? 1 : 0,
          project.issues.on ? 1 : 0,
          project.issues.chain,
          project.issues.jira ? JSON.stringify(project.issues.jira) : null,
          JSON.stringify(project.toolServers),
          JSON.stringify(project.toolchains),
          project.buildPerTask ? 1 : 0,
          JSON.stringify(project.review),
          project.color ?? null,
          JSON.stringify(project.readyAtOnce),
          project.limit ?? null,
          project.check ? JSON.stringify(project.check) : null,
          JSON.stringify(project.services),
        );
      this.db
        .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
        .run(event.id, event.type, event.projectId, event.at, JSON.stringify(event));
    });
  }

  history(id: ProjectId): ProjectEvent[] {
    return this.db
      .prepare("SELECT body FROM domain_events WHERE card_id = ? AND type LIKE 'project.%' ORDER BY seq")
      .all(id)
      .map((row) => JSON.parse(String(row['body'])) as ProjectEvent);
  }
}

function toProject(row: Record<string, SQLOutputValue>): Project {
  return {
    id: String(row['id']),
    name: String(row['name']),
    description: String(row['description']),
    folder: String(row['folder']),
    archived: row['archived'] === 1,
    issues: {
      on: row['issues_on'] === 1,
      chain: String(row['issues_chain']),
      ...(typeof row['issues_jira'] === 'string' ? { jira: JSON.parse(row['issues_jira']) as JiraProject } : {}),
    },
    toolServers: JSON.parse(String(row['tool_servers'])) as string[],
    toolchains: JSON.parse(String(row['toolchains'])) as string[],
    services: JSON.parse(String(row['services'])) as string[],
    buildPerTask: row['build_per_task'] === 1,
    review: JSON.parse(String(row['review'])) as ProjectReview,
    readyAtOnce: JSON.parse(String(row['ready_at_once'])) as BacklogCardKind[],
    ...(typeof row['color'] === 'string' ? { color: row['color'] } : {}),
    ...(typeof row['card_limit'] === 'number' ? { limit: row['card_limit'] } : {}),
    ...(typeof row['project_check'] === 'string' ? { check: JSON.parse(row['project_check']) as ProjectCheck } : {}),
  };
}
