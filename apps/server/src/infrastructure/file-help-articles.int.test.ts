import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECKED_STEPS, GETTING_STARTED, slug } from '../domain/help.js';
import { CliSetupChecks, FileHelpArticles } from './file-help-articles.js';

const REPO_HELP = join(import.meta.dirname, '../../../../docs/help');

function helpDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'help-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const AUTO = '---\ntitle: Auto\ngroup: Use\norder: 100\npages: settings\n---\nAuto answers for you.\n';

describe(FileHelpArticles.name, () => {
  it('reads every article file, leaving out the README and files that are not articles', async () => {
    const dir = helpDir({ 'auto.md': AUTO, 'README.md': '# Help articles', 'notes.txt': 'x', 'Draft.md': 'x' });
    expect(await new FileHelpArticles(dir).list()).toEqual([
      { id: 'auto', title: 'Auto', group: 'Use', order: 100, pages: ['settings'], body: 'Auto answers for you.' },
    ]);
  });

  it('has no articles when the folder is missing, and names a file whose header is wrong', async () => {
    expect(await new FileHelpArticles(join(tmpdir(), 'no-such-help-folder')).list()).toEqual([]);
    await expect(new FileHelpArticles(helpDir({ 'bad.md': 'no header' })).list()).rejects.toThrow(
      'docs/help/bad.md needs a header',
    );
  });

  describe('the repo’s own articles', () => {
    it('all read, with orders that do not clash', async () => {
      const articles = await new FileHelpArticles(REPO_HELP).list();
      expect(articles.length).toBeGreaterThan(10);
      expect(new Set(articles.map((a) => a.order)).size).toBe(articles.length);
    });

    it('link only to articles that exist', async () => {
      const articles = await new FileHelpArticles(REPO_HELP).list();
      const ids = new Set(articles.map((a) => a.id));
      const links = articles.flatMap((a) =>
        [...a.body.matchAll(/\]\(([a-z0-9-]+)\.md(#[^)]*)?\)/g)].map((m) => `${a.id} → ${m[1] ?? ''}`),
      );
      expect(links.length).toBeGreaterThan(0);
      expect(links.filter((link) => !ids.has(link.split(' → ')[1] ?? ''))).toEqual([]);
    });

    it('have a Getting started checklist whose every step the board can tick', async () => {
      const articles = await new FileHelpArticles(REPO_HELP).list();
      const body = articles.find((a) => a.id === GETTING_STARTED)?.body ?? '';
      const steps = [...body.matchAll(/^## (.+)$/gm)].map((m) => slug(m[1] ?? ''));
      expect(steps).toEqual(CHECKED_STEPS);
    });
  });
});

describe(CliSetupChecks.name, () => {
  it('says whether each CLI answers', async () => {
    expect(await new CliSetupChecks('true', 'true').claude()).toBe(true);
    expect(await new CliSetupChecks('true', 'true').github()).toBe(true);
    expect(await new CliSetupChecks('false', 'false').claude()).toBe(false);
    expect(await new CliSetupChecks('no-such-claude-bin', 'no-such-gh-bin').github()).toBe(false);
  });

  it('says no when the command cannot even be started', async () => {
    // A name node refuses before spawning, as a sandbox that forbids spawning (EPERM) does: execFile throws at once.
    expect(await new CliSetupChecks('cla\0ude', 'gh').claude()).toBe(false);
  });
});
