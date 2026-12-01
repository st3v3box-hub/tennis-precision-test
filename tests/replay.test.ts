import { describe, it, expect } from 'vitest';
import { moduleReplay, seriesShots, targetOf, inside, SW, HALF, landing, rng } from '../src/lib/intelligence/replay';
import { PROTOCOL_ZONES } from '../src/lib/zones';
import type { SeriesResult, TestSession, ErrorType } from '../src/types';

const s = (score: number, extra: Partial<SeriesResult> = {}): SeriesResult => ({ testType: 'backhand', seriesIndex: 0, score, direction: 'bh_cross', ...extra });
const m = PROTOCOL_ZONES.seconda;

describe('targets', () => {
  it('backhand cross → right corner, forehand cross → left corner, behind service line + 2 m', () => {
    const bh = targetOf(s(5), m, 'seconda');
    expect(bh).toMatchObject({ x1: SW, d1: HALF });
    expect(bh.d0).toBeCloseTo(8.4, 5);
    expect(bh.x0).toBeCloseTo(SW - (4.115 - 1.5), 5);
    expect(targetOf(s(5, { testType: 'forehand', direction: 'fh_cross' }), m, 'seconda').x0).toBe(0);
  });
  it('serve strips: T next to the centre line in the deuce box, mirrored from the left', () => {
    const t = targetOf(s(5, { testType: 'serve', direction: undefined, targetStrip: 'T', side: 'right' }), m, 'seconda');
    expect(t.x1).toBeCloseTo(4.115, 5);
    expect(t.x1 - t.x0).toBeCloseTo(1.2, 5);
    const w = targetOf(s(5, { testType: 'serve', direction: undefined, targetStrip: 'wide', side: 'left' }), m, 'seconda');
    expect(w.x1).toBeCloseTo(SW, 5);
    expect(w.d1).toBeCloseTo(6.4, 5);
  });
});

describe('shots', () => {
  it('as many in-target balls as the score; split errors kept; the rest "ignoto"', () => {
    const shots = seriesShots(s(6, { errors: { rete: 2, lungo: 1 } }), targetOf(s(6), m, 'seconda'), 'x');
    expect(shots).toHaveLength(10);
    const count = (k: string) => shots.filter(x => x.kind === k).length;
    expect([count('in'), count('rete'), count('lungo'), count('ignoto')]).toEqual([6, 2, 1, 1]);
  });
  it('in-target balls land inside, misses outside, in their region', () => {
    const t = targetOf(s(5), m, 'seconda');
    for (let i = 0; i < 200; i++) {
      const r = rng(`k${i}`);
      expect(inside(landing('in', t, s(5), r), t)).toBe(true);
      for (const k of ['rete', 'lungo', 'largo', 'corta', 'direzione', 'ignoto'] as const) {
        const p = landing(k as ErrorType | 'ignoto', t, s(5), r);
        expect(inside(p, t)).toBe(false);
        if (k === 'rete') expect(p.d).toBeLessThan(0);
        if (k === 'lungo') expect(p.d).toBeGreaterThan(HALF);
        if (k === 'largo') expect(p.x > SW || p.x < 0).toBe(true);
        if (k === 'corta') expect(p.d).toBeLessThan(t.d0);
      }
    }
  });
  it('same test, same replay', () => {
    const t = targetOf(s(5), m, 'seconda');
    expect(seriesShots(s(5), t, 'a')).toEqual(seriesShots(s(5), t, 'a'));
    expect(seriesShots(s(5), t, 'a')).not.toEqual(seriesShots(s(5), t, 'b'));
  });
});

describe('module', () => {
  const session: Pick<TestSession, 'id' | 'series' | 'zones' | 'category'> = {
    id: 't', category: 'seconda', zones: undefined,
    series: [s(7, { seriesIndex: 1 }), s(4, { seriesIndex: 0, errors: { rete: 6 } })],
  };
  it('series in order, errors flagged, indicative zones when missing', () => {
    const r = moduleReplay(session, 'backhand', x => `Serie ${x.seriesIndex + 1}`)!;
    expect(r.series.map(x => x.seriesIndex)).toEqual([0, 1]);
    expect(r.series.map(x => x.errorsMeasured)).toEqual([true, false]);
    expect(r.indicativeZones).toBe(true);
    expect(moduleReplay({ ...session, series: [] }, 'backhand', () => '')).toBeNull();
    expect(moduleReplay({ ...session, series: [{ testType: 'approach', seriesIndex: 0, score: 6 }] }, 'approach', () => '')).toBeNull();
  });
});
