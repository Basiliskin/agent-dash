import { mkdir, readFile, readdir, realpath, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { WorkFileContentView, WorkFileView } from '@agent-board/events';
import { WorkFileNotFoundError, WorkFolders } from '../application/ports.js';

/** Files larger than this are listed but not shown. */
const MAX_SHOWN_BYTES = 1_000_000;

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

  async list(cardId: string): Promise<WorkFileView[]> {
    const root = this.pathFor(cardId);
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
    const files = entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
    const views = await Promise.all(
      files.map(async (file) => ({ path: relative(root, file).split(sep).join('/'), size: (await stat(file)).size })),
    );
    return views.sort((a, b) => a.path.localeCompare(b.path));
  }

  async read(cardId: string, path: string): Promise<WorkFileContentView> {
    const file = await this.inside(cardId, path);
    const size = (await stat(file)).size;
    if (size > MAX_SHOWN_BYTES) return { path, size, unshown: 'too_large' };
    const bytes = await readFile(file);
    return bytes.includes(0) ? { path, size, unshown: 'binary' } : { path, size, text: bytes.toString('utf8') };
  }

  /** The real path of a regular file inside the card's folder; links that lead out of it count as missing. */
  private async inside(cardId: string, path: string): Promise<string> {
    const root = await realpath(this.pathFor(cardId)).catch(() => undefined);
    const file = await realpath(join(this.pathFor(cardId), path)).catch(() => undefined);
    const within = root !== undefined && file?.startsWith(root + sep) === true;
    if (!within || !(await stat(file).then((s) => s.isFile()))) throw new WorkFileNotFoundError(path);
    return file;
  }

  async hasReport(cardId: string): Promise<boolean> {
    const text = await readFile(join(this.pathFor(cardId), REPORT_FILE), 'utf8').catch(() => '');
    return text.trim() !== '';
  }
}
