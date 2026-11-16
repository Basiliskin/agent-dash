import { describe, expect, it } from 'vitest';
import { ToolServerCatalog, usesPort, type ToolServer, type ToolServerFile } from './tool-server-ports.js';

const browser: ToolServer = {
  name: 'browser',
  kind: 'local',
  perProject: false,
  command: 'b',
  args: ['--port={{port}}'],
  env: {},
  tools: ['open'],
};

describe('usesPort', () => {
  it('is true for a local server whose arguments name the task’s port, and never for a remote one', () => {
    expect(usesPort(browser)).toBe(true);
    expect(usesPort({ ...browser, args: [] })).toBe(false);
    const remote: ToolServer = {
      name: 'db',
      kind: 'remote',
      perProject: true,
      type: 'sse',
      url: 'https://db.dev/{{port}}',
      headers: {},
      tools: ['query'],
    };
    expect(usesPort(remote)).toBe(false);
  });
});

describe('ToolServerCatalog', () => {
  it('is the port that lists every tool server file, usable or with its problem', async () => {
    class Listed extends ToolServerCatalog {
      list(): Promise<ToolServerFile[]> {
        return Promise.resolve([
          { name: 'browser', server: browser },
          { name: 'db', problem: 'x', perProject: true },
        ]);
      }
    }
    expect((await new Listed().list()).map((f) => f.name)).toEqual(['browser', 'db']);
  });
});
