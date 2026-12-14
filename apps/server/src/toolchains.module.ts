import type { Provider } from '@nestjs/common';
import { homedir } from 'node:os';
import { GetToolchainsHandler, SetProjectToolchainsHandler } from './application/project-commands.js';
import { ToolchainCatalog } from './application/toolchain-ports.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileToolchainCatalog } from './infrastructure/file-toolchain-catalog.js';

/** The toolchain files, read from `toolchains/` with `~/` as the user's home folder, and the project's picker of them. */
export function toolchainProviders(config: symbol): Provider[] {
  return [
    {
      provide: ToolchainCatalog,
      useFactory: (c: ServerConfig) => new FileToolchainCatalog(c.toolchainsDir, homedir()),
      inject: [config],
    },
    SetProjectToolchainsHandler,
    GetToolchainsHandler,
  ];
}
