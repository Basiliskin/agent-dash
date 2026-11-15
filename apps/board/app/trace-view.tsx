import type { ReactElement } from 'react';
import type { TraceEntryView } from '@agent-board/events';
import { sessionStats, traceTime } from '../lib/trace';
import { AttachmentList } from './attachments';

/** How the chain got where it is: every event and session result, in order, with the files each message carried. */
export function TraceTable({ cardId, trace }: { cardId: string; trace: readonly TraceEntryView[] }): ReactElement {
  return (
    <table className="trace">
      <tbody>
        {trace.map((entry, i) => (
          <tr key={`${entry.at}-${String(i)}`} className={entry.type === 'session.result' ? 'quiet' : ''}>
            <td>
              <time dateTime={entry.at}>{traceTime(entry)}</time>
            </td>
            <td className="agent">{entry.agent ?? ''}</td>
            <td>
              {entry.text}
              <AttachmentList cardId={cardId} attachments={entry.attachments} />
            </td>
            <td className="stats">{sessionStats(entry)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
