import type { ReactElement } from 'react';
import type { CardDetailView, ProjectSettingsProposal, ProposalView, TraceEntryView } from '@agent-board/events';
import { goalAttachments } from '../lib/attachments';
import { cardTone, reviewLabel } from '../lib/board';
import { workPlace } from '../lib/card-detail';
import { cardVersion } from '../lib/card-files';
import { settingsLines } from '../lib/project-setup';
import { AttachmentList } from './attachments';
import { CheckpointDecision, TryOut } from './checkpoint-decision';
import { QuestionRound } from './question-round';
import { SuggestedReplies } from './suggested-replies';
import { PreventionSection } from './prevention-section';
import { TicketSection } from './ticket-section';
import { WorkFiles } from './work-files';
import { CardTimelineView } from './card-timeline';
import type { CardTimeline, Run } from '../lib/timeline';

/** The card as a whole: why it waits, any plan edits, its goal, where it works, and how it got here. */
export function CardOverview({
  card,
  trace,
  timeline,
  onOpenRun,
}: {
  card: CardDetailView;
  trace: readonly TraceEntryView[];
  timeline: CardTimeline;
  onOpenRun: (run: Run) => void;
}): ReactElement {
  return (
    <div className="overview">
      {card.review && (
        <p className={`card-why tone-${cardTone(card) ?? 'quiet'}`}>
          <strong>{reviewLabel(card.review)}</strong> {card.review.summary}
        </p>
      )}
      {card.proposal && <Proposal proposal={card.proposal} />}
      {card.review?.settings && <SettingsProposal settings={card.review.settings} />}
      <TicketSection card={card} />
      <SuggestedReplies card={card} />
      <CheckpointDecision card={card} />
      <TryOut card={card} />
      <QuestionRound card={card} />
      <h2>Goal</h2>
      <p className="pre">{card.goal}</p>
      <AttachmentList cardId={card.id} attachments={goalAttachments(card.attachments)} />
      <WorkPlace card={card} />
      {card.pullRequestUrl !== undefined && (
        <>
          <h2>Pull request</h2>
          <p>
            <a href={card.pullRequestUrl} target="_blank" rel="noreferrer">
              {card.pullRequestUrl}
            </a>
            {card.pullRequestMerged === true && <span className="dim"> · merged from the board</span>}
          </p>
        </>
      )}
      {card.work === 'general' && <WorkFiles id={card.id} version={cardVersion(card)} />}
      <PreventionSection card={card} />
      <h2>Timeline</h2>
      <CardTimelineView cardId={card.id} timeline={timeline} trace={trace} onOpenRun={onOpenRun} />
    </div>
  );
}

/** The plan edits a task proposed: approving applies them, sending back drops them. */
function Proposal({ proposal }: { proposal: ProposalView }): ReactElement {
  return (
    <section className="proposal">
      <h2>{proposal.agent} proposes changing the chain</h2>
      <ol>
        {proposal.edits.map((edit, i) => (
          <li key={i}>
            {edit.description}
            <span className="dim"> — {edit.reason}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The project settings a setup card's last task proposed: approving applies them, sending back drops them. */
function SettingsProposal({ settings }: { settings: ProjectSettingsProposal }): ReactElement {
  return (
    <section className="proposal">
      <h2>Approving sets the project’s settings</h2>
      <ul>
        {settingsLines(settings).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

/** Where the card works: its repo, or for general work its own folder, where input files can be dropped. */
function WorkPlace({ card }: { card: CardDetailView }): ReactElement | null {
  const place = workPlace(card);
  if (!place) return null;
  return (
    <>
      <h2>{place.label}</h2>
      <p>
        <code>{place.path}</code>
        {card.folder !== undefined && card.column === 'backlog' && ' (drop input files here before it runs)'}
      </p>
    </>
  );
}
