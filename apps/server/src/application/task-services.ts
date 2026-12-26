import { Injectable } from '@nestjs/common';
import type { Card, Task } from '../domain/card.js';
import { serviceCreated } from '../domain/service-created.js';
import {
  fillServiceTemplate,
  maskSecret,
  serviceFailure,
  taskDatabaseName,
  type ServiceValues,
} from '../domain/task-services.js';
import { CardAccess } from './card-access.js';
import { ServiceCleanup } from './service-cleanup.js';
import { Passwords, ServiceServers, type Service } from './service-ports.js';

/** How long a service has to answer on its port before the task fails. */
export const ANSWER_MS = 3000;

/**
 * Gives a task its own databases on the services its project ticked, before its worktree is set up. Each run drops
 * what the task kept there and makes it afresh, so a task that runs again starts empty, as its worktree does.
 */
@Injectable()
export class TaskServices {
  constructor(
    private readonly servers: ServiceServers,
    private readonly passwords: Passwords,
    private readonly cards: CardAccess,
    private readonly cleanup: ServiceCleanup,
  ) {}

  /**
   * Readies each service in the order the project ticked them, recording each one as it is made, and resolves to the
   * `.env` keys that point the task at them. Throws, naming the service and what to try, at the first one that does
   * not answer or whose commands fail; nothing is recorded for it or for those after it. One password serves them all,
   * and it never reaches the text thrown nor any event. A task the user stops meanwhile gets no more services; what was
   * already made for it is still recorded, so a cleanup finds it, and this resolves to `undefined`: its keys would
   * leave the `.env` pointing at whatever database the repo's own names, so the caller must not set it up.
   */
  async prepare(card: Card, task: Task, services: readonly Service[]): Promise<Record<string, string> | undefined> {
    const name = taskDatabaseName(task.id);
    const password = this.passwords.make();
    const env: Record<string, string> = {};
    await this.cleanup.claim(name);
    for (const service of services) {
      if (!this.running(card, task)) return undefined;
      const { host, port } = service;
      const values = { task: name, password, host, port };
      await this.ready(service, values);
      const created = { service: service.name, name, host, port };
      this.cards.save(serviceCreated(this.cards.load(card.id), task.id, created, this.cards.context()));
      for (const [key, value] of Object.entries(service.env)) env[key] = fillServiceTemplate(value, values);
    }
    return env;
  }

  /** Drops everything the card's tasks still keep on services, once their worktrees are gone. Never rejects. */
  dropFor(card: Card): Promise<void> {
    return this.cleanup.dropFor(card);
  }

  private running(card: Card, task: Task): boolean {
    return this.cards.load(card.id).tasks.some((t) => t.id === task.id && t.status === 'running');
  }

  /** Checks the service answers, then runs its drop and its create, with the admin login in its variable. */
  private async ready(service: Service, values: ServiceValues): Promise<void> {
    const where = { service: service.name, host: service.host, port: service.port };
    if (!(await this.servers.answers(service.host, service.port, ANSWER_MS))) {
      throw new Error(serviceFailure({ kind: 'no-answer', ...where }));
    }
    const admin = service.admin === undefined ? {} : { [service.admin.as]: service.admin.value };
    const steps: { step: 'drop' | 'create'; command: readonly string[] }[] = [{ step: 'drop', command: service.drop }];
    if (service.create !== undefined) steps.push({ step: 'create', command: service.create });
    for (const { step, command } of steps) {
      const filled = command.map((arg) => fillServiceTemplate(arg, values));
      const ran = await this.servers.run(filled, admin);
      if ('missing' in ran) {
        // The program alone: the rest of a command may hold the password.
        const program = filled.slice(0, 1).join('');
        throw new Error(serviceFailure({ kind: 'missing-client', program, ...where }));
      }
      if (!ran.ok) {
        const output = maskSecret(maskSecret(ran.output, values.password), service.admin?.value ?? '');
        throw new Error(serviceFailure({ kind: 'command-failed', step, name: values.task, output, ...where }));
      }
    }
  }
}
