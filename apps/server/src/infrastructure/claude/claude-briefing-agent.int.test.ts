import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolServer } from '../../application/tool-server-ports.js';
import { briefingArgs, briefingSettings, ClaudeBriefingAgent } from './claude-briefing-agent.js';

const FAKE = join(import.meta.dirname, '../../test-support/fake-claude.mjs');
const jira: ToolServer = {
  ...{ name: 'atlassian', kind: 'remote', type: 'http', url: 'https://mcp.example', perProject: false },
  ...{ headers: { Authorization: 'Basic token' }, tools: ['getJiraIssue'] },
};
const onlyGitHub = { briefingId: 'b1', prompt: 'Brief me', model: 'sonnet', costLimitUsd: 1, github: true };
const input = { ...onlyGitHub, jira };

function agentWith(options: { claudeBin?: string; timeoutMs?: number } = {}) {
  const dir = join(mkdtempSync(join(tmpdir(), 'briefing-')), 'briefings');
  const secrets = () => Promise.resolve(new Set(['FAKE_SECRET_TOKEN']));
  const rest = { ghBin: 'my-gh', dir, maxTurns: 60, timeoutMs: 10_000, secrets };
  return { dir, agent: new ClaudeBriefingAgent({ claudeBin: FAKE, ...rest, ...options }) };
}

interface Recorded {
  args: string[];
  cwd: string;
  env: object;
  settings: unknown;
  mcp: { mcpServers: Record<string, { args?: string[]; headers?: object }> };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeBriefingAgent.name, () => {
  it('gives the session only the read tools, no built-in tool and no secret, and deletes its files', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'record-')), 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    vi.stubEnv('FAKE_SECRET_TOKEN', 'token');
    const { agent, dir } = agentWith();
    // The recording offers no Jira tool, as Atlassian does for an ordinary token.
    expect(await agent.run(input)).toMatchObject({
      kind: 'answered',
      costUsd: 0.21,
      failed: [{ source: 'jira', what: expect.stringContaining('took the token') as unknown }],
    });
    const seen = JSON.parse(readFileSync(record, 'utf8')) as Recorded;
    const files = { settings: join(dir, 'b1/settings.json'), mcp: join(dir, 'b1/mcp.json') };
    expect(seen.args).toEqual(briefingArgs(input, files, 60));
    expect(seen.args[seen.args.indexOf('--tools') + 1]).toBe('');
    expect(seen.args[seen.args.indexOf('--max-budget-usd') + 1]).toBe('1');
    expect(seen.settings).toEqual(briefingSettings([{ ...jira, name: 'github', tools: ['gh'] }, jira]));
    expect(seen.settings).toMatchObject({
      permissions: {
        allow: ['mcp__github__gh', 'mcp__atlassian__getJiraIssue'],
        deny: expect.arrayContaining(['Bash', 'Write', 'Edit', 'Read']) as unknown,
      },
    });
    expect(Object.keys(seen.mcp.mcpServers)).toEqual(['github', 'atlassian']);
    expect(seen.mcp.mcpServers['github']?.args?.[1]).toBe('my-gh');
    expect(seen.env).not.toHaveProperty('FAKE_SECRET_TOKEN');
    expect(seen.cwd.endsWith('briefings/b1/work')).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('says which sources’ tools never came', async () => {
    vi.stubEnv('FAKE_CLAUDE_BRIEFING_FIXTURE', 'briefing-no-tools.jsonl');
    const session = await agentWith().agent.run(input);
    expect(session.kind === 'answered' && session.failed.map((p) => p.what)).toEqual([
      "GitHub could not be read: the board's gh tool did not start.",
      "Jira could not be read: Atlassian's MCP server did not accept the connection.",
    ]);
  });

  it.each([
    ['briefing-over-budget.jsonl', { reason: 'cost_limit', costUsd: 1.03 }],
    ['briefing-turns.jsonl', { reason: 'turn_limit', costUsd: 0.5 }],
    ['briefing-error.jsonl', { reason: 'error', message: 'Not logged in' }],
    ['briefing-cut.jsonl', { reason: 'error', message: 'it ended without an answer' }],
  ])('reports how a session failed: %s', async (fixture, session) => {
    vi.stubEnv('FAKE_CLAUDE_BRIEFING_FIXTURE', fixture);
    expect(await agentWith().agent.run(onlyGitHub)).toMatchObject({ kind: 'failed', ...session });
  });

  it('reports a claude that cannot start, and stops one that takes too long', async () => {
    const missing = await agentWith({ claudeBin: '/no/such/claude' }).agent.run({ ...input, github: false });
    expect(missing).toMatchObject({ kind: 'failed', reason: 'not_started' });
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    expect(await agentWith({ timeoutMs: 200 }).agent.run(input)).toMatchObject({ reason: 'time_limit' });
  });

  it('stops its sessions at shutdown without reporting them, starts no more, and deletes their files', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { agent, dir } = agentWith();
    let settled = false;
    const run = () => {
      void agent.run(input).finally(() => (settled = true));
    };
    run();
    await vi.waitFor(() => {
      expect(existsSync(join(dir, 'b1/mcp.json'))).toBe(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    agent.onApplicationShutdown();
    expect(existsSync(dir)).toBe(false);
    run();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settled).toBe(false);
  });
});
