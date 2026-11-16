import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HelpArticleView } from '@agent-board/events';
import { HelpArticles, SetupChecks } from '../application/help.js';
import { ARTICLE_ID, parseArticle } from '../domain/help.js';

/** Reads the help articles from `docs/help/<id>.md`, read afresh on every call so an edit shows at once. */
export class FileHelpArticles extends HelpArticles {
  constructor(private readonly helpDir: string) {
    super();
  }

  async list(): Promise<HelpArticleView[]> {
    const files = await readdir(this.helpDir).catch(() => []);
    // README.md says how to write the articles; its capitals keep it out.
    const ids = files.flatMap((f) => (f.endsWith('.md') && ARTICLE_ID.test(f.slice(0, -3)) ? [f.slice(0, -3)] : []));
    return Promise.all(ids.map(async (id) => parseArticle(id, await readFile(join(this.helpDir, `${id}.md`), 'utf8'))));
  }
}

/** A check gives up after this long, so a slow CLI never holds up the Help page. */
const CHECK_TIMEOUT_MS = 5000;

/** Runs the CLIs the board uses, as the server finds them on its PATH. */
export class CliSetupChecks extends SetupChecks {
  constructor(
    private readonly claudeBin: string,
    private readonly ghBin: string,
  ) {
    super();
  }

  claude(): Promise<boolean> {
    return succeeds(this.claudeBin, ['--version']);
  }

  github(): Promise<boolean> {
    return succeeds(this.ghBin, ['auth', 'status']);
  }
}

/** True when the command exits 0. Any failure, even one to start it at all (which throws at once), is false. */
function succeeds(bin: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      execFile(bin, args, { timeout: CHECK_TIMEOUT_MS }, (error) => {
        resolve(error === null);
      });
    } catch {
      resolve(false);
    }
  });
}
