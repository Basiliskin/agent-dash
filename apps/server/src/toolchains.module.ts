import type { Provider } from '@nestjs/common';
import { homedir } from 'node:os';
import { GetToolchainsHandler, SetProjectToolchainsHandler } from './application/project-commands.js';
import { BuildFolderCleanup } from './application/build-folder-cleanup.js';
import { BuildFolders, ToolchainCatalog } from './application/toolchain-ports.js';
import { CargoBuildFolders } from './infrastructure/cargo-build-folders.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileToolchainCatalog } from './infrastructure/file-toolchain-catalog.js';

/**
 * The toolchain files, read from `toolchains/` with `~/` as the user's home folder, the project's picker of them, and
 * the cleanup of a project's builds from their shared build folders.
 */
export function toolchainProviders(config: symbol): Provider[] {
  return [
    {
      provide: ToolchainCatalog,
      useFactory: (c: ServerConfig) => new FileToolchainCatalog(c.toolchainsDir, homedir()),
      inject: [config],
    },
    { provide: BuildFolders, useFactory: () => new CargoBuildFolders() },
    BuildFolderCleanup,
    SetProjectToolchainsHandler,
    GetToolchainsHandler,
  ];
}
