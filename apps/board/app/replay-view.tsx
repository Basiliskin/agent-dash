'use client';

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { SessionLineView } from '@agent-board/events';
import { duration } from '../lib/fleet';
import { SPEEDS, advance, replayTimeline, shownCount } from '../lib/replay';
import { SessionLine } from './session-line';

const TICK_MS = 100;

interface Playback {
  position: number;
  end: number;
  playing: boolean;
  speed: number;
  seek: (ms: number) => void;
  toggle: () => void;
  setSpeed: (speed: number) => void;
}

/** A clock over one session's lines: plays at `speed`, stops at the end, and starts over when played again. */
function usePlayback(lines: readonly SessionLineView[]): Playback & { shown: number } {
  const timeline = useMemo(() => replayTimeline(lines), [lines]);
  const end = timeline.at(-1) ?? 0;
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(SPEEDS[1]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setPosition((p) => advance(p, TICK_MS, speed, end));
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [playing, speed, end]);

  useEffect(() => {
    if (position >= end) setPlaying(false);
  }, [position, end]);

  const toggle = () => {
    if (!playing && position >= end) setPosition(0);
    setPlaying(!playing);
  };
  return { position, end, playing, speed, seek: setPosition, toggle, setSpeed, shown: shownCount(timeline, position) };
}

/** Plays a finished task's session back, line by line in its own rhythm. View only: nothing runs again. */
export function ReplayView({ lines }: { lines: readonly SessionLineView[] }): ReactElement {
  const playback = usePlayback(lines);
  return (
    <section className="replay">
      <div className="replay-controls">
        <Controls playback={playback} />
      </div>
      <ol className="session">
        {lines.slice(0, playback.shown).map((line) => (
          <SessionLine key={line.id} line={line} />
        ))}
      </ol>
    </section>
  );
}

function Controls({ playback }: { playback: Playback }): ReactElement {
  const { position, end, playing, speed, seek, toggle, setSpeed } = playback;
  return (
    <>
      <button type="button" onClick={toggle}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <select
        value={speed}
        onChange={(e) => {
          setSpeed(Number(e.target.value));
        }}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      <input
        type="range"
        min={0}
        max={end}
        value={position}
        onChange={(e) => {
          seek(Number(e.target.value));
        }}
      />
      <span className="hint">
        {duration(position)} / {duration(end)}
      </span>
    </>
  );
}
