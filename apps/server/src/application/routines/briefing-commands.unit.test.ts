import { describe, expect, it } from 'vitest';
import { cutOffBriefing } from '../../domain/briefing.js';
import {
  BriefingNotFoundError,
  ReadAllBriefingsCommand,
  ReadAllBriefingsHandler,
  ReadBriefingCommand,
  ReadBriefingHandler,
  RunRoutineCommand,
  RunRoutineHandler,
} from './briefing-commands.js';
import { fakeRoutines } from './routine-fakes.test.js';

function withBriefings() {
  const app = fakeRoutines();
  for (const id of ['b1', 'b2']) {
    app.store.made.set(id, cutOffBriefing('morning', { briefingId: id, title: 'Morning', startedAt: 'T1' }, 'T2'));
  }
  return app;
}

describe('briefing commands', () => {
  it('runs a routine now', async () => {
    const app = fakeRoutines();
    await new RunRoutineHandler(app.runner).execute(new RunRoutineCommand('morning'));
    expect(app.store.events[0]?.type).toBe('routine.started');
  });

  it('marks one briefing Read, once', async () => {
    const app = withBriefings();
    const handler = new ReadBriefingHandler(app.records);
    expect(await handler.execute(new ReadBriefingCommand('b1'))).toMatchObject({ id: 'b1', readAt: app.clock.at });
    expect(await handler.execute(new ReadBriefingCommand('b1'))).toMatchObject({ id: 'b1', readAt: app.clock.at });
    expect(app.store.events).toHaveLength(1);
    await expect(handler.execute(new ReadBriefingCommand('b9'))).rejects.toThrow(BriefingNotFoundError);
  });

  it('marks every Unread briefing Read', async () => {
    const app = withBriefings();
    expect(new ReadAllBriefingsCommand()).toBeDefined();
    await new ReadAllBriefingsHandler(app.records).execute();
    expect(app.store.events.map((e) => e.type)).toEqual(['briefing.read', 'briefing.read']);
    expect(app.store.briefings().every((b) => b.readAt === app.clock.at)).toBe(true);
  });
});
