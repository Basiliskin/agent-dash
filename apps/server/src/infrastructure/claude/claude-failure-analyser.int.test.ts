import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAnalysis } from '../../domain/prevention-answer.js';
import { ANALYSIS_TOOLS, ClaudeFailureAnalyser, analysisArgs, analysisSettings } from './claude-failure-analyser.js';

const FAKE = join(import.meta.dirname, '../../test-support/fake-claude.mjs');

function analyser(claudeBin = FAKE): { analyser: ClaudeFailureAnalyser; dir: string } {
  const dir = join(mkdtempSync(join(tmpdir(), 'analysis-')), 'analysis');
  const options = { claudeBin, dir, model: 'sonnet', maxTurns: 40, timeoutMs: 10_000 };
  return { analyser: new ClaudeFailureAnalyser(options), dir };
}

const checkoutPath = () => realpathSync(mkdtempSync(join(tmpdir(), 'checkout-')));
const PROMPT =
  'Why did it fail?\n<session>\n[12.0] tool_use Bash nohup npm run dev &\n[12.1] tool_result refused\n</session>';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeFailureAnalyser.name, () => {
  it('runs a read-only session in the checkout, with its own settings file, and returns the answer and cost', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'record-')), 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { analyser: a, dir } = analyser();
    const path = checkoutPath();

    const answer = await a.analyse({ analysisId: 'an1', prompt: PROMPT, checkoutPath: path });

    expect(answer.costUsd).toBe(0.42);
    const read = readAnalysis(answer.text, new Set(['12.0', '12.1']));
    expect(read.proposals.map((p) => p.key)).toEqual([
      'checker-browser-one-origin',
      'checker-role-file-inputs',
      'sandbox-background-servers',
      'checker-tasks-browser-only',
    ]);
    expect(read.proposals[0]?.evidence[0]?.line).toBe('12.0');
    expect(read.dropped.map((d) => d.key)).toEqual(['checker-allow-run-code']);

    const seen = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string; settings: object };
    const settingsPath = join(dir, 'an1-failure-analysis.json');
    expect(seen.args).toEqual(analysisArgs({ prompt: PROMPT, settingsPath, model: 'sonnet', maxTurns: 40 }));
    expect(seen.cwd).toBe(path);
    expect(seen.settings).toEqual(analysisSettings(path));
    expect(existsSync(settingsPath)).toBe(false);
  });

  it('fails when the session ends with an error, cannot be read, or cannot start, and leaves no settings file', async () => {
    const { analyser: a, dir } = analyser();
    const input = { analysisId: 'an2', prompt: PROMPT, checkoutPath: checkoutPath() };
    vi.stubEnv('FAKE_CLAUDE_ANALYSIS_FIXTURE', 'analysis-error.json');
    await expect(a.analyse(input)).rejects.toThrow('The failure analysis session failed: Reached the turn limit');
    vi.stubEnv('FAKE_CLAUDE_ANALYSIS_FIXTURE', 'analysis-unreadable.json');
    const unreadable = await a.analyse(input);
    expect(() => readAnalysis(unreadable.text, new Set())).toThrow('has no <analysis> object');
    await expect(analyser('/no/such/claude').analyser.analyse(input)).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe(analysisArgs.name, () => {
  it('gives the session read tools only, no tool servers, no user or project settings, and no saved session', () => {
    const args = analysisArgs({ prompt: 'p', settingsPath: '/s.json', model: 'sonnet', maxTurns: 40 });
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect(flag('--tools')).toBe(ANALYSIS_TOOLS.join(','));
    expect(ANALYSIS_TOOLS).toEqual(['Read', 'Glob', 'Grep']);
    expect(flag('--setting-sources')).toBe('local');
    expect(flag('--mcp-config')).toBe('{"mcpServers":{}}');
    expect(flag('--permission-mode')).toBe('dontAsk');
    expect(flag('--max-turns')).toBe('40');
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--no-session-persistence');
  });
});

describe(analysisSettings.name, () => {
  it('allows reading the checkout only and denies every tool that writes, runs commands or reaches the web', () => {
    expect(analysisSettings('/data/analysis/a1')).toMatchObject({
      sandbox: { enabled: true, allowUnsandboxedCommands: false, filesystem: { allowWrite: [] } },
      permissions: {
        allow: ['Read(//data/analysis/a1/**)'],
        deny: expect.arrayContaining(['Edit', 'Write', 'Bash', 'WebFetch', 'WebSearch']) as unknown,
      },
    });
  });
});
