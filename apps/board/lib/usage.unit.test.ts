import { describe, expect, it } from 'vitest';
import type { CapacityView } from '@agent-board/events';
import { usageStrip } from './usage';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const base: CapacityView = { running: 1, limit: 3, usageHold: 0.8, heldForUsage: false };
const inMinutes = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();

describe('usageStrip', () => {
  it('shows nothing until a session has reported plan usage', () => {
    expect(usageStrip(base, NOW)).toBeUndefined();
  });

  it('shows the session and the week, each with its reset and pace, and the hold on the session only', () => {
    const strip = usageStrip(
      {
        ...base,
        fiveHourUtilization: 0,
        fiveHourResetsAt: inMinutes(296),
        sevenDayUtilization: 0.44,
        sevenDayResetsAt: inMinutes(87 * 60 + 16),
      },
      NOW,
    );
    expect(strip).toEqual({
      held: false,
      meters: [
        {
          label: 'Session',
          percent: 0,
          pacePercent: 1,
          holdPercent: 80,
          words: '0% · resets in 4h 56m · on pace',
          level: 'ok',
        },
        { label: 'Weekly', percent: 44, pacePercent: 48, words: '44% · resets in 87h 16m · on pace', level: 'ok' },
      ],
    });
  });

  it('warns when a window is fairly full or far ahead of an even pace, and says which way pace runs', () => {
    const full = usageStrip({ ...base, fiveHourUtilization: 0.72, fiveHourResetsAt: inMinutes(70) }, NOW);
    expect(full?.meters[0]).toMatchObject({ level: 'warn', words: '72% · resets in 1h 10m · on pace' });
    const ahead = usageStrip({ ...base, fiveHourUtilization: 0.4, fiveHourResetsAt: inMinutes(280) }, NOW);
    expect(ahead?.meters[0]).toMatchObject({ level: 'warn', words: '40% · resets in 4h 40m · ahead of pace' });
    const under = usageStrip({ ...base, sevenDayUtilization: 0.1, sevenDayResetsAt: inMinutes(24 * 60) }, NOW);
    expect(under?.meters).toEqual([
      expect.objectContaining({ label: 'Weekly', level: 'ok', words: '10% · resets in 24h 00m · under pace' }),
    ]);
  });

  it('marks the session bad at the hold, and the strip held while new starts wait', () => {
    const strip = usageStrip({ ...base, fiveHourUtilization: 0.93, heldForUsage: true }, NOW);
    expect(strip).toEqual({
      held: true,
      meters: [{ label: 'Session', percent: 93, holdPercent: 80, words: '93%', level: 'bad' }],
    });
    expect(usageStrip({ ...base, fiveHourUtilization: 0.85 }, NOW)?.meters[0]?.level).toBe('bad');
  });

  it('says a window has reset once its reset time has passed, without a pace, and marks a full week bad', () => {
    const strip = usageStrip({ ...base, sevenDayUtilization: 1.2, sevenDayResetsAt: inMinutes(-5) }, NOW);
    expect(strip?.meters[0]).toEqual({
      label: 'Weekly',
      percent: 100,
      pacePercent: 100,
      words: '100% · has reset',
      level: 'bad',
    });
  });
});
