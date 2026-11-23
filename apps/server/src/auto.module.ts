import type { Provider } from '@nestjs/common';
import type { DatabaseSync } from 'node:sqlite';
import {
  GetAutoHandler,
  SaveAutoSettingHandler,
  SendAutoReplyNowHandler,
  SetCardAutoHandler,
  SetCardAutoMergeHandler,
  UndoAutoReplyHandler,
} from './application/auto/auto-commands.js';
import { AutoReplies } from './application/auto/auto-replies.js';
import { AutoSender } from './application/auto/auto-sender.js';
import { AutoState, PullRequestStatuses } from './application/auto/auto-state.js';
import { AutoSettingStore, Timers } from './application/auto/ports.js';
import { SqliteAutoSettingStore } from './infrastructure/sqlite/sqlite-auto-setting-store.js';
import { NodeTimers } from './infrastructure/system.js';

/** Auto's wiring, for BoardModule: its switch in Settings, its timer, and its commands. `database` is BoardModule's token. */
export function autoProviders(database: symbol): Provider[] {
  return [
    { provide: AutoSettingStore, useFactory: (db: DatabaseSync) => new SqliteAutoSettingStore(db), inject: [database] },
    { provide: Timers, useClass: NodeTimers },
    PullRequestStatuses,
    AutoState,
    AutoSender,
    AutoReplies,
    GetAutoHandler,
    SaveAutoSettingHandler,
    SetCardAutoHandler,
    SetCardAutoMergeHandler,
    SetCardAutoMergeHandler,
    UndoAutoReplyHandler,
    SendAutoReplyNowHandler,
  ];
}
