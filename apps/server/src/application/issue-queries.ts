import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { IssueSyncView } from '@agent-board/events';
import { IssueSync } from './issue-sync.js';

/** How the GitHub Issues sync stands for each project, and the issues it could not handle. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetIssueSyncQuery {}

@QueryHandler(GetIssueSyncQuery)
export class GetIssueSyncHandler implements IQueryHandler<GetIssueSyncQuery, IssueSyncView[]> {
  constructor(private readonly sync: IssueSync) {}

  execute(): Promise<IssueSyncView[]> {
    return Promise.resolve(this.sync.views());
  }
}
