import type { ReactElement } from 'react';
import type { SessionLineView } from '@agent-board/events';
import { describeLine } from '../lib/card-detail';

/** One line of a session: a short label and the text, red for errors and grey for background lines. */
export function SessionLine({ line }: { line: SessionLineView }): ReactElement {
  const { label, tone } = describeLine(line);
  return (
    <li className={`line ${tone}`}>
      <span className="label">{label}</span>
      <span className="text">{line.text}</span>
    </li>
  );
}
