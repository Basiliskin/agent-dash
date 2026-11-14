import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { WorkFolders } from '../application/ports.js';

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
}
