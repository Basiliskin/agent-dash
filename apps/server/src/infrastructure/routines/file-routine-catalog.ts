import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RoutineCatalog, type RoutineFile } from '../../application/routines/ports.js';
import { readRoutine, routineSettings, type Routine } from '../../domain/routines.js';
import { triggerName } from '../../domain/triggers.js';
import { readJsonFiles } from '../json-files.js';

/**
 * Routines in `routines/<name>.json`, written by hand or from the Routines page, and read afresh each time: `cron`, `title` and `instructions`,
 * then optional `model` and `costLimitUsd`. A file that cannot be used is listed with the reason, and never fires.
 */
export class FileRoutineCatalog extends RoutineCatalog {
  constructor(private readonly routinesDir: string) {
    super();
  }

  list(): Promise<RoutineFile[]> {
    return readJsonFiles(this.routinesDir, (name, fields) => ({ routine: readRoutine(name, fields) }));
  }

  /** `wx` refuses a file already there, even one written since the files were last listed. */
  async create(routine: Routine): Promise<boolean> {
    await mkdir(this.routinesDir, { recursive: true });
    try {
      await writeFile(this.file(routine.name), fileText(routine), { flag: 'wx' });
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    }
  }

  async save(routine: Routine): Promise<void> {
    await writeFile(this.file(routine.name), fileText(routine));
  }

  async remove(name: string): Promise<void> {
    await rm(this.file(name));
  }

  private file(name: string): string {
    return join(this.routinesDir, `${triggerName(name)}.json`);
  }
}

function fileText(routine: Routine): string {
  return `${JSON.stringify(routineSettings(routine), null, 2)}\n`;
}
