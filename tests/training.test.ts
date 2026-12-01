import { describe, it, expect } from 'vitest';
import { proposePlan, evaluatePlan, levelVariables, pickDrill, BUILTIN_DRILLS, nextPrecisionGoal } from '../src/lib/intelligence/training';
import type { TestSession, SeriesResult, TrainingPlan, Drill } from '../src/types';

const settings = {
  matchGameThresholds: { u10_u12: 7, terza: 7, seconda: 8, prima: 9 },
  promotionTargets: { u10_u12: 7.5, terza: 8, seconda: 8, prima: 8.5 },
};
const bh = (scores: number[], errs?: SeriesResult['errors']): SeriesResult[] =>
  scores.map((score, seriesIndex) => ({ testType: 'backhand', seriesIndex, score, direction: 'bh_cross', ...(errs && score < 10 ? { errors: errs } : {}) }));
const S = (id: string, date: string, scores: number[], extra: Partial<TestSession> = {}): TestSession => ({
  id, playerId: 'p', playerName: 'Alessandro Scialla', date, category: 'seconda', coach: '', completed: true,
  createdAt: `${date}T10:00:00Z`, series: bh(scores), moduleOptions: { backhand: 'cross' }, ...extra,
});
const S30 = [4, 6, 8, 3, 2, 2, 10, 7, 10, 10, 10, 5, 3, 7, 4, 7, 10, 9, 6, 4];

describe('first proposal', () => {
  const s = S('t30', '2026-11-30', S30);
  const plan = proposePlan({ session: s, module: 'backhand', sessions: [s], plans: [], drills: [], settings, now: '2026-11-30T12:00:00Z' })!;
  it('irregular test → stabilise first, continuity drill', () => {
    expect(plan.level).toBe(1);
    expect(plan.drillId).toBe('b_continuita');
    expect(plan.variables).toMatchObject({ feedPace: 'lento', movement: 'fermo', pressure: 'nessuna', minPerSeries: 5, recoverySec: 45, series: 10 });
    expect(plan.goal).toMatchObject({ precision: 70, negativesMax: 6 });
    expect(plan.goal.stabilityMin).toBeUndefined();
    expect(plan.status).toBe('proposta');
    expect(plan.moduleLabel).toBe('Solo rovescio incrociato');
  });
  it('academy drills come before the built-in ones', () => {
    const mine: Drill = { ...BUILTIN_DRILLS[0], id: 'gt1', name: 'Metodo GT', builtin: false, module: 'backhand' };
    expect(pickDrill([mine, ...BUILTIN_DRILLS], 'backhand', 'continuita').id).toBe('gt1');
    expect(pickDrill([mine, ...BUILTIN_DRILLS], 'forehand', 'continuita').id).toBe('b_continuita');
  });
});

describe('progression from the outcome of the previous plan', () => {
  const s1 = S('t1', '2026-11-01', S30);
  const approved = (p: TrainingPlan): TrainingPlan => ({ ...p, status: 'approvata', decidedAt: '2026-11-01T12:00:00Z' });
  const p1 = approved(proposePlan({ session: s1, module: 'backhand', sessions: [s1], plans: [], drills: [], settings, now: '2026-11-01T11:00:00Z' })!);

  it('goal met → next step', () => {
    const good = S('t2', '2026-11-10', [8, 8, 7, 8, 9, 8, 7, 8, 8, 6, 8, 7, 8, 9, 8, 7, 8, 8, 7, 8]);
    const out = evaluatePlan(p1, [s1, good], settings)!;
    expect(out.session.id).toBe('t2');
    expect(out.met).toBe(true);
    const p2 = proposePlan({ session: good, module: 'backhand', sessions: [s1, good], plans: [p1], drills: [], settings })!;
    expect(p2.level).toBe(2);
    expect(p2.previousPlanId).toBe(p1.id);
    expect(p2.reason).toContain('raggiunto');
  });
  it('goal missed → same step; much worse → step down (never below 1)', () => {
    const same = S('t3', '2026-11-10', [6, 7, 5, 6, 7, 6, 7, 5, 6, 7, 6, 7, 6, 5, 7, 6, 7, 6, 7, 6]);
    expect(evaluatePlan(p1, [s1, same], settings)!.met).toBe(false);
    expect(proposePlan({ session: same, module: 'backhand', sessions: [s1, same], plans: [p1], drills: [], settings })!.level).toBe(1);
    const p3 = { ...p1, level: 3 as const };
    const bad = S('t4', '2026-11-10', Array(20).fill(2));
    expect(evaluatePlan(p3, [s1, bad], settings)!.worse).toBe(true);
    expect(proposePlan({ session: bad, module: 'backhand', sessions: [s1, bad], plans: [p3], drills: [], settings })!.level).toBe(2);
  });
  it('only comparable tests count, and only after approval', () => {
    const custom = S('c', '2026-11-10', Array(20).fill(9), { zones: { level: 'seconda', measures: { gsFromCenter: 1, gsFromService: 1, volley: 1, serve: 1, dropshot: 1 }, standard: false } });
    const before = S('b', '2026-11-01', Array(20).fill(9), { createdAt: '2026-11-01T11:30:00Z' });
    expect(evaluatePlan(p1, [s1, custom, before], settings)).toBeNull();
    expect(evaluatePlan({ ...p1, status: 'proposta' }, [s1], settings)).toBeNull();
  });
});

describe('variables by step', () => {
  const base = BUILTIN_DRILLS[0].variables;
  it('step 4 makes the target harder; tenuta keeps its volume', () => {
    expect(levelVariables(base, 4, 8, 'continuita', 'seconda')).toMatchObject({ target: 'superiore', feedPace: 'veloce', pressure: 'punteggio', minPerSeries: 7 });
    expect(levelVariables(base, 4, 9, 'continuita', 'prima').target).toBe('ridotto');
    const tenuta = BUILTIN_DRILLS.find(d => d.focus === 'tenuta')!.variables;
    expect(levelVariables(tenuta, 1, 8, 'tenuta', 'seconda')).toMatchObject({ series: 20, recoverySec: 20 });
  });
  it('error focus with its own goal', () => {
    const s = { ...S('e', '2026-11-30', [6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7]), series: bh([6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7, 6, 7], { rete: 2, lungo: 1 }) };
    const p = proposePlan({ session: s, module: 'backhand', sessions: [s], plans: [], drills: [], settings })!;
    expect(p.drillId).toBe('b_rete');
    expect(p.goal).toMatchObject({ errorType: 'rete', errorPerSeriesMax: 1 });
  });
  it('precision goal', () => {
    expect(nextPrecisionGoal(63.5, 80)).toBe(70);
    expect(nextPrecisionGoal(78, 80)).toBe(80);
    expect(nextPrecisionGoal(85, 80)).toBe(80);
  });
});
