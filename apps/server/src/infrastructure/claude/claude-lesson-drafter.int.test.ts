import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClaudeLessonDrafter, draftArgs } from './claude-lesson-drafter.js';

const FAKE = join(import.meta.dirname, '../../test-support/fake-claude.mjs');

function drafter(claudeBin = FAKE): ClaudeLessonDrafter {
  return new ClaudeLessonDrafter({
    claudeBin,
    dataDir: mkdtempSync(join(tmpdir(), 'drafts-')),
    model: 'haiku',
    timeoutMs: 10_000,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeLessonDrafter.name, () => {
  it('runs one turn of claude with no tools and no saved session, and returns its answer and cost', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'record-')), 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const answer = await drafter().draft('Draft it');
    expect(answer.text).toContain('<decision>change</decision>');
    expect(answer.costUsd).toBe(0.0042);
    const { args, cwd } = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string };
    expect(args).toEqual(draftArgs('Draft it', 'haiku'));
    expect(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 2)).toEqual(['--tools', '']);
    expect(cwd.endsWith('lesson-drafts')).toBe(true);
  });

  it('counts a session without a cost as free', async () => {
    vi.stubEnv('FAKE_CLAUDE_DRAFT_FIXTURE', 'lesson-free.json');
    expect((await drafter().draft('Draft it')).costUsd).toBe(0);
  });

  it('fails when the session ends with an error, prints no result, or cannot start', async () => {
    vi.stubEnv('FAKE_CLAUDE_DRAFT_FIXTURE', 'lesson-error.json');
    await expect(drafter().draft('x')).rejects.toThrow('The drafting session failed: Reached the turn limit');
    vi.stubEnv('FAKE_CLAUDE_DRAFT_FIXTURE', 'lesson-empty.json');
    await expect(drafter().draft('x')).rejects.toThrow('The drafting session failed: no result');
    await expect(drafter('/no/such/claude').draft('x')).rejects.toThrow();
  });
});
