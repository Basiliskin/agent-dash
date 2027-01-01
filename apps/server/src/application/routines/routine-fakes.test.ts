// In-memory fakes for the routines' ports. Not a test suite itself.
import type { Briefing, BriefingMade, RoutineEvent } from '@agent-board/events';
import type { BriefingSession } from '../../domain/briefing.js';
import type { RoutineChange, RoutineRun } from '../../domain/routine-runs.js';
import type { Routine } from '../../domain/routines.js';
import { FakeToolServers, FixedClock, SequentialIds } from '../fakes.test.js';
import {
  BriefingAgent,
  GitHubLogin,
  RoutineCatalog,
  RoutineStore,
  type BriefingAgentInput,
  type GitHubLoginState,
  type RoutineFile,
} from './ports.js';
import { BriefingMaker } from './briefing-maker.js';
import { RoutineRecords } from './routine-records.js';
import { RoutineRunner } from './routine-runner.js';
import { RoutineSources } from './routine-sources.js';

class FakeRoutineCatalog extends RoutineCatalog {
  files: RoutineFile[] = [];
  list(): Promise<RoutineFile[]> {
    return Promise.resolve(this.files);
  }
  async create(routine: Routine): Promise<boolean> {
    if (this.files.some((f) => f.name === routine.name)) return false;
    await this.save(routine);
    return true;
  }
  save(routine: Routine): Promise<void> {
    this.files = [...this.files.filter((f) => f.name !== routine.name), { name: routine.name, routine }];
    return Promise.resolve();
  }
  remove(name: string): Promise<void> {
    this.files = this.files.filter((f) => f.name !== name);
    return Promise.resolve();
  }
}

class FakeRoutineStore extends RoutineStore {
  readonly events: RoutineEvent[] = [];
  readonly state = new Map<string, RoutineRun>();
  readonly made = new Map<string, Briefing>();
  /** The next save throws, as a full disk would. */
  failNext = false;

  runs(): RoutineRun[] {
    return [...this.state.values()];
  }
  briefings(): Briefing[] {
    return [...this.made.values()].reverse();
  }
  briefing(id: string): Briefing | undefined {
    return this.made.get(id);
  }
  madeSince(routine: string, since: string): BriefingMade[] {
    return this.events.filter((e) => e.type === 'briefing.made').filter((e) => e.routine === routine && e.at >= since);
  }
  save({ run, briefings = [], events }: RoutineChange): void {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('disk full');
    }
    if (run) this.state.set(run.routine, run);
    for (const briefing of briefings) this.made.set(briefing.id, briefing);
    this.events.push(...events);
  }
}

export class FakeGitHubLogin extends GitHubLogin {
  state: GitHubLoginState = 'connected';
  check(): Promise<GitHubLoginState> {
    return Promise.resolve(this.state);
  }
}

/** Remembers each session asked for; the test ends them in order with `finish` or `reject`. */
class FakeBriefingAgent extends BriefingAgent {
  readonly inputs: BriefingAgentInput[] = [];
  private readonly open: { resolve: (s: BriefingSession) => void; reject: (e: Error) => void }[] = [];

  run(input: BriefingAgentInput): Promise<BriefingSession> {
    this.inputs.push(input);
    return new Promise((resolve, reject) => this.open.push({ resolve, reject }));
  }
  finish(session: BriefingSession = ANSWER): void {
    this.open.shift()?.resolve(session);
  }
  reject(): void {
    this.open.shift()?.reject(new Error('no disk'));
  }
}

export const ANSWER: BriefingSession = {
  kind: 'answered',
  text: '<briefing>{"summary":"Fine","needsYou":[{"title":"Search","key":"https://github.com/o/r/pull/7"}]}</briefing>',
  failed: [],
  costUsd: 0.2,
};

/** Routines over fakes of every port, with one routine due now. */
export interface FakeRoutines {
  readonly catalog: FakeRoutineCatalog;
  readonly store: FakeRoutineStore;
  readonly login: FakeGitHubLogin;
  readonly servers: FakeToolServers;
  readonly agent: FakeBriefingAgent;
  readonly clock: FixedClock;
  readonly records: RoutineRecords;
  readonly sources: RoutineSources;
  readonly maker: BriefingMaker;
  readonly runner: RoutineRunner;
  /** A runner over the same store, as the server has after a restart. */
  readonly newRunner: () => RoutineRunner;
  readonly routine: Routine;
}

export function fakeRoutines(): FakeRoutines {
  const catalog = new FakeRoutineCatalog();
  const store = new FakeRoutineStore();
  const login = new FakeGitHubLogin();
  const servers = new FakeToolServers();
  const agent = new FakeBriefingAgent();
  const clock = new FixedClock();
  const records = new RoutineRecords(store, clock, new SequentialIds());
  const sources = new RoutineSources(login, servers);
  const maker = new BriefingMaker(records, sources, agent);
  const newRunner = () => new RoutineRunner(catalog, records, maker);
  const now = new Date(clock.at);
  /** A routine due at the fake clock's minute, every day, in whatever time zone the tests run in. */
  const cron = `${String(now.getMinutes())} ${String(now.getHours())} * * *`;
  const routine = { name: 'morning', title: 'Morning', cron, instructions: 'Reviews', model: 'haiku', costLimitUsd: 2 };
  catalog.files = [{ name: 'morning', routine }];
  const fakes = { catalog, store, login, servers, agent, clock, records, sources, maker };
  return { ...fakes, runner: newRunner(), newRunner, routine };
}
