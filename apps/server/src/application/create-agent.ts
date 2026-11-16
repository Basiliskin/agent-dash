import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { agentCreated, newAgent, type NewAgentInput } from '../domain/new-agent.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog, AgentFolders, TriggerLog } from './ports.js';

/** Makes a new agent folder from a skill folder the user picked on the Agents page. */
export class CreateAgentCommand {
  constructor(readonly input: NewAgentInput) {}
}

/**
 * Checks the new agent as the loader would read it, against the agents there now, writes its folder, then records
 * `agent.created`, as a lesson writes `role.md` before its event. It never changes an agent that exists.
 */
@CommandHandler(CreateAgentCommand)
export class CreateAgentHandler implements ICommandHandler<CreateAgentCommand, void> {
  constructor(
    private readonly agents: AgentCatalog,
    private readonly folders: AgentFolders,
    private readonly log: TriggerLog,
    private readonly cards: CardAccess,
  ) {}

  async execute({ input }: CreateAgentCommand): Promise<void> {
    const taken = (await this.agents.list()).map((agent) => agent.name);
    const agent = newAgent(input, taken);
    await this.folders.create(agent);
    this.log.append(agentCreated(agent, this.cards.context()));
  }
}
