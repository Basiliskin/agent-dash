import type { Provider } from '@nestjs/common';
import { GetServicesHandler, SetProjectServicesHandler } from './application/project-commands.js';
import { ServiceCatalog } from './application/service-ports.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileServiceCatalog } from './infrastructure/file-service-catalog.js';

/** The service files, read from `services/` with their admin logins from the board's variables, and the project's picker. */
export function serviceProviders(config: symbol, boardEnv: symbol): Provider[] {
  return [
    {
      provide: ServiceCatalog,
      useFactory: (c: ServerConfig, env: Record<string, string | undefined>) =>
        new FileServiceCatalog(c.servicesDir, env),
      inject: [config, boardEnv],
    },
    SetProjectServicesHandler,
    GetServicesHandler,
  ];
}
