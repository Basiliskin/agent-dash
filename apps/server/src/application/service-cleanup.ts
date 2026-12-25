import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Card } from '../domain/card.js';
import {
  dropFailure,
  isTaskDatabaseName,
  keptServices,
  listedTaskNames,
  serviceDropped,
  type DropFailure,
  type KeptService,
} from '../domain/service-dropped.js';
import { fillServiceTemplate, taskDatabaseName } from '../domain/task-services.js';
import { CardAccess } from './card-access.js';
import { ServiceCatalog, ServiceServers, type Service, type ServiceFile } from './service-ports.js';
import { Workspaces } from './workspace-ports.js';

/** How long a service has to answer on its port before its drop counts as failed. */
const ANSWER_MS = 3000;

/** Something a task left on a service, and the card it is recorded under. */
interface Leftover {
  readonly cardId: string;
  readonly kept: KeptService;
}

/**
 * Drops what tasks keep on services once their worktrees are gone. Each drop is recorded on the task, a failed one with
 * its reason, and none ever rejects: a leftover database is only clutter, which the next start tries again.
 */
@Injectable()
export class ServiceCleanup implements OnApplicationBootstrap {
  private readonly logger = new Logger(ServiceCleanup.name);
  /** The names of the tasks started since the server did: the sweep leaves them alone. */
  private readonly claimed = new Set<string>();
  /** The sweep's drops under way, by name. */
  private readonly dropping = new Map<string, Promise<void>>();

  constructor(
    private readonly cards: CardAccess,
    private readonly catalog: ServiceCatalog,
    private readonly servers: ServiceServers,
    private readonly workspaces: Workspaces,
  ) {}

  /** Sweeps in the background, so a slow service never holds up the server's start. */
  onApplicationBootstrap(): void {
    void this.sweep().catch((error: unknown) => {
      this.logger.warn(`Could not look for databases left by tasks: ${String(error)}`);
    });
  }

  /**
   * Keeps the sweep off the task's name from now on, and resolves once a drop of it already under way is done. A task
   * has its databases before its worktree, so the sweep would take them for a crash's.
   */
  async claim(name: string): Promise<void> {
    this.claimed.add(name);
    await this.dropping.get(name);
  }

  /** Drops everything the card's tasks still keep on services, by its events. */
  async dropFor(card: Card): Promise<void> {
    const kept = keptServices(this.cards.history(card.id));
    if (kept.length === 0) return;
    const files = await this.catalog.list().catch(() => []);
    await Promise.all(kept.map((k) => this.drop(files, { cardId: card.id, kept: k })));
  }

  /**
   * Drops what each service lists under the name of one of this board's tasks that has no worktree, as a crash can
   * leave. A name no task here has is left alone: it may belong to another board on the same server.
   */
  async sweep(): Promise<void> {
    const files = await this.catalog.list();
    const services = files.flatMap((file) => ('service' in file ? [file.service] : []));
    const found = (await Promise.all(services.map((service) => this.leftOn(service)))).flat();
    // Checked in the same tick as the drops are registered: a task starting later waits for them in `claim`.
    const names = [...new Set(found.map((left) => left.kept.name))].filter((name) => !this.claimed.has(name));
    const drops = names.map((name) => {
      const own = found.filter((left) => left.kept.name === name);
      const dropped = Promise.all(own.map((left) => this.drop(files, left))).then(() => undefined);
      this.dropping.set(name, dropped);
      return dropped;
    });
    await Promise.all(drops);
  }

  /** What tasks with no worktree left on the service; nothing when it does not answer or cannot list. */
  private async leftOn(service: Service): Promise<Leftover[]> {
    const { name, host, port, list } = service;
    if (list === undefined || !(await this.servers.answers(host, port, ANSWER_MS))) return [];
    const command = filled(list, { name: '', host, port });
    const lines = await this.servers.lines(command, adminOf(service));
    if (lines === undefined) {
      this.logger.warn(`Could not list what tasks left on the service ${name} (services/${name}.json)`);
      return [];
    }
    const names = new Set(listedTaskNames(lines));
    return this.withoutWorktree().flatMap(({ cardId, taskId }) => {
      const task = taskDatabaseName(taskId);
      return names.has(task) ? [{ cardId, kept: { taskId, service: name, name: task, host, port } }] : [];
    });
  }

  private withoutWorktree(): { cardId: string; taskId: string }[] {
    return this.cards.all().flatMap(({ id, work, tasks }) => {
      if (work.kind !== 'repo') return [];
      const { repoPath } = work;
      return tasks
        .filter((t) => t.worktreePath === undefined || !this.workspaces.mayExist({ repoPath, path: t.worktreePath }))
        .map((t) => ({ cardId: id, taskId: t.id }));
    });
  }

  /** Runs the drop and records how it went. The card is read afresh: it may have changed meanwhile. */
  private async drop(files: readonly ServiceFile[], { cardId, kept }: Leftover): Promise<void> {
    const failure = await this.tryDrop(files, kept).catch(() => ({
      error: 'the board could not run its drop command',
    }));
    this.cards.save(serviceDropped(this.cards.load(cardId), kept, failure, this.cards.context()));
  }

  /** Drops it where it was made, with the service file's command as it is now. Resolves to why it could not. */
  private async tryDrop(files: readonly ServiceFile[], kept: KeptService): Promise<DropFailure | undefined> {
    const { host, port } = kept;
    if (!isTaskDatabaseName(kept.name)) return { error: "its name is not a task's, so nothing was dropped" };
    const file = files.find((f) => f.name === kept.service);
    if (file === undefined) return { error: `there is no service file services/${kept.service}.json` };
    if ('problem' in file) return { error: `services/${kept.service}.json cannot be used: ${file.problem}` };
    if (!(await this.servers.answers(host, port, ANSWER_MS))) return { error: 'it did not answer' };
    const command = filled(file.service.drop, kept);
    const ran = await this.servers.run(command, adminOf(file.service));
    if ('missing' in ran) return { error: `${command.slice(0, 1).join('')} is not installed` };
    return ran.ok ? undefined : dropFailure(ran, file.service.admin?.value ?? '');
  }
}

/** The command with its placeholders filled in. Neither `list` nor `drop` may use a password, which nobody keeps. */
function filled(command: readonly string[], at: Pick<KeptService, 'name' | 'host' | 'port'>): string[] {
  const values = { task: at.name, password: '', host: at.host, port: at.port };
  return command.map((arg) => fillServiceTemplate(arg, values));
}

function adminOf(service: Service): Record<string, string> {
  return service.admin === undefined ? {} : { [service.admin.as]: service.admin.value };
}
