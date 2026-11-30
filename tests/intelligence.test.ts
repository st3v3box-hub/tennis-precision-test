import { describe, it, expect } from 'vitest';
import {
  moduleIndicators, sessionIndicators, playerProgressions, previousComparable, slopeWithInterval,
  bestWindow, longestRun, movingAverage, recoveryOf, comparableKey,
} from '../src/lib/intelligence/indicators';
import type { TestSession, SeriesResult, TestType } from '../src/types';

const settings = { matchGameThresholds: { u10_u12: 7, terza: 7, seconda: 8, prima: 9 } };

const bh = (scores: number[], module: TestType = 'backhand', direction: SeriesResult['direction'] = 'bh_cross'): SeriesResult[] =>
  scores.map((score, seriesIndex) => ({ testType: module, seriesIndex, score, direction }));

const S = (id: string, date: string, series: SeriesResult[], extra: Partial<TestSession> = {}): TestSession => ({
  id, playerId: 'scialla', playerName: 'Alessandro Scialla', date, category: 'seconda', coach: '', completed: true,
  createdAt: `${date}T10:00:00Z`, series, moduleOptions: { backhand: 'cross' }, ...extra,
});

// Real data of Alessandro Scialla, backhand crosscourt (checked on the database)
const S30 = [4, 6, 8, 3, 2, 2, 10, 7, 10, 10, 10, 5, 3, 7, 4, 7, 10, 9, 6, 4];
const S27 = [8, 10, 7, 8, 3, 10, 9, 10, 3, 8, 6, 1, 10, 10, 6, 4, 8, 10, 9, 3];
const S24 = [10, 10, 5, 7, 10, 10, 10, 2, 9, 10, 7, 6, 10, 10, 8, 10, 10]; // 17 series, passed

describe('primitives', () => {
  it('windows, runs, moving average', () => {
    expect(bestWindow([1, 2, 10, 10, 10, 10, 10, 0])).toEqual({ start: 2, value: 100 });
    expect(bestWindow([1, 2, 3])).toBeNull();
    expect(bestWindow([5, 5, 5, 5, 5, 0], 5, true)).toEqual({ start: 1, value: 40 });
    expect(longestRun([10, 10, 3, 10, 10, 10], s => s === 10)).toEqual({ start: 3, length: 3 });
    expect(longestRun([1, 2], s => s === 10)).toBeNull();
    const ma = movingAverage([10, 10, 10, 10, 10, 0]);
    expect(ma.slice(0, 4)).toEqual([null, null, null, null]);
    expect(ma[4]).toBe(100);
    expect(ma[5]).toBe(80);
  });
  it('recovery ignores a negative last series (no next one)', () => {
    expect(recoveryOf([8, 9, 4])).toEqual({ events: 0, recovered: 0, recovery: null, avgRebound: null });
    expect(recoveryOf([5, 7, 2, 3, 9])).toMatchObject({ events: 3, recovered: 2 });
  });
});

describe('Scialla, backhand crosscourt 30/11', () => {
  const ind = moduleIndicators(S('b30', '2026-11-30', bh(S30)), 'backhand', settings)!;
  it('matches the figures of the case study', () => {
    expect(ind.inTarget).toBe(127);
    expect(ind.balls).toBe(200);
    expect(ind.precision).toBeCloseTo(63.5, 5);
    expect(ind.perfect).toBe(5);
    expect(ind.sd).toBeCloseTo(2.80, 2);
    expect(ind.consistency).toBeCloseTo(44, 0);
    expect(ind.peak).toEqual({ start: 6, value: 94 }); // series 7–11
    expect(ind.gap).toBeCloseTo(30.5, 5);
    expect(ind.recoveryEvents).toBe(7);
    expect(ind.recovered).toBe(3);
    expect(ind.avgRebound).toBeCloseTo(2.0, 1);
    expect(ind.threshold).toBe(8);
    expect(ind.stability).toBeCloseTo(35, 5);
    expect(ind.longestAbove?.length).toBe(3);
    expect(ind.perfectRun?.length).toBe(3);
    expect(ind.negativeRun?.length).toBe(3);
    expect(ind.firstHalf).toBeCloseTo(62, 5);
    expect(ind.secondHalf).toBeCloseTo(65, 5);
    expect(ind.lowData).toBe(false);
    expect(ind.interrupted).toBe(false);
    expect(ind.label).toBe('Solo rovescio incrociato');
    expect(ind.precisionMargin).toBeGreaterThan(6.5);
    expect(ind.precisionMargin).toBeLessThan(6.8);
  });
});

