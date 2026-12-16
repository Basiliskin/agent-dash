import type { Provider } from '@nestjs/common';
import {
  ApproveCardHandler,
  AskAgentToFixHandler,
  RejectCardHandler,
  SendBackExtras,
  StopAtCheckpointHandler,
  WorkKeeping,
} from './application/review-card.js';
import { DiscardCardHandler } from './application/discard-card.js';
import { ProjectSetup } from './application/project-setup.js';
import { TicketCards } from './application/ticket-cards.js';

/**
 * Reviewing a card in Needs review, for BoardModule: approving, stopping at a checkpoint, sending back, asking an
 * agent to fix and discarding, with what they share, and the ticket cards and project settings an approval makes.
 */
export function reviewProviders(): Provider[] {
  return [
    SendBackExtras,
    WorkKeeping,
    TicketCards,
    ProjectSetup,
    ApproveCardHandler,
    StopAtCheckpointHandler,
    RejectCardHandler,
    AskAgentToFixHandler,
    DiscardCardHandler,
  ];
}
