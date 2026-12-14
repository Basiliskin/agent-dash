import { describe, expect, it } from 'vitest';
import { ToolchainCatalog, type ToolchainFile } from './toolchain-ports.js';

describe('ToolchainCatalog', () => {
  it('is the port that lists every toolchain file, usable or with its problem', async () => {
    class Listed extends ToolchainCatalog {
      list(): Promise<ToolchainFile[]> {
        return Promise.resolve([
          { name: 'rust', toolchain: { name: 'rust', read: [], write: [], websites: [], env: {} } },
          { name: 'broken', problem: 'it is not JSON' },
        ]);
      }
    }
    expect((await new Listed().list()).map((f) => f.name)).toEqual(['rust', 'broken']);
  });
});
