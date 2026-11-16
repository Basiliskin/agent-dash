import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftArgs } from './claude-lesson-drafter.js';
import { ClaudeSendBackDrafter } from './claude-send-back-drafter.js';

const FAKE = join(import.meta.dirname, '../../test-support/fake-claude.mjs');
const PROMPT = 'Write it.\nAnswer with the comment inside <comment></comment> and nothing else.';

function drafter(claudeBin = FAKE): ClaudeSendBackDrafter {
  return new ClaudeSendBackDrafter({
    claudeBin,
    dataDir: mkdtempSync(join(tmpdir(), 'drafts-')),
    model: 'sonnet',
    timeoutMs: 10_000,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeSendBackDrafter.name, () => {
  it('runs one turn of claude with no tools and no saved session in its own empty folder', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'record-')), 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const answer = await drafter().draft(PROMPT);
    expect(answer.text).toContain('<comment>You were stopped by a server restart.');
    expect(answer.costUsd).toBe(0.031);
    const { args, cwd } = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string };
    expect(args).toEqual(draftArgs(PROMPT, 'sonnet'));
    expect(cwd.endsWith('send-back-drafts')).toBe(true);
  });

  it('fails when the session ends with an error or cannot start', async () => {
    vi.stubEnv('FAKE_CLAUDE_SEND_BACK_FIXTURE', 'lesson-error.json');
    await expect(drafter().draft(PROMPT)).rejects.toThrow('The drafting session failed: Reached the turn limit');
    await expect(drafter('/no/such/claude').draft(PROMPT)).rejects.toThrow();
  });
});
