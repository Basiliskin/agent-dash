import { describe, expect, it } from 'vitest';
import { usesPort } from './ports.js';
import { agentServerStatus, agentServers } from './tool-servers.js';

const server = { name: 'browser', command: 'b', args: ['--port={{port}}'], env: {}, tools: ['open'] };
const files = [
  { name: 'browser', server },
  { name: 'other', server: { ...server, name: 'other', args: [] } },
  { name: 'broken', problem: 'it is not JSON' },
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
    expect(agentServers({ name: 'checker', mcp: ['browser'] }, files)).toEqual([server]);
    expect(() => agentServers({ name: 'checker', mcp: ['browser', 'gone'] }, files)).toThrow(
      "checker's tool server gone cannot be used: there is no tool server file tools/gone.json",
    );
  });
});

describe('usesPort', () => {
  it('is true for a server whose arguments name the task’s port', () => {
    expect(usesPort(server)).toBe(true);
    expect(usesPort({ ...server, args: [] })).toBe(false);
  });
});
