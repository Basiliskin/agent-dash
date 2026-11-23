import type { Provider } from '@nestjs/common';
import { CreateAgentHandler } from './application/create-agent.js';
import { CreateTemplateHandler } from './application/create-template.js';
import { AgentFolders } from './application/ports.js';
import type { ServerConfig } from './infrastructure/config.js';
import { FileAgentFolders } from './infrastructure/file-agent-folders.js';

/** Making agents from skills and templates from composed chains, for BoardModule: the folders written, and the commands. */
export function agentProviders(config: symbol): Provider[] {
  return [
    { provide: AgentFolders, useFactory: (c: ServerConfig) => new FileAgentFolders(c.agentsDir), inject: [config] },
    CreateAgentHandler,
    CreateTemplateHandler,
  ];
}
