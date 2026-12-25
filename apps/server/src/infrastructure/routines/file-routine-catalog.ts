import { RoutineCatalog, type RoutineFile } from '../../application/routines/ports.js';
import { readRoutine } from '../../domain/routines.js';
import { readJsonFiles } from '../json-files.js';

/**
 * Routines in `routines/<name>.json`, written by hand and read afresh each time: `cron`, `title` and `instructions`,
 * then optional `model` and `costLimitUsd`. A file that cannot be used is listed with the reason, and never fires.
 */
export class FileRoutineCatalog extends RoutineCatalog {
  constructor(private readonly routinesDir: string) {
    super();
  }

  list(): Promise<RoutineFile[]> {
    return readJsonFiles(this.routinesDir, (name, fields) => ({ routine: readRoutine(name, fields) }));
  }
}
