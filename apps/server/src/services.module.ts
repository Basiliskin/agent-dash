import type { Provider } from '@nestjs/common';
import { GetServicesHandler, SetProjectServicesHandler } from './application/project-commands.js';
import { Passwords, ServiceCatalog, ServiceServers } from './application/service-ports.js';
import { ServiceCleanup } from './application/service-cleanup.js';
import { TaskServices } from './application/task-services.js';
import { CommandServiceServers, RandomPasswords } from './infrastructure/command-service-servers.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileServiceCatalog } from './infrastructure/file-service-catalog.js';
import { secretVariables } from './infrastructure/secret-variables.js';

/**
 * The service files, read from `services/` with their admin logins from the board's variables, the project's picker,
 * and what gives each task its own databases on them.
 */
export function serviceProviders(config: symbol, boardEnv: symbol): Provider[] {
  return [
    {
      provide: ServiceCatalog,
      useFactory: (c: ServerConfig, env: Record<string, string | undefined>) =>
        new FileServiceCatalog(c.servicesDir, env),
      inject: [config, boardEnv],
    },
    {
      provide: ServiceServers,
      useFactory: (c: ServerConfig) => new CommandServiceServers(secretVariables(c)),
      inject: [config],
    },
    { provide: Passwords, useClass: RandomPasswords },
    ServiceCleanup,
    TaskServices,
    SetProjectServicesHandler,
    GetServicesHandler,
  ];
}
