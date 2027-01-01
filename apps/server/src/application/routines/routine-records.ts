import { Injectable } from '@nestjs/common';
import type { EventContext } from '../../domain/card.js';
import type { RoutineRun } from '../../domain/routine-runs.js';
import { Clock, IdGenerator } from '../ports.js';
import { RoutineStore } from './ports.js';

/** What routine changes are written with: their store, and the time and ids of their events. */
@Injectable()
export class RoutineRecords {
  constructor(
    readonly store: RoutineStore,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  context(): EventContext {
    return { at: this.clock.now(), nextId: () => this.ids.next() };
  }

  runOf(name: string): RoutineRun | undefined {
    return this.store.runs().find((run) => run.routine === name);
  }
}
