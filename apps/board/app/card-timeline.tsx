import type { ReactElement } from 'react';
import type { TraceEntryView } from '@agent-board/events';
import { traceTime } from '../lib/trace';
import { nextLine, runStats, sendBackHeading, type CardTimeline, type Run, type SendBack } from '../lib/timeline';
import { AttachmentList } from './attachments';
import { TraceTable } from './trace-view';

const STATE_WORDS: Record<Run['state'], string> = { running: 'running', finished: 'handed on', failed: 'failed' };
const STATE_TONE: Record<Run['state'], string> = { running: 'info', finished: 'ok', failed: 'bad' };

interface Props {
  readonly cardId: string;
  readonly timeline: CardTimeline;
  readonly trace: readonly TraceEntryView[];
  readonly onOpenRun: (run: Run) => void;
}

/**
 * How the card got where it is, top to bottom: each run of a task, the send-backs between runs with their comment,
 * the card's own events as quiet lines, and who runs next. Every event stays folded underneath.
 */
export function CardTimelineView({ cardId, timeline, trace, onOpenRun }: Props): ReactElement {
  return (
    <>
      <ol className="timeline">
        {timeline.items.map((item, i) =>
          item.kind === 'run' ? (
            <RunItems key={item.run.key} cardId={cardId} run={item.run} onOpenRun={onOpenRun} />
          ) : (
            <li key={`${item.entry.at}-${String(i)}`} className="quiet">
              <time className="time" dateTime={item.entry.at}>
                {traceTime(item.entry)}
              </time>
              {item.entry.agent !== undefined && item.entry.agent !== '' && <b>{item.entry.agent} </b>}
              <span className="pre">{item.entry.text}</span>
            </li>
          ),
        )}
        {timeline.next.length > 0 && (
          <li className="quiet waiting">
            <span className="time">next</span>
            {nextLine(timeline.next)}
          </li>
        )}
      </ol>
      <details className="every">
        <summary>Every event ({trace.length})</summary>
        <TraceTable cardId={cardId} trace={trace} />
      </details>
    </>
  );
}

function RunItems({
  cardId,
  run,
  onOpenRun,
}: {
  cardId: string;
  run: Run;
  onOpenRun: (run: Run) => void;
}): ReactElement {
  return (
    <>
      {run.sentBack && <SendBackItem cardId={cardId} sendBack={run.sentBack} to={run.agent} />}
      <li className={`run ${run.state}`}>
        <div className="block">
          <div className="block-head">
            <b>
              {run.agent} · run {run.number}
            </b>
            <span className={`run-chip ${STATE_TONE[run.state]}`}>{STATE_WORDS[run.state]}</span>
            <span className="meta">
              {traceTime({ at: run.startedAt })}
              {run.endedAt === undefined ? '' : `–${traceTime({ at: run.endedAt })}`}
              {runStats(run) === '' ? '' : ` · ${runStats(run)}`}
            </span>
          </div>
          <p className="dim">{run.how}</p>
          {run.notes.map((note, i) => (
            <p key={`${note.at}-${String(i)}`} className="sub pre">
              {note.text}
            </p>
          ))}
          {run.ending !== undefined && <p className="pre">{run.ending}</p>}
          <button
            type="button"
            className="linkish"
            onClick={() => {
              onOpenRun(run);
            }}
          >
            Open this run’s session →
          </button>
        </div>
      </li>
    </>
  );
}

function SendBackItem({ cardId, sendBack, to }: { cardId: string; sendBack: SendBack; to: string }): ReactElement {
  return (
    <li className="back">
      <div className="block">
        <div className="block-head">
          <b>{sendBackHeading(sendBack, to)}</b>
          <span className="meta">{traceTime(sendBack)}</span>
        </div>
        <p className="pre">{sendBack.comment}</p>
        <AttachmentList cardId={cardId} attachments={sendBack.attachments} />
      </div>
    </li>
  );
}
