import type { Provider } from '@nestjs/common';
import { CreateAgentHandler } from './application/create-agent.js';
import { AgentFolders } from './application/ports.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileAgentFolders } from './infrastructure/file-agent-folders.js';

/** Making agents from skills, for BoardModule: the agents' folders it writes, and its command. */
export function agentProviders(config: symbol): Provider[] {
  return [
    { provide: AgentFolders, useFactory: (c: ServerConfig) => new FileAgentFolders(c.agentsDir), inject: [config] },
    CreateAgentHandler,
  ];
}
