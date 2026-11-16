import type { Provider } from '@nestjs/common';
import { GetGettingStartedHandler, GetHelpHandler, HelpArticles, SetupChecks } from './application/help.js';
import type { ServerConfig } from './infrastructure/config.js';
import { CliSetupChecks, FileHelpArticles } from './infrastructure/file-help-articles.js';

/** Help, for BoardModule: the article files, the checks the Getting started checklist runs, and their queries. */
export function helpProviders(config: symbol): Provider[] {
  return [
    { provide: HelpArticles, useFactory: (c: ServerConfig) => new FileHelpArticles(c.helpDir), inject: [config] },
    {
      provide: SetupChecks,
      useFactory: (c: ServerConfig) => new CliSetupChecks(c.claudeBin, c.ghBin),
      inject: [config],
    },
    GetHelpHandler,
    GetGettingStartedHandler,
  ];
}
