import type { Provider } from '@nestjs/common';
import { join } from 'node:path';
import { AnalysisSession, FailureEvidence, Prevention } from './application/prevention.js';
import { SendBackDrafting } from './application/send-back-drafting.js';
import { FailureAnalyser, LessonDrafter, MainCheckout, SendBackDrafter } from './application/sessions/ports.js';
import { ClaudeFailureAnalyser } from './infrastructure/claude/claude-failure-analyser.js';
import { ClaudeLessonDrafter } from './infrastructure/claude/claude-lesson-drafter.js';
import { ClaudeSendBackDrafter } from './infrastructure/claude/claude-send-back-drafter.js';
import type { ServerConfig } from './infrastructure/config.js';
import { GitMainCheckout } from './infrastructure/git-main-checkout.js';

/** Lesson drafts take one haiku turn, for at most 2 minutes. */
const DRAFT = { model: 'haiku', timeoutMs: 120_000 };
/** Send-back drafts read a whole failed session, so they take one sonnet turn, for at most 3 minutes. */
const SEND_BACK = { model: 'sonnet', timeoutMs: 3 * 60_000 };
/** Failure analyses read main with sonnet, for at most 40 turns and 15 minutes. */
const ANALYSIS = { model: 'sonnet', maxTurns: 40, timeoutMs: 15 * 60_000 };

/**
 * The short sessions the server runs outside the slots, for BoardModule: the lesson drafter, and prevention cards
 * (the checkout of main and the read-only session that analyse a failed task, both in `<dataDir>/analysis`, and the
 * service that turns the analysis into Backlog cards), and the send-back comments written when a task fails.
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
    {
      provide: SendBackDrafter,
      useFactory: (c: ServerConfig) =>
        new ClaudeSendBackDrafter({ claudeBin: c.claudeBin, dataDir: c.dataDir, ...SEND_BACK }),
      inject: [config],
    },
    AnalysisSession,
    FailureEvidence,
    Prevention,
    SendBackDrafting,
  ];
}
