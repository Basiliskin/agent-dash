import { describe, expect, it } from 'vitest';
import { settle } from '../fakes.test.js';
import { ANSWER, fakeRoutines } from './routine-fakes.test.js';
import { RoutineRecords } from './routine-records.js';
import { RoutineNotFoundError, RoutineRunner } from './routine-runner.js';

const DAY_MS = 86_400_000;

function dayLater(app: ReturnType<typeof fakeRoutines>): void {
  app.clock.at = new Date(Date.parse(app.clock.at) + DAY_MS).toISOString();
}

describe(RoutineRunner.name, () => {
  it('makes a due routine’s briefing once, with its own model and limit, and ignores a bad file', async () => {
    const app = fakeRoutines();
    app.catalog.files = [{ name: 'bad', problem: 'x' }, ...app.catalog.files];
    await Promise.all([app.runner.run(), app.runner.run()]);
    await settle();
    expect(app.agent.inputs).toMatchObject([{ briefingId: 'id-1', model: 'haiku', costLimitUsd: 2, github: true }]);
    expect(app.agent.inputs[0]).not.toHaveProperty('jira');

    app.agent.finish();
    await settle();
    await app.runner.run();
    expect(app.store.briefings()).toMatchObject([{ id: 'id-1', status: 'complete', costUsd: 0.2 }]);
    expect(app.store.events.map((e) => e.type)).toEqual(['routine.started', 'briefing.made']);
    expect(app.records).toBeInstanceOf(RoutineRecords);
  });

  it('compares with the last briefing that did not fail, until the instructions change', async () => {
    const app = fakeRoutines();
    const make = async (end: () => void) => {
      await app.runner.runNow('morning');
      await settle();
      end();
      await settle();
      dayLater(app);
      return app.store.briefings()[0];
    };
    const answer = () => {
      app.agent.finish();
    };
    expect(await make(answer)).toMatchObject({ summary: '1 new. Fine' });
    expect(app.agent.inputs[0]?.prompt).not.toContain('last briefing');
    const failed = await make(() => {
      app.agent.reject();
    });
    expect(failed?.status).toBe('failed');
    const third = await make(answer);
    expect(third?.needsYou[0]?.change).toEqual({ kind: 'still_open', days: 2 });
    expect(app.agent.inputs[2]?.prompt).toContain('- {"key":"https://github.com/o/r/pull/7","title":"Search"');

    app.catalog.files = [{ name: 'morning', routine: { ...app.routine, instructions: 'Other' } }];
    expect(await make(answer)).toMatchObject({ summary: '1 new. Fine', instructions: 'Other' });
    expect(app.agent.inputs[3]?.prompt).not.toContain('last briefing');
  });

  it('gives the agent Jira when it is connected', async () => {
    const app = fakeRoutines();
    const base = { name: 'atlassian', kind: 'local', command: 'x', args: [], env: {}, perProject: false } as const;
    app.servers.files = [{ name: 'atlassian', server: { ...base, tools: ['getJiraIssue'] } }];
    await app.runner.run();
    await settle();
    expect(app.agent.inputs[0]?.jira?.tools).toEqual(['getJiraIssue']);
  });

  it('skips a time that comes while the previous briefing is being made, once, and never makes it up', async () => {
    const app = fakeRoutines();
    await app.runner.run();
    await settle();
    dayLater(app);
    await app.runner.run();
    await app.runner.run();
    expect(app.store.events.map((e) => e.type)).toEqual(['routine.started', 'routine.skipped']);
    app.agent.finish(ANSWER);
    await settle();
    await app.runner.run();
    await settle();
    expect(app.agent.inputs).toHaveLength(1);
    expect(app.store.runs()).toEqual([{ routine: 'morning', handledAt: app.clock.at }]);
  });

  it('makes a Failed briefing, with no session, when no account is connected', async () => {
    const app = fakeRoutines();
    app.login.state = { state: 'not_connected', why: 'gh is not signed in.' };
    await app.runner.run();
    await settle();
    expect(app.agent.inputs).toEqual([]);
    expect(app.store.briefings()).toMatchObject([{ status: 'failed' }]);
  });

  it('makes a Failed briefing when the session breaks, and does not retry', async () => {
    const app = fakeRoutines();
    await app.runner.run();
    await settle();
    app.agent.reject();
    await settle();
    await app.runner.run();
    await settle();
    expect(app.store.briefings()[0]?.summary).toBe('Claude Code stopped with an error: Error: no disk');
    expect(app.agent.inputs).toHaveLength(1);
  });

  it('records a briefing cut off by a restart, or one it could not save, as Failed', async () => {
    const app = fakeRoutines();
    await app.runner.run();
    await settle();
    await app.newRunner().run();
    expect(app.store.briefings()).toMatchObject([{ id: 'id-1', status: 'failed' }]);

    const other = fakeRoutines();
    await other.runner.run();
    await settle();
    other.store.failNext = true;
    other.agent.finish();
    await settle();
    expect(other.store.briefings()).toEqual([]);
    await other.runner.run();
    expect(other.store.briefings()[0]?.summary).toContain('cut off');
  });

  it('tries again at the next tick when a start could not be recorded', async () => {
    const app = fakeRoutines();
    app.store.failNext = true;
    await app.runner.run();
    expect(app.store.events).toEqual([]);
    await app.runner.run();
    expect(app.store.events).toHaveLength(1);
  });

  it('runs a routine now, unless it is unknown, unusable or already being made', async () => {
    const app = fakeRoutines();
    app.catalog.files.push({ name: 'bad', problem: 'it is not JSON' });
    await app.runner.runNow('morning');
    expect(app.store.events).toMatchObject([{ type: 'routine.started', actor: { kind: 'user' } }]);
    await expect(app.runner.runNow('morning')).rejects.toThrow('still being made');
    await expect(app.runner.runNow('bad')).rejects.toThrow('routines/bad.json cannot be used: it is not JSON');
    await expect(app.runner.runNow('none')).rejects.toThrow(RoutineNotFoundError);
  });

  it('leaves the briefing out when the routine’s state is gone', async () => {
    const app = fakeRoutines();
    await app.runner.run();
    await settle();
    app.store.state.clear();
    app.agent.finish();
    await settle();
    expect(app.store.briefings()).toEqual([]);
  });
});
