import { describe, expect, it } from 'vitest';
import { DomainError } from '../../domain/domain-error.js';
import { FakeAgents, settle } from '../fakes.test.js';
import type { DraftAnswer } from '../sessions/ports.js';
import { RoutineWriterSession } from './ports.js';
import { fakeRoutines } from './routine-fakes.test.js';
import { RoutineNotFoundError } from './routine-runner.js';
import { RoutineTrials } from './routine-trials.js';
import {
  AskRoutineWriterCommand,
  AskRoutineWriterHandler,
  DeleteRoutineCommand,
  DeleteRoutineHandler,
  RoutineWriterTurn,
  SaveRoutineCommand,
  SaveRoutineHandler,
  TryRoutineCommand,
  TryRoutineHandler,
} from './routine-writer-commands.js';

const FIELDS = { title: 'Evening', cron: '0 18 * * *', instructions: 'Reviews' };
const DAY_AGO = '2020-01-01T00:00:00.000Z';

describe('saving and deleting a routine', () => {
  const start = () => {
    const app = fakeRoutines();
    const save = new SaveRoutineHandler(app.catalog, app.records);
    return {
      app,
      save: (name: string, fields: object, created: boolean) =>
        save.execute(new SaveRoutineCommand(name, { ...fields }, created)),
      remove: (name: string) =>
        new DeleteRoutineHandler(app.catalog, app.records).execute(new DeleteRoutineCommand(name)),
    };
  };

  it('writes a new routine’s file and records it', async () => {
    const { app, save } = start();
    await save('evening', FIELDS, true);
    const saved = { ...FIELDS, model: 'sonnet', costLimitUsd: 1 };
    expect(app.catalog.files.at(-1)).toEqual({ name: 'evening', routine: { name: 'evening', ...saved } });
    expect(app.store.events).toMatchObject([
      { type: 'routine.saved', routine: 'evening', actor: { kind: 'user' }, created: true, ...saved },
    ]);
  });

  it('refuses a taken name, a missing file, and a file its reader would refuse, and writes nothing', async () => {
    const { app, save, remove } = start();
    const files = app.catalog.files;
    await expect(save('morning', FIELDS, true)).rejects.toThrow('There is already a routine named morning');
    await expect(save('evening', FIELDS, false)).rejects.toThrow(RoutineNotFoundError);
    await expect(save('evening', { ...FIELDS, tools: ['Bash'] }, true)).rejects.toThrow(DomainError);
    await expect(save('../evening', FIELDS, true)).rejects.toThrow(DomainError);
    await expect(remove('evening')).rejects.toThrow(RoutineNotFoundError);
    expect(app.catalog.files).toEqual(files);
    expect(app.store.events).toEqual([]);
  });

  it('makes only one of several new routines saved at once with the same name', async () => {
    const { app, save } = start();
    const titles = ['T1', 'T2', 'T3'];
    const saves = await Promise.allSettled(titles.map((title) => save('twin', { ...FIELDS, title }, true)));
    expect(saves.map((s) => s.status)).toEqual(['fulfilled', 'rejected', 'rejected']);
    expect(app.catalog.files.at(-1)).toMatchObject({ name: 'twin', routine: { title: 'T1' } });
    expect(app.store.events).toMatchObject([{ type: 'routine.saved', title: 'T1' }]);
  });

  it('counts a changed time from now, so one already past today is not made up, and leaves the rest alone', async () => {
    const { app, save } = start();
    app.store.state.set('morning', { routine: 'morning', handledAt: DAY_AGO });
    await save('morning', { ...FIELDS, cron: app.routine.cron }, false);
    expect(app.store.runs()).toEqual([{ routine: 'morning', handledAt: DAY_AGO }]);
    await save('morning', FIELDS, false);
    expect(app.store.runs()).toEqual([{ routine: 'morning', handledAt: app.clock.at }]);
    expect(app.store.events).toMatchObject([{ created: false }, { created: false }]);
  });

  it.each([
    ['new', true],
    ['changed', false],
  ])('makes up no time just past for a %s routine that never ran', async (_, created) => {
    const { app, save } = start();
    if (created) app.catalog.files = [];
    const past = new Date(Date.parse(app.clock.at) - 60_000);
    const cron = `${String(past.getMinutes())} ${String(past.getHours())} * * *`;
    await save('morning', { ...FIELDS, cron }, created);
    await app.runner.run();
    expect(app.store.events.map((e) => e.type)).toEqual(['routine.saved']);
  });

  it('mends a file that could not be used', async () => {
    const { app, save } = start();
    app.catalog.files = [{ name: 'morning', problem: 'x' }];
    await save('morning', FIELDS, false);
    expect(app.catalog.files).toMatchObject([{ routine: { title: 'Evening' } }]);
  });

  it('deletes the file and records it; its briefings stay', async () => {
    const { app, remove } = start();
    await remove('morning');
    expect(app.catalog.files).toEqual([]);
    expect(app.store.events).toMatchObject([{ type: 'routine.deleted', routine: 'morning', actor: { kind: 'user' } }]);
  });
});

describe('starting a trial briefing', () => {
  it('starts one from a draft, and refuses a draft the file’s reader would, spending nothing', async () => {
    const app = fakeRoutines();
    const handler = new TryRoutineHandler(new RoutineTrials(app.maker, app.records));
    const costly = handler.execute(new TryRoutineCommand('evening', { ...FIELDS, costLimitUsd: 0 }));
    await expect(costly).rejects.toThrow('"costLimitUsd" must be');
    await settle();
    expect(app.agent.inputs).toEqual([]);
    const { id } = await handler.execute(new TryRoutineCommand('evening', FIELDS));
    await settle();
    expect(app.agent.inputs).toMatchObject([{ briefingId: id, model: 'sonnet', costLimitUsd: 1 }]);
  });
});

class FakeWriter extends RoutineWriterSession {
  readonly asked: { prompt: string; model: string | undefined }[] = [];
  answers: DraftAnswer | Error = { text: '<reply>{"say":"Which repos?"}</reply>', costUsd: 0.01 };

  answer(prompt: string, model: string | undefined): Promise<DraftAnswer> {
    this.asked.push({ prompt, model });
    return this.answers instanceof Error ? Promise.reject(this.answers) : Promise.resolve(this.answers);
  }
}

describe('the routine writer’s turn', () => {
  const start = () => {
    const app = fakeRoutines();
    const agents = new FakeAgents();
    agents.names.push('routine-writer');
    const writer = new FakeWriter();
    const turn = new RoutineWriterTurn(agents, writer);
    const handler = new AskRoutineWriterHandler(turn, app.sources, app.catalog, app.records);
    const messages = [{ from: 'user', text: 'My reviews' }] as const;
    return {
      writer,
      ask: (draft?: Record<string, unknown>) => handler.execute(new AskRoutineWriterCommand(messages, draft)),
    };
  };

  it('answers from the agent’s role, the talk and the draft on the page', async () => {
    const { writer, ask } = start();
    expect(await ask()).toEqual({ text: 'Which repos?', costUsd: 0.01 });
    await ask({ title: 'Half done' });
    expect(writer.asked[0]?.prompt).toContain('Role of routine-writer.');
    expect(writer.asked[0]?.prompt).toContain('User: My reviews');
    expect(writer.asked[0]?.prompt).toContain('Names already taken: morning.');
    expect(writer.asked[1]?.prompt).toContain('"title": "Half done"');
  });

  it('says in words why it could not answer', async () => {
    const { writer, ask } = start();
    writer.answers = new Error('no login');
    await expect(ask()).rejects.toThrow('The routine writer could not answer: no login');
  });
});
