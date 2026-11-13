import { randomUUID } from 'node:crypto';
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
