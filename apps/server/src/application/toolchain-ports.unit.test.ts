import { describe, expect, it } from 'vitest';
import {
  BuildFolders,
  ToolchainCatalog,
  type CleanedFiles,
  type ToolchainBuildFolder,
  type ToolchainFile,
} from './toolchain-ports.js';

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

describe('BuildFolders', () => {
  it('is the port that names a checkout’s own builds, or knows nothing of the tool, and deletes them', async () => {
    class Cargo extends BuildFolders {
      ownNames(input: { checkout: string; buildFolder: ToolchainBuildFolder }): Promise<string[] | undefined> {
        return Promise.resolve(input.buildFolder.variable === 'CARGO_TARGET_DIR' ? ['rent_core'] : undefined);
      }
      clean(input: { buildFolder: ToolchainBuildFolder; names: readonly string[] }): Promise<CleanedFiles> {
        return Promise.resolve({ files: input.names.length, bytes: 10 });
      }
    }
    const buildFolder = { variable: 'CARGO_TARGET_DIR', shared: '/t', perTask: 'target' };
    expect(await new Cargo().ownNames({ checkout: '/repo', buildFolder })).toEqual(['rent_core']);
    expect(await new Cargo().ownNames({ checkout: '/repo', buildFolder: { ...buildFolder, variable: 'X' } })).toBe(
      undefined,
    );
    expect(await new Cargo().clean({ buildFolder, names: ['rent_core'] })).toEqual({ files: 1, bytes: 10 });
  });
});
