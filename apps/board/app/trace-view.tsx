import type { ReactElement } from 'react';
import type { TraceEntryView } from '@agent-board/events';
import { sessionStats, traceTime } from '../lib/trace';

/** How the chain got where it is: every event and session result, in order. */
export function TraceTable({ trace }: { trace: readonly TraceEntryView[] }): ReactElement {
  return (
    <table className="trace">
      <tbody>
        {trace.map((entry, i) => (
          <tr key={`${entry.at}-${String(i)}`} className={entry.type === 'session.result' ? 'quiet' : ''}>
            <td>
              <time dateTime={entry.at}>{traceTime(entry)}</time>
            </td>
            <td className="agent">{entry.agent ?? ''}</td>
            <td>{entry.text}</td>
            <td className="stats">{sessionStats(entry)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