describe('comparability and progression', () => {
  const s24 = S('b24', '2026-11-24', bh(S24));
  const s27 = S('b27', '2026-11-27', bh(S27));
  const s30 = S('b30', '2026-11-30', bh(S30));
  const io = S('io27', '2026-11-27', bh(Array(20).fill(7), 'insideout', 'io_cross'), { moduleOptions: { insideout: 'cross' } });
  const custom = S('c', '2026-11-28', bh(S30), { zones: { level: 'seconda', measures: { gsFromCenter: 1, gsFromService: 1, volley: 1, serve: 1, dropshot: 1 }, standard: false } });

  it('an early-stopped module (passed) is complete; an interrupted one is not', () => {
    expect(moduleIndicators(s24, 'backhand', settings)!.interrupted).toBe(false); // 10 perfect in 17
    const cut = S('x', '2026-11-29', bh([5, 6, 7]));
    expect(moduleIndicators(cut, 'backhand', settings)!.interrupted).toBe(true);
    expect(moduleIndicators(cut, 'backhand', settings)!.lowData).toBe(true);
  });
  it('custom zones and other strokes are never mixed with the backhand line', () => {
    expect(comparableKey(custom, 'backhand')).not.toBe(comparableKey(s30, 'backhand'));
    const prog = playerProgressions([s30, io, custom, s24, s27], settings);
    const line = prog.find(p => p.key === comparableKey(s30, 'backhand'))!;
    expect(line.points.map(p => p.sessionId)).toEqual(['b24', 'b27', 'b30']);
    expect(line.points.map(p => Math.round(p.precision * 10) / 10)).toEqual([84.7, 71.5, 63.5]);
    expect(line.slope).toBeCloseTo(-10.6, 1);
    expect(line.customZones).toBe(false);
    expect(prog.find(p => p.key.startsWith('insideout'))!.trend).toBe('pochi_test');
    expect(prog.find(p => p.customZones)).toBeTruthy();
  });
  it('previous comparable test skips other zones and later tests', () => {
    const prev = previousComparable(s30, 'backhand', [s24, s27, custom, s30], settings);
    expect(prev?.session.id).toBe('b27');
    expect(previousComparable(s24, 'backhand', [s24, s27, s30], settings)).toBeNull();
  });
  it('drafts are not used', () => {
    const draft = { ...s30, id: 'd', completed: false };
    expect(playerProgressions([draft], settings)).toEqual([]);
  });
});

describe('slope', () => {
  it('needs 3 tests and an interval excluding 0 to call a trend', () => {
    expect(slopeWithInterval([50, 60])).toBeNull();
    const up = slopeWithInterval([50, 55, 60, 65, 70])!;
    expect(up.slope).toBeCloseTo(5, 6);
    expect(up.low).toBeCloseTo(5, 6); // perfect line: zero width
    const noisy = slopeWithInterval([84.7, 71.5, 63.5])!;
    expect(noisy.low).toBeLessThan(0);
    expect(noisy.high).toBeGreaterThan(-25);
  });
  it('every module of a groundstrokes test is analysed', () => {
    const gs: SeriesResult[] = Array.from({ length: 20 }, (_, i) => ({ testType: 'groundstrokes', seriesIndex: i, score: i % 2 ? 6 : 8, direction: i % 2 ? 'bh_cross' : 'fh_cross' }));
    const list = sessionIndicators(S('g', '2026-11-01', [...gs, ...bh([7, 7], 'volley', 'fh_volley')], { moduleOptions: {} }), settings);
    expect(list.map(i => i.module)).toEqual(['groundstrokes', 'volley']);
    expect(list[0].precision).toBe(70);
  });
});
