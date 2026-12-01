import { describe, it, expect } from 'vitest';
import {
  cleanErrors, mergeSeries, addError, removeError, unassigned, moduleErrors, dominantError,
  missedUnits, recordedMinutes, conditionsText, conditionDifferences, MODULE_ERRORS,
} from '../src/lib/intelligence/errors';
import type { SeriesResult } from '../src/types';

const s = (score: number, errors?: SeriesResult['errors'], i = 0, testType: SeriesResult['testType'] = 'backhand'): SeriesResult =>
  ({ testType, seriesIndex: i, score, ...(errors ? { errors } : {}) });

describe('entering errors', () => {
  it('never more than the missed balls, only valid types', () => {
    expect(cleanErrors('backhand', 7, { rete: 2, lungo: 5 })).toEqual({ rete: 2, lungo: 1 });
    expect(cleanErrors('backhand', 10, { rete: 1 })).toBeUndefined();
    expect(cleanErrors('backhand', 8, { striscia: 2 } as never)).toBeUndefined();
    expect(cleanErrors('serve', 8, { striscia: 2 })).toEqual({ striscia: 2 });
  });
  it('attacco e volée counts missed pairs', () => {
    expect(missedUnits({ testType: 'approach', score: 6 })).toBe(2);
    expect(cleanErrors('approach', 6, { attacco: 1, volee: 3 })).toEqual({ attacco: 1, volee: 1 });
  });
  it('add / remove with the counter of balls still to assign', () => {
    let x = s(8);
    x = addError(x, 'rete'); x = addError(x, 'rete'); x = addError(x, 'lungo');
    expect(x.errors).toEqual({ rete: 2 });
    expect(unassigned(x)).toBe(0);
    x = removeError(x, 'rete'); x = removeError(x, 'rete');
    expect(x.errors).toBeUndefined();
    expect(unassigned(x)).toBe(2);
  });
  it('changing the score keeps errors (trimmed) and the first time', () => {
    const first = mergeSeries(undefined, s(6), '2026-12-01T10:00:00Z');
    expect(first.at).toBe('2026-12-01T10:00:00Z');
    const withErr = mergeSeries(first, { ...first, errors: { rete: 3, largo: 1 } }, 'later');
    expect(withErr).toMatchObject({ errors: { rete: 3, largo: 1 }, at: '2026-12-01T10:00:00Z' });
    const rescored = mergeSeries(withErr, s(8), 'later'); // new score from ScoreInput, no errors field
    expect(rescored.errors).toEqual({ rete: 2 });
    expect(rescored.at).toBe('2026-12-01T10:00:00Z');
    expect('errors' in mergeSeries(rescored, s(10), 'later')).toBe(false);
  });
});

describe('module summary', () => {
  const series = [
    s(7, { rete: 3 }, 0), s(6, { rete: 2, lungo: 2 }, 1), s(8, undefined, 2),
    s(5, { rete: 3, corta: 1 }, 3), s(9, { largo: 1 }, 4), s(4, { rete: 4, lungo: 2 }, 5),
  ];
  const e = moduleErrors({ series }, 'backhand')!;
  it('counts, coverage and shares', () => {
    expect(e.missed).toBe(21);
    expect(e.assigned).toBe(18);
    expect(e.coverage).toBeCloseTo(85.7, 1);
    expect(e.seriesWithErrors).toBe(5);
    expect(e.byType[0]).toMatchObject({ type: 'rete', count: 12 });
    expect(e.byType[0].share).toBeCloseTo(66.7, 1);
    expect(e.halves?.first[0].type).toBe('rete');
  });
  it('dominant error only with enough data', () => {
    expect(dominantError(e)?.type).toBe('rete');
    expect(dominantError(moduleErrors({ series: [s(5, { rete: 3 })] }, 'backhand'))).toBeNull(); // only 3 assigned
    expect(dominantError(moduleErrors({ series: [s(0, { rete: 5 }), s(0, { lungo: 1 }, 1)] }, 'backhand'))).toBeNull(); // coverage 30%
    expect(moduleErrors({ series: [s(5)] }, 'backhand')).toBeNull();
  });
  it('every module has buttons', () => {
    expect(Object.values(MODULE_ERRORS).every(l => l.length >= 2)).toBe(true);
  });
});

describe('times and conditions', () => {
  it('recorded minutes', () => {
    expect(recordedMinutes([{ ...s(5), at: '2026-12-01T10:00:00Z' }, { ...s(5), at: '2026-12-01T10:24:00Z' }, s(5)]))
      .toEqual({ minutes: 24, withTime: 2 });
    expect(recordedMinutes([s(5)])).toBeNull();
  });
  it('conditions text and differences', () => {
    expect(conditionsText({ surface: 'terra', wind: 'forte' })).toBe('superficie terra, vento forte');
    expect(conditionsText({})).toBeNull();
    expect(conditionDifferences({ wind: 'forte', surface: 'terra' }, { wind: 'assente' })).toEqual(['vento forte invece di assente']);
  });
});
