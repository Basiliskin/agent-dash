import type { ChainStep, RulesCheckLink, RulesCheckMerge, RulesCheckOutcome } from '@agent-board/events';
import { SERVER, createCard, type Card, type Change, type EventContext } from './card.js';
import type { Project } from './project.js';

/** The template rule check cards take. */
export const RULES_CHECK_TEMPLATE = 'build';

export const RULES_CHECK_TITLE = 'Rule check: do the merged cards need deterministic rules?';

/** A pull request that changed only Markdown files: there is no code for a rule to guard. An unknown list is not. */
export function isDocsOnly(files: readonly string[]): boolean {
  return files.length > 0 && files.every((file) => /\.md$/i.test(file));
}

/** The rule check card's goal: every merged card it collected, and what its builder owes for each. */
export function rulesCheckGoal(merged: readonly RulesCheckMerge[]): string {
  return [
    'These cards were merged from the Board. For each one, decide whether a deterministic rule should now enforce what it settled, so a later change cannot quietly undo it: a lint or import rule, a type, a test, or a check the project already runs.',
    '',
    'Merged cards:',
    ...merged.map((m) => `- "${m.title}" (card ${m.cardId}): ${m.pullRequestUrl}`),
    '',
    'For each merged card, either:',
    '- add the rule, with a test that fails on the old pattern, or',
    '- write one line in your handoff note saying why no rule is needed.',
    '',
    "Run the project's full checks and say in your handoff note whether they passed.",
  ].join('\n');
}

/**
 * What a merge from the Board starts from: the card being merged, the files its pull request changed (empty when not
 * known), its project when it has one, every card, and the build chain, or why it could not be read.
 */
export interface RulesCheckPlan {
  readonly merged: Card;
  readonly pullRequestUrl: string;
  readonly files: readonly string[];
  readonly project?: Pick<Project, 'name' | 'archived'>;
  readonly cards: readonly Card[];
  readonly chain: readonly ChainStep[] | { readonly problem: string };
}

/**
 * The rule check after a merge from the Board: the merged card is added to its project's rule check card still in
 * Backlog, or a new one is made there with the build chain; nothing starts without the user. A rule check card's own
 * merge never makes one (the loop guard), and neither does a prevention card's, a pull request that changed only
 * Markdown files, or a merge in an archived project. Save the changes with the merge, in one transaction.
 */
export function planRulesCheck(
  plan: RulesCheckPlan,
  ctx: EventContext,
): { outcome: RulesCheckOutcome; changes: Change[] } {
  const skipped = skipReason(plan);
  if (skipped !== undefined) return { outcome: { skipped }, changes: [] };
  const entry: RulesCheckMerge = {
    cardId: plan.merged.id,
    title: plan.merged.title,
    pullRequestUrl: plan.pullRequestUrl,
  };
  const open = openRulesCheck(plan.cards, plan.merged);
  if (open) return { outcome: { cardId: open.id }, changes: [extendRulesCheck(open, entry, ctx)] };
  if ('problem' in plan.chain) return { outcome: { skipped: plan.chain.problem }, changes: [] };
  const made = newRulesCheck(plan.merged, entry, plan.chain, ctx);
  return { outcome: { cardId: made.card.id }, changes: [made] };
}

function skipReason(plan: RulesCheckPlan): string | undefined {
  if (plan.merged.rulesCheck) return 'It is a rule check card';
  if (plan.merged.prevention) return 'It is a prevention card';
  if (plan.project?.archived) return `Project ${plan.project.name} is archived`;
  if (isDocsOnly(plan.files)) return 'It changed only Markdown files';
  return undefined;
}

type RulesCheckCard = Card & { readonly rulesCheck: RulesCheckLink };

/** The merged card's project's rule check card that has not left Backlog, if any. */
export function openRulesCheck(cards: readonly Card[], merged: Card): RulesCheckCard | undefined {
  return cards.find(
    (c): c is RulesCheckCard =>
      c.rulesCheck !== undefined &&
      c.column === 'backlog' &&
      c.away === undefined &&
      c.projectId === merged.projectId &&
      sameRepo(c, merged),
  );
}

function sameRepo(a: Card, b: Card): boolean {
  return a.work.kind === 'repo' && b.work.kind === 'repo' && a.work.repoPath === b.work.repoPath;
}

function extendRulesCheck(open: RulesCheckCard, entry: RulesCheckMerge, ctx: EventContext): Change {
  const merged = [...open.rulesCheck.merged, entry];
  const goal = rulesCheckGoal(merged);
  return {
    card: { ...open, goal, rulesCheck: { merged } },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.rules_check_extended',
        at: ctx.at,
        cardId: open.id,
        actor: SERVER,
        merged: entry,
        goal,
      },
    ],
  };
}

function newRulesCheck(merged: Card, entry: RulesCheckMerge, tasks: readonly ChainStep[], ctx: EventContext): Change {
  return createCard(
    {
      title: RULES_CHECK_TITLE,
      goal: rulesCheckGoal([entry]),
      work: merged.work,
      ...(merged.projectId === undefined ? {} : { projectId: merged.projectId }),
      tasks,
      template: RULES_CHECK_TEMPLATE,
      rulesCheck: { merged: [entry] },
    },
    ctx,
  );
}
