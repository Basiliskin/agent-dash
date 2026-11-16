import { randomUUID } from 'node:crypto';
import { Timers } from '../application/auto/ports.js';
import { Clock, IdGenerator } from '../application/ports.js';

export class SystemClock extends Clock {
  now(): string {
    return new Date().toISOString();
  }
}

export class RandomIds extends IdGenerator {
  next(): string {
    return randomUUID();
  }
}

/** Node's timers. They never keep the server running on their own. */
export class NodeTimers extends Timers {
  after(ms: number, run: () => void): () => void {
    const timer = setTimeout(run, ms);
    timer.unref();
    return () => {
      clearTimeout(timer);
    };
  }
}
