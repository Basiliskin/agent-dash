import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftArgs } from './claude-lesson-drafter.js';
import { ClaudeRoutineWriter } from './claude-routine-writer.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeRoutineWriter.name, () => {
  it('takes one turn with no tools in a folder of its own, with the agent’s model or else its own', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'writer-'));
    const record = join(dir, 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    vi.stubEnv('FAKE_CLAUDE_DRAFT_FIXTURE', 'routine-writer.json');
    const claudeBin = join(import.meta.dirname, '../../test-support/fake-claude.mjs');
    const writer = new ClaudeRoutineWriter({ claudeBin, dataDir: dir, model: 'sonnet', timeoutMs: 10_000 });
    const recorded = () => JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string };

    expect((await writer.answer('Next', undefined)).text).toContain('<reply>');
    expect(recorded().args).toEqual(draftArgs('Next', 'sonnet'));
    expect(recorded().cwd.endsWith('routine-writer')).toBe(true);
    await writer.answer('Next', 'haiku');
    expect(recorded().args).toEqual(draftArgs('Next', 'haiku'));
  });
});
