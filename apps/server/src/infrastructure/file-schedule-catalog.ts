import type { ScheduleFields } from '@agent-board/events';
import { ScheduleCatalog, type ScheduleFile } from '../application/ports.js';
import { cardJson, readCardFiles, removeCardFile, writeCardFile } from './card-files.js';

/**
 * Schedules in `schedules/<name>.json`, written by hand or from the Schedules page. Each file holds a five-field
 * `cron` time and the card each run makes: `title`, `goal`, then optional `template` or `agent`, `work`: `"repo"` (the
 * default) or `"general"`, and `project`, a project's name. Repo work runs in the project's folder, else on the
 * board's repo. A file that cannot be read is listed with the reason, and never runs.
 */
export class FileScheduleCatalog extends ScheduleCatalog {
  constructor(
    private readonly schedulesDir: string,
    private readonly repoPath: string,
  ) {
    super();
  }

  async list(): Promise<ScheduleFile[]> {
    const files = await readCardFiles(this.schedulesDir, 'schedules', this.repoPath, (name, fields) => ({
      name,
      cron: fields.text('cron'),
      card: fields.card(),
    }));
    return files.map((file) => ('item' in file ? { name: file.name, schedule: file.item } : file));
  }

  save(name: string, fields: ScheduleFields): Promise<void> {
    const { cron, ...card } = fields;
    return writeCardFile(this.schedulesDir, name, { cron, ...cardJson(card) }, (read) => [
      read.text('cron'),
      read.card(),
    ]);
  }

  remove(name: string): Promise<void> {
    return removeCardFile(this.schedulesDir, name);
  }
}
