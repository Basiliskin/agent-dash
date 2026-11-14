import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WorkFolders } from '../application/ports.js';

/** The file a general-work card's answer goes in. */
export const REPORT_FILE = 'REPORT.md';

/** General-work folders live at `<root>/<cardId>`, normally `<data folder>/work`. */
export class DataDirWorkFolders extends WorkFolders {
  constructor(private readonly root: string) {
    super();
  }

  pathFor(cardId: string): string {
    return join(this.root, cardId);
  }

  async create(cardId: string): Promise<string> {
    const path = this.pathFor(cardId);
    await mkdir(path, { recursive: true });
    return path;
  }

  async hasReport(cardId: string): Promise<boolean> {
    const text = await readFile(join(this.pathFor(cardId), REPORT_FILE), 'utf8').catch(() => '');
    return text.trim() !== '';
  }
}
