import { describe, it, expect } from 'vitest';
import { coachReport, precisionTarget, groupComparison } from '../src/lib/intelligence/coach';
import { moduleIndicators } from '../src/lib/intelligence/indicators';
import type { TestSession, SeriesResult } from '../src/types';

const settings = {
  matchGameThresholds: { u10_u12: 7, terza: 7, seconda: 8, prima: 9 },
  promotionTargets: { u10_u12: 7.5, terza: 8, seconda: 8, prima: 8.5 },
};
const bh = (scores: number[]): SeriesResult[] => scores.map((score, seriesIndex) => ({ testType: 'backhand', seriesIndex, score, direction: 'bh_cross' }));
const S = (id: string, date: string, scores: number[], playerId = 'scialla', extra: Partial<TestSession> = {}): TestSession => ({
  id, playerId, playerName: playerId, date, category: 'seconda', coach: '', completed: true,
  createdAt: `${date}T10:00:00Z`, series: bh(scores), moduleOptions: { backhand: 'cross' }, ...extra,
});
const S24 = [10, 10, 5, 7, 10, 10, 10, 2, 9, 10, 7, 6, 10, 10, 8, 10, 10];
const S27 = [8, 10, 7, 8, 3, 10, 9, 10, 3, 8, 6, 1, 10, 10, 6, 4, 8, 10, 9, 3];
const S30 = [4, 6, 8, 3, 2, 2, 10, 7, 10, 10, 10, 5, 3, 7, 4, 7, 10, 9, 6, 4];

describe('coach report, Scialla 30/11', () => {
  const all = [S('b24', '2026-11-24', S24), S('b27', '2026-11-27', S27), S('b30', '2026-11-30', S30)];
  const r = coachReport(all[2], all, settings);
  const m = r.modules[0];
  it('category target is the objective average × 10, not the % ideale', () => {
    expect(precisionTarget('seconda', settings)).toBe(80);
    expect(m.target).toBe(80);
  });
  it('strengths, issues and priority follow the rules', () => {
    expect(m.strengths.some(s => s.coach.includes('9 palle su 10'))).toBe(true);
    expect(m.issues.some(s => s.coach.startsWith('Gap di 31'))).toBe(true);
    expect(m.issues.some(s => s.coach.includes('Recupero basso'))).toBe(true);
    expect(m.priorities.map(p => p.id)).toEqual(['continuita', 'recupero']);
    expect(m.drills[0].goal).toContain('sotto 6');
    expect(m.goals[0]).toMatchObject({ label: 'Precisione', target: '70% o più' });
  });
  it('the drop from 27/11 is within the margin: no "scesa" claim', () => {
    expect(m.prev?.date).toBe('2026-11-27');
    expect(m.issues.some(s => s.coach.includes('scesa'))).toBe(false);
    expect(m.interpretations.some(t => t.includes('non è un cambiamento dimostrato'))).toBe(true);
    expect(m.interpretations.some(t => t.includes('non ancora dimostrabile'))).toBe(true);
  });
  it('group comparison needs 5 other players', () => {
    expect(m.group).toMatchObject({ players: 0, median: null });
    expect(m.interpretations.some(t => t.startsWith('Confronto con il gruppo non disponibile'))).toBe(true);
    const others = ['a', 'b', 'c', 'd', 'e'].map((p, i) => S(`o${p}`, '2026-11-20', Array(20).fill(5 + i), p));
    const g = groupComparison(moduleIndicators(all[2], 'backhand', settings)!, all[2], [...all, ...others], settings);
    expect(g.players).toBe(5);
    expect(g.median).toBe(70);
    expect(g.below).toBe(40); // better than 50% and 60%
  });
  it('hypotheses are questions to verify, never in the player summary', () => {
    expect(m.hypotheses.length).toBeGreaterThan(0);
    expect(r.playerSummary.join(' ')).not.toMatch(/stanchezza|tecnica|ipotesi/i);
    expect(r.summary[0]).toContain("sotto l'obiettivo di categoria (80%)");
  });
  it('an old report does not use later tests', () => {
    const early = coachReport(all[0], all, settings).modules[0];
    expect(early.prev).toBeNull();
    expect(early.progression?.points.length).toBe(1);
  });
  it('a stable test on target asks for more difficulty', () => {
    const top = S('t', '2026-11-01', Array(20).fill(9));
    const mm = coachReport(top, [top], settings).modules[0];
    expect(mm.priorities.map(p => p.id)).toEqual(['difficolta']);
    expect(mm.goals[0].target).toBe('mantenere 80% o più');
  });
});

describe('coach report with errors and conditions', () => {
  const withErr = (scores: number[], errs: Array<SeriesResult['errors']>): SeriesResult[] =>
    scores.map((score, seriesIndex) => ({ testType: 'backhand', seriesIndex, score, direction: 'bh_cross', ...(errs[seriesIndex] ? { errors: errs[seriesIndex] } : {}) }));
  const scores = [6, 7, 5, 8, 6, 7, 6, 8, 7, 6, 6, 7, 5, 8, 6, 7, 6, 8, 7, 6];
  const errs = scores.map(sc => ({ rete: Math.max(0, 10 - sc - 1), lungo: 1 }));
  const prev = S('p', '2026-11-20', scores, 'x', { conditions: { wind: 'assente' } });
  const cur: TestSession = { ...S('c', '2026-11-27', scores, 'x', { conditions: { wind: 'forte', surface: 'terra' } }), series: withErr(scores, errs) };
  const m = coachReport(cur, [prev, cur], settings).modules[0];
  it('dominant error becomes a focus with its drill and goal', () => {
    expect(m.errors?.assigned).toBe(68);
    expect(m.errorFocus?.error.type).toBe('rete');
    expect(m.errorFocus?.drill.name).toBe('Margine sopra la rete');
    expect(m.goals.some(g => g.label === 'Errori: rete')).toBe(true);
    expect(m.issues.some(i => i.coach.startsWith('Errore prevalente'))).toBe(true);
    expect(m.hypotheses.some(h => h.includes('in rete'))).toBe(true);
  });
  it('conditions are reported and differences flagged', () => {
    expect(m.measured.some(t => t === 'Condizioni: superficie terra, vento forte.')).toBe(true);
    expect(m.interpretations.some(t => t.includes('vento forte invece di assente'))).toBe(true);
  });
  it('without errors nothing changes', () => {
    const plain = coachReport(prev, [prev], settings).modules[0];
    expect(plain.errors).toBeNull();
    expect(plain.errorFocus).toBeNull();
  });
});
