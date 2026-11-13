import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { AgentView, CapacityView, TemplateView } from '@agent-board/events';
import { AgentCatalog, TemplateCatalog, type AgentProfile } from './ports.js';
import { TaskScheduler } from './task-scheduler.js';

const WEB_TOOLS = ['WebFetch', 'WebSearch'];

/** Every agent, as the board shows them. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetAgentsQuery {}

@QueryHandler(GetAgentsQuery)
export class GetAgentsHandler implements IQueryHandler<GetAgentsQuery, AgentView[]> {
  constructor(private readonly agents: AgentCatalog) {}

  async execute(): Promise<AgentView[]> {
    return (await this.agents.list()).map(toAgentView);
  }
}

/** Every chain template, as the board offers them for new cards. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetTemplatesQuery {}

@QueryHandler(GetTemplatesQuery)
export class GetTemplatesHandler implements IQueryHandler<GetTemplatesQuery, TemplateView[]> {
  constructor(private readonly templates: TemplateCatalog) {}

  async execute(): Promise<TemplateView[]> {
    return (await this.templates.list()).map((t) => ({
      name: t.name,
      summary: t.summary,
      tasks: t.tasks.map((task) => ({ agent: task.agent, title: task.title })),
    }));
  }
}

/** How many tasks run, how many may, and whether plan usage holds new starts. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetCapacityQuery {}

@QueryHandler(GetCapacityQuery)
export class GetCapacityHandler implements IQueryHandler<GetCapacityQuery, CapacityView> {
  constructor(private readonly scheduler: TaskScheduler) {}

  execute(): Promise<CapacityView> {
    return Promise.resolve(this.scheduler.capacity());
  }
}

export function toAgentView(profile: AgentProfile): AgentView {
  return {
    name: profile.name,
    summary: profile.role.split('\n').find((line) => line.trim() !== '') ?? '',
    tools: [...profile.tools],
    web: profile.tools.some((tool) => WEB_TOOLS.includes(tool)),
    ...(profile.model === undefined ? {} : { model: profile.model }),
    maxTurns: profile.maxTurns,
    timeLimitMinutes: profile.timeLimitMinutes,
  };
}
