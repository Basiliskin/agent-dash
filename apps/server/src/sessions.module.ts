import type { Provider } from '@nestjs/common';
import { join } from 'node:path';
import { AnalysisSession, FailureEvidence, Prevention } from './application/prevention.js';
import { FailureAnalyser, LessonDrafter, MainCheckout } from './application/sessions/ports.js';
import { ClaudeFailureAnalyser } from './infrastructure/claude/claude-failure-analyser.js';
import { ClaudeLessonDrafter } from './infrastructure/claude/claude-lesson-drafter.js';
import type { ServerConfig } from './infrastructure/config.js';
import { GitMainCheckout } from './infrastructure/git-main-checkout.js';

/** Lesson drafts take one haiku turn, for at most 2 minutes. */
const DRAFT = { model: 'haiku', timeoutMs: 120_000 };
/** Failure analyses read main with sonnet, for at most 40 turns and 15 minutes. */
const ANALYSIS = { model: 'sonnet', maxTurns: 40, timeoutMs: 15 * 60_000 };

/**
 * The short sessions the server runs outside the slots, for BoardModule: the lesson drafter, and prevention cards
 * (the checkout of main and the read-only session that analyse a failed task, both in `<dataDir>/analysis`, and the
 * service that turns the analysis into Backlog cards).
 */
export function sessionProviders(config: symbol): Provider[] {
  return [
    {
      provide: LessonDrafter,
      useFactory: (c: ServerConfig) =>
        new ClaudeLessonDrafter({ claudeBin: c.claudeBin, dataDir: c.dataDir, ...DRAFT }),
      inject: [config],
    },
    {
      provide: MainCheckout,
      useFactory: (c: ServerConfig) => new GitMainCheckout(join(c.dataDir, 'analysis')),
      inject: [config],
    },
    {
      provide: FailureAnalyser,
      useFactory: (c: ServerConfig) =>
        new ClaudeFailureAnalyser({ claudeBin: c.claudeBin, dir: join(c.dataDir, 'analysis'), ...ANALYSIS }),
      inject: [config],
    },
    AnalysisSession,
    FailureEvidence,
    Prevention,
  ];
}
