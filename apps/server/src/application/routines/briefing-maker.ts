import { Injectable } from '@nestjs/common';
import type { Briefing } from '@agent-board/events';
import { buildBriefingPrompt } from '../../domain/briefing-prompt.js';
import { lastSuccessful, waitingItems } from '../../domain/briefing-tracking.js';
import { briefingOf, type BriefingSession } from '../../domain/briefing.js';
import type { BriefingStart } from '../../domain/routine-runs.js';
import type { Routine } from '../../domain/routines.js';
import { BriefingAgent, type BriefingAgentInput } from './ports.js';
import { RoutineRecords } from './routine-records.js';
import { RoutineSources } from './routine-sources.js';

/**
 * Makes one briefing: checks which accounts are connected, runs the read-only session and reads its answer. A routine's
 * briefings and a draft's trial are both made here, so a trial gets the same tools and limits. Records nothing.
 */
@Injectable()
export class BriefingMaker {
  constructor(
    private readonly records: RoutineRecords,
    private readonly sources: RoutineSources,
    private readonly agent: BriefingAgent,
  ) {}

  async make(routine: Routine, start: BriefingStart): Promise<Briefing> {
    const { sources, jira } = await this.sources.check();
    const previous = lastSuccessful(this.records.store.briefings(), routine);
    const waiting = previous === undefined ? [] : waitingItems(previous);
    const input = {
      briefingId: start.briefingId,
      prompt: buildBriefingPrompt(routine, sources, new Date(start.startedAt), waiting),
      model: routine.model,
      costLimitUsd: routine.costLimitUsd,
      github: sources.connected.includes('github'),
      ...(jira === undefined ? {} : { jira }),
    };
    const session = sources.connected.length === 0 ? {} : { session: await this.session(input) };
    const run = { sources, ...session, ...(previous === undefined ? {} : { previous }) };
    return briefingOf(routine, start, run, this.records.context().at);
  }

  private session(input: BriefingAgentInput): Promise<BriefingSession> {
    return this.agent.run(input).catch((error: unknown): BriefingSession => ({
      kind: 'failed',
      reason: 'error',
      message: String(error),
    }));
  }
}
