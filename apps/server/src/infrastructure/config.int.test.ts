import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LOOPBACK, loadConfig } from './config.js';

const HASH = `scrypt:32768:8:1:${'s'.repeat(22)}:${'k'.repeat(43)}`;

describe('loadConfig', () => {
  it('keeps the server on this machine', () => {
    expect(LOOPBACK).toBe('127.0.0.1');
  });

  it('defaults to this repo, its agents folder and a data folder inside it', () => {
    const config = loadConfig({});
    expect(existsSync(join(config.defaultRepoPath, 'CLAUDE.md'))).toBe(true);
    expect(config).toMatchObject({
      port: 4311,
      claudeBin: 'claude',
      ghBin: 'gh',
      cardCostLimitUsd: 5,
      maxTurns: 80,
      timeLimitMinutes: 45,
      stuckQuietMinutes: 5,
      stuckRepeats: 5,
      issueSyncMinutes: 5,
      agentsDir: join(config.defaultRepoPath, 'agents'),
      templatesDir: join(config.defaultRepoPath, 'templates'),
      schedulesDir: join(config.defaultRepoPath, 'schedules'),
      webhooksDir: join(config.defaultRepoPath, 'webhooks'),
      toolsDir: join(config.defaultRepoPath, 'tools'),
      toolchainsDir: join(config.defaultRepoPath, 'toolchains'),
      servicesDir: join(config.defaultRepoPath, 'services'),
      helpDir: join(config.defaultRepoPath, 'docs', 'help'),
      boardDir: config.defaultRepoPath,
      dataDir: join(config.defaultRepoPath, '.agent-board'),
      databasePath: join(config.defaultRepoPath, '.agent-board', 'board.db'),
    });
  });

  it('takes every setting from the environment', () => {
    expect(
      loadConfig({
        PORT: '4000',
        AGENT_BOARD_REMOTE_HOST: 'mac.tail.ts.net',
        AGENT_BOARD_PASSWORD_HASH: HASH,
        AGENT_BOARD_DATA_DIR: '/d',
        AGENT_BOARD_DB: '/db.sqlite',
        AGENT_BOARD_AGENTS_DIR: '/a',
        AGENT_BOARD_TEMPLATES_DIR: '/t',
        AGENT_BOARD_SCHEDULES_DIR: '/s',
        AGENT_BOARD_WEBHOOKS_DIR: '/w',
        CLAUDE_BIN: '/fake',
        GH_BIN: '/fake-gh',
        AGENT_BOARD_REPO: '/repo',
        AGENT_BOARD_MAX_RUNNING: '5',
        AGENT_BOARD_USAGE_HOLD: '0.9',
        AGENT_BOARD_CARD_COST_LIMIT_USD: '12.5',
        AGENT_BOARD_MAX_TURNS: '50',
        AGENT_BOARD_TIME_LIMIT_MINUTES: '25',
        AGENT_BOARD_STUCK_QUIET_MINUTES: '10',
        AGENT_BOARD_STUCK_REPEATS: '3',
        AGENT_BOARD_ISSUE_SYNC_MINUTES: '10',
        AGENT_BOARD_TOOLS_DIR: '/tools',
        AGENT_BOARD_TOOLCHAINS_DIR: '/toolchains',
        AGENT_BOARD_SERVICES_DIR: '/services',
        AGENT_BOARD_HELP_DIR: '/help',
        AGENT_BOARD_ROUTINES_DIR: '/routines',
      }),
    ).toEqual({
      port: 4000,
      routinesDir: '/routines',
      remoteHost: 'mac.tail.ts.net',
      passwordHash: HASH,
      remoteAccessNote: 'Remote access is on for mac.tail.ts.net: requests for it need the password.',
      dataDir: '/d',
      databasePath: '/db.sqlite',
      agentsDir: '/a',
      templatesDir: '/t',
      schedulesDir: '/s',
      webhooksDir: '/w',
      toolsDir: '/tools',
      toolchainsDir: '/toolchains',
      servicesDir: '/services',
      helpDir: '/help',
      boardDir: expect.any(String) as string,
      claudeBin: '/fake',
      ghBin: '/fake-gh',
      defaultRepoPath: '/repo',
      maxRunning: 5,
      usageHold: 0.9,
      cardCostLimitUsd: 12.5,
      maxTurns: 50,
      timeLimitMinutes: 25,
      stuckQuietMinutes: 10,
      stuckRepeats: 3,
      issueSyncMinutes: 10,
    });
  });

  it('has no remote host unless one is set', () => {
    expect(loadConfig({})).not.toHaveProperty('remoteHost');
    expect(loadConfig({ AGENT_BOARD_REMOTE_HOST: '  ', AGENT_BOARD_PASSWORD_HASH: HASH })).not.toHaveProperty(
      'remoteHost',
    );
  });

  it('turns remote access on only with a password hash too, and says why it is off', () => {
    const hostOnly = loadConfig({ AGENT_BOARD_REMOTE_HOST: 'mac.tail.ts.net' });
    expect(hostOnly).not.toHaveProperty('remoteHost');
    expect(hostOnly).not.toHaveProperty('passwordHash');
    expect(hostOnly.remoteAccessNote).toBe(
      'Remote access is off: AGENT_BOARD_REMOTE_HOST is set but AGENT_BOARD_PASSWORD_HASH is not.',
    );
    expect(loadConfig({ AGENT_BOARD_PASSWORD_HASH: HASH })).not.toHaveProperty('passwordHash');
  });

  it('puts the database in the data folder when only that is given', () => {
    expect(loadConfig({ AGENT_BOARD_DATA_DIR: '/d' }).databasePath).toBe('/d/board.db');
  });
});
