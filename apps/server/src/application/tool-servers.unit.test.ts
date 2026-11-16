import { describe, expect, it } from 'vitest';
import type { ToolServer } from './tool-server-ports.js';
import { agentServerStatus, agentServers, toolServerViews } from './tool-servers.js';

const server: ToolServer = {
  name: 'browser',
  kind: 'local',
  perProject: false,
  command: 'b',
  args: ['--port={{port}}'],
  env: {},
  tools: ['open'],
};
const db: ToolServer = {
  name: 'db',
  kind: 'remote',
  perProject: true,
  type: 'http',
  url: 'https://db.dev/mcp',
  headers: {},
  tools: ['query'],
};
const files = [
  { name: 'browser', server },
  { name: 'other', server: { ...server, name: 'other', args: [] } },
  { name: 'broken', problem: 'it is not JSON' },
  { name: 'db', server: db },
  { name: 'vault', problem: 'its header A needs B set', perProject: true },
];

describe('agentServerStatus', () => {
  it('says which of the agent’s servers cannot be used, and why', () => {
    expect(agentServerStatus({ mcp: ['browser', 'broken', 'gone'] }, files)).toEqual([
      { name: 'browser' },
      { name: 'broken', problem: 'it is not JSON' },
      { name: 'gone', problem: 'there is no tool server file tools/gone.json' },
    ]);
  });
});

describe('agentServers', () => {
  it('gives only the servers the agent names, or refuses when one cannot be used', () => {
    expect(agentServers({ name: 'checker', mcp: ['browser'] }, files)).toEqual({ servers: [server], skipped: [] });
    expect(() => agentServers({ name: 'checker', mcp: ['browser', 'gone'] }, files)).toThrow(
      "checker's tool server gone cannot be used: there is no tool server file tools/gone.json",
    );
    expect(() => agentServers({ name: 'checker', mcp: ['broken'] }, files)).toThrow(
      "checker's tool server broken cannot be used: it is not JSON",
    );
  });

  it('gives a per-project server only when the card’s project ticked it on, and says why it skipped one', () => {
    const agent = { name: 'checker', mcp: ['browser', 'db', 'vault'] };
    expect(agentServers(agent, files, ['db'])).toEqual({
      servers: [server, db],
      skipped: [{ name: 'vault', reason: 'not on for this project' }],
    });
    expect(agentServers(agent, files)).toEqual({
      servers: [server],
      skipped: [
        { name: 'db', reason: 'the card has no project' },
        { name: 'vault', reason: 'the card has no project' },
      ],
    });
    expect(() => agentServers(agent, files, ['db', 'vault'])).toThrow(
      "checker's tool server vault cannot be used: its header A needs B set",
    );
  });
});

describe('toolServerViews', () => {
  it('lists every file with whether it is per-project, remote, or broken', () => {
    expect(toolServerViews(files)).toEqual([
      { name: 'browser', perProject: false },
      { name: 'other', perProject: false },
      { name: 'broken', perProject: false, problem: 'it is not JSON' },
      { name: 'db', perProject: true, remote: true },
      { name: 'vault', perProject: true, problem: 'its header A needs B set' },
    ]);
  });
});
