import type { Provider } from '@nestjs/common';
import {
  GetAgentsHandler,
  GetCapacityHandler,
  GetFleetHandler,
  GetTemplatesHandler,
} from './application/board-queries.js';
import { GetStatsHandler } from './application/stats-queries.js';

/** What the board shows besides cards, for BoardModule: agents, templates, capacity, the Fleet and Stats pages. */
export function boardQueryProviders(): Provider[] {
  return [GetTemplatesHandler, GetAgentsHandler, GetCapacityHandler, GetFleetHandler, GetStatsHandler];
}
