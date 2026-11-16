import type { Provider } from '@nestjs/common';
import {
  ApproveCardHandler,
  AskAgentToFixHandler,
  RejectCardHandler,
  SendBackExtras,
  StopAtCheckpointHandler,
  WorkKeeping,
} from './application/review-card.js';

/**
 * Reviewing a card in Needs review, for BoardModule: approving, stopping at a checkpoint, sending back and asking an
 * agent to fix, with what they share.
 */
export function reviewProviders(): Provider[] {
  return [
    SendBackExtras,
    WorkKeeping,
    ApproveCardHandler,
    StopAtCheckpointHandler,
    RejectCardHandler,
    AskAgentToFixHandler,
  ];
}
