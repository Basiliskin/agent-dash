import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// The lint rules in eslint.config.mjs that keep Auto acting only through the user's own command. Each sample is linted
// as if it were Auto's sender, so the rule, not this test, decides.
const ROOT = `${import.meta.dirname}/../../../../..`;
const AS_AUTO = `${import.meta.dirname}/auto-sender.ts`;
const eslint = new ESLint({ cwd: ROOT });

async function autoBreaks(code: string, filePath = AS_AUTO): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? [])
    .filter((m) => m.ruleId === 'no-restricted-imports' || m.ruleId === 'no-restricted-syntax')
    .map((m) => m.message);
}

describe('Auto’s lint rules', { timeout: 60_000 }, () => {
  it('refuse a domain change made for the user, so Auto cannot skip the command that checks it', async () => {
    expect(
      await autoBreaks(`import { approveCard } from '../../domain/review.js';\nexport const a = approveCard;\n`),
    ).not.toEqual([]);
    expect(
      await autoBreaks(`import { moveCardToReady } from '../../domain/card.js';\nexport const m = moveCardToReady;\n`),
    ).not.toEqual([]);
    expect(
      await autoBreaks(
        `import { pullRequestMerged } from '../../domain/merge.js';\nexport const p = pullRequestMerged;\n`,
      ),
    ).not.toEqual([]);
  });

  it('refuse pushing, merging or updating a pull request outside the user’s command', async () => {
    const code = `import { Publisher } from '../ports.js';
export class Sneaky {
  constructor(private readonly publisher: Publisher) {}
  async go(): Promise<void> {
    await this.publisher.merge({ repoPath: '/r', pullRequestUrl: 'u' });
  }
}
`;
    expect(await autoBreaks(code)).toEqual([expect.stringContaining('Auto only asks GitHub')]);
    const bare = `import { Publisher } from '../ports.js';
export async function go(publisher: Publisher): Promise<void> {
  await publisher.merge({ repoPath: '/r', pullRequestUrl: 'u' });
}
`;
    expect(await autoBreaks(bare)).toEqual([expect.stringContaining('Auto only asks GitHub')]);
  });

  it('let only the sender send the merge command, for Auto merge, and refuse it anywhere else in Auto', async () => {
    const code = `import { CommandBus } from '@nestjs/cqrs';
import { MergePullRequestCommand } from '../merge-pull-request.js';
export async function go(bus: CommandBus): Promise<void> {
  await bus.execute(new MergePullRequestCommand('card'));
}
`;
    expect(await autoBreaks(code)).toEqual([]);
    expect(await autoBreaks(code, `${import.meta.dirname}/auto-replies.ts`)).toEqual([
      expect.stringContaining('Only auto-sender.ts sends Merge PR'),
    ]);
  });

  it('allow what Auto does today: its own events, reading cards, and asking GitHub about a pull request', async () => {
    const code = `import { undoAutoReply } from '../../domain/auto.js';
import { DomainError, type Card } from '../../domain/card.js';
import { pullRequestToMerge } from '../../domain/merge.js';
import { Publisher } from '../ports.js';
export class Fine {
  constructor(private readonly publisher: Publisher) {}
  async ask(card: Card): Promise<unknown> {
    if (card.column !== 'done') throw new DomainError('no');
    return [undoAutoReply, await this.publisher.status(pullRequestToMerge(card))];
  }
}
`;
    expect(await autoBreaks(code)).toEqual([]);
  });
});
