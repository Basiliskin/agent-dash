import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftArgs } from './claude-lesson-drafter.js';
import { ClaudeRoutineWriter } from './claude-routine-writer.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

/** No variable holds a secret. */
const secrets = () => Promise.resolve(new Set<string>());

describe(ClaudeRoutineWriter.name, () => {
  it('takes one turn with no tools in a folder of its own, with the agent’s model or else its own', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'writer-'));
    const record = join(dir, 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    vi.stubEnv('FAKE_CLAUDE_DRAFT_FIXTURE', 'routine-writer.json');
    const claudeBin = join(import.meta.dirname, '../../test-support/fake-claude.mjs');
    const writer = new ClaudeRoutineWriter({ claudeBin, dataDir: dir, model: 'sonnet', timeoutMs: 10_000, secrets });
    const recorded = () => JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string };

    expect((await writer.answer('Next', undefined)).text).toContain('<reply>');
    expect(recorded().args).toEqual(draftArgs('Next', 'sonnet'));
    expect(recorded().cwd.endsWith('routine-writer')).toBe(true);
    await writer.answer('Next', 'haiku');
    expect(recorded().args).toEqual(draftArgs('Next', 'haiku'));
  });

  /** The message `answer` rejects with when `claude` is a shell script with this body. */
  async function failure(body: string, timeoutMs = 10_000): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), 'writer-'));
    const claudeBin = join(dir, 'claude');
    writeFileSync(claudeBin, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    const writer = new ClaudeRoutineWriter({ claudeBin, dataDir: dir, model: 'sonnet', timeoutMs, secrets });
    return writer.answer('THE PROMPT').then(
      () => 'it answered',
      (error: unknown) => (error as Error).message,
    );
  }

  it('gives the reason claude printed when it exits with an error, and never the prompt', async () => {
    const result = '{"type":"result","is_error":true,"result":"Not logged in · Please run /login"}';
    expect(await failure(`echo '${result}'\nexit 1`)).toBe(
      'The drafting session failed: Not logged in · Please run /login',
    );
    expect(await failure("echo 'a warning' >&2\necho 'error: unknown option' >&2\nexit 1")).toBe(
      'The drafting session failed: error: unknown option',
    );
    expect(await failure("echo '{}'\nexit 3")).toBe('The drafting session failed: claude ended with exit code 3');
    expect(await failure('kill -KILL $$')).toBe('The drafting session failed: claude was ended by SIGKILL');
  });

  it('says it took too long when it hits the time limit, and never the prompt', async () => {
    expect(await failure('exec sleep 20', 500)).toBe('The drafting session took longer than 0.5 seconds');
  });
});
