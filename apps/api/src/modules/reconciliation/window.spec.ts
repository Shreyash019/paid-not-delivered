import { nextWindowStart } from './window.js';

const now = new Date('2026-01-10T12:00:00Z');
const at = (text: string) => new Date(text);

describe('nextWindowStart', () => {
  it('looks back 7 days the first time', () => {
    expect(nextWindowStart(now, null, null, 300)).toEqual(
      at('2026-01-03T12:00:00Z'),
    );
  });

  it('overlaps the last completed run by the waiting period and 10 minutes', () => {
    const last = at('2026-01-10T11:55:00Z');
    expect(nextWindowStart(now, last, last, 300)).toEqual(
      at('2026-01-10T11:40:00Z'),
    );
  });

  it('covers the time of failed runs', () => {
    const last = at('2026-01-10T06:00:00Z');
    expect(nextWindowStart(now, last, last, 0)).toEqual(
      at('2026-01-10T05:50:00Z'),
    );
  });

  it('looks back 7 days again once a day', () => {
    const last = at('2026-01-10T11:55:00Z');
    const wide = at('2026-01-09T11:00:00Z');
    expect(nextWindowStart(now, last, wide, 300)).toEqual(
      at('2026-01-03T12:00:00Z'),
    );
  });

  it('never skips time after a very long outage', () => {
    const last = at('2025-12-01T00:00:00Z');
    expect(nextWindowStart(now, last, last, 0)).toEqual(
      at('2025-11-30T23:50:00Z'),
    );
  });
});
