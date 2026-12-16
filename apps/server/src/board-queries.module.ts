import type { Provider } from '@nestjs/common';
import {
  GetAgentsHandler,
  GetCapacityHandler,
  GetFleetHandler,
  GetTemplatesHandler,
} from './application/board-queries.js';
import { BoardReads } from './application/card-queries.js';
import { GetStatsHandler } from './application/stats-queries.js';

/**
 * What the board shows besides cards, for BoardModule: agents, templates, capacity, the Fleet and Stats pages, and
 * what the Board's and Archive's lists of cards read together.
 */
export function boardQueryProviders(): Provider[] {
  return [BoardReads, GetTemplatesHandler, GetAgentsHandler, GetCapacityHandler, GetFleetHandler, GetStatsHandler];
}
