/**
 * Error types (phase 3): at the end of a series the coach may split the missed balls by
 * where they went. Optional: anything not split stays "non indicato" and the series is valid as before.
 */
import type { ErrorType, SeriesResult, TestConditions, TestSession, TestType } from '../../types';
import { isPairModule } from '../protocol';

export interface ErrorMeta {
  label: string;
  /** One line for the instructions */
  hint: string;
}

export const ERROR_META: Record<ErrorType, ErrorMeta> = {
  rete: { label: 'Rete', hint: 'la palla non passa la rete' },
  lungo: { label: 'Lungo', hint: 'fuori dalla linea di fondo (o del servizio)' },
  largo: { label: 'Largo', hint: 'fuori dalla linea laterale' },
  corta: { label: 'Corta', hint: 'dentro il campo ma prima del bersaglio: poca profondità' },
  direzione: { label: 'Direzione', hint: 'profondità giusta ma lato sbagliato, troppo verso il centro' },
  centrale: { label: 'Centrale', hint: 'dentro il campo ma fuori dalla zona o dalla striscia' },
  striscia: { label: 'Striscia sbagliata', hint: 'nel quadrato ma non nella striscia scelta' },
  troppo_lunga: { label: 'Troppo lunga', hint: 'dentro il campo ma oltre il quadrato' },
  fuori: { label: 'Fuori', hint: 'fuori dal campo' },
  attacco: { label: 'Attacco', hint: 'la coppia salta sull\'attacco' },
  volee: { label: 'Volée', hint: 'la coppia salta sulla volée' },
};

const GROUND: ErrorType[] = ['rete', 'lungo', 'largo', 'corta', 'direzione'];
const NET: ErrorType[] = ['rete', 'lungo', 'largo', 'centrale'];

/** Error buttons of each module, in display order */
export const MODULE_ERRORS: Record<TestType, ErrorType[]> = {
  groundstrokes: GROUND, forehand: GROUND, backhand: GROUND, insideout: GROUND, combined: GROUND,
  return: GROUND, slice: GROUND, putaway: GROUND,
  volley: NET, smash_volo: NET, smash_rimbalzo: NET,
  serve: ['rete', 'lungo', 'largo', 'striscia'],
  dropshot: ['rete', 'troppo_lunga', 'fuori'],
  approach: ['attacco', 'volee'],
};

/** Missed units of a series: balls, or pairs for attacco e volée */
export const missedUnits = (s: Pick<SeriesResult, 'testType' | 'score'>) =>
  isPairModule(s.testType) ? Math.max(0, Math.round((10 - s.score) / 2)) : Math.max(0, 10 - s.score);

const sumErrors = (e?: SeriesResult['errors']) => Object.values(e ?? {}).reduce<number>((a, b) => a + (b ?? 0), 0);

/**
 * Keep only valid types for the module, positive whole counts, and never more than the
 * missed units (extra removed from the last types first). Returns undefined when empty.
 */
export function cleanErrors(testType: TestType, score: number, errors?: SeriesResult['errors']): SeriesResult['errors'] {
  if (!errors) return undefined;
  let room = missedUnits({ testType, score });
  const out: Partial<Record<ErrorType, number>> = {};
  for (const t of MODULE_ERRORS[testType]) {
    const n = Math.min(room, Math.max(0, Math.floor(errors[t] ?? 0)));
    if (n > 0) { out[t] = n; room -= n; }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Wizard update of one series. A new score keeps the errors already split (trimmed to
 * the new number of missed balls) and the time it was first entered.
 */
export function mergeSeries(prev: SeriesResult | undefined, next: SeriesResult, now = new Date().toISOString()): SeriesResult {
  const errors = cleanErrors(next.testType, next.score, 'errors' in next ? next.errors : prev?.errors);
  const merged: SeriesResult = { ...next, at: prev?.at ?? next.at ?? now };
  if (errors) merged.errors = errors; else delete merged.errors;
  return merged;
}

/** Add one error of a type (no-op when all missed units are already assigned) */
export function addError(s: SeriesResult, t: ErrorType): SeriesResult {
  if (sumErrors(s.errors) >= missedUnits(s)) return s;
  return { ...s, errors: cleanErrors(s.testType, s.score, { ...s.errors, [t]: (s.errors?.[t] ?? 0) + 1 }) };
}

export function removeError(s: SeriesResult, t: ErrorType): SeriesResult {
  const n = (s.errors?.[t] ?? 0) - 1;
  const next = cleanErrors(s.testType, s.score, { ...s.errors, [t]: Math.max(0, n) });
  // errors key kept (possibly undefined) so mergeSeries knows the split was changed on purpose
  return { ...s, errors: next };
}

export const unassigned = (s: SeriesResult) => missedUnits(s) - sumErrors(s.errors);

// ─── Aggregation ─────────────────────────────────────────────────────────────

export interface ErrorShare { type: ErrorType; label: string; count: number; share: number }

export interface ModuleErrors {
  /** Missed balls (or pairs) of the whole module */
  missed: number;
  /** How many of them have a type */
  assigned: number;
  /** assigned / missed, % */
  coverage: number;
  /** Series with at least one error indicated */
  seriesWithErrors: number;
  /** Sorted by count, only types used; share = % of assigned errors */
  byType: ErrorShare[];
  /** Same split for the first and the second half of the series */
  halves: { first: ErrorShare[]; second: ErrorShare[] } | null;
  unit: 'palle' | 'coppie';
}

function shares(list: SeriesResult[]): { assigned: number; byType: ErrorShare[] } {
  const counts = new Map<ErrorType, number>();
  for (const s of list) for (const [t, n] of Object.entries(s.errors ?? {})) counts.set(t as ErrorType, (counts.get(t as ErrorType) ?? 0) + (n ?? 0));
  const assigned = [...counts.values()].reduce((a, b) => a + b, 0);
  const byType = [...counts.entries()]
    .filter(([, n]) => n > 0)
    .map(([type, count]) => ({ type, label: ERROR_META[type].label, count, share: assigned ? (count / assigned) * 100 : 0 }))
    .sort((a, b) => b.count - a.count);
  return { assigned, byType };
}

/** Null when no error was indicated in the module */
export function moduleErrors(session: Pick<TestSession, 'series'>, module: TestType): ModuleErrors | null {
  const own = session.series.filter(s => s.testType === module).sort((a, b) => a.seriesIndex - b.seriesIndex);
  const withErrors = own.filter(s => s.errors && Object.keys(s.errors).length > 0);
  if (withErrors.length === 0) return null;
  const missed = own.reduce((a, s) => a + missedUnits(s), 0);
  const { assigned, byType } = shares(own);
  const half = Math.floor(own.length / 2);
  return {
    missed, assigned, byType,
    coverage: missed ? (assigned / missed) * 100 : 0,
    seriesWithErrors: withErrors.length,
    halves: own.length >= 6 ? { first: shares(own.slice(0, half)).byType, second: shares(own.slice(half)).byType } : null,
    unit: isPairModule(module) ? 'coppie' : 'palle',
  };
}

/** Below these, the split is shown but no conclusion is drawn */
export const MIN_ASSIGNED_ERRORS = 5;
export const MIN_COVERAGE = 50;
export const DOMINANT_SHARE = 50;

/** The error type that makes up at least half of the indicated errors, when the data allow it */
export function dominantError(e: ModuleErrors | null): ErrorShare | null {
  if (!e || e.assigned < MIN_ASSIGNED_ERRORS || e.coverage < MIN_COVERAGE) return null;
  return e.byType[0] && e.byType[0].share >= DOMINANT_SHARE ? e.byType[0] : null;
}

/** Minutes between the first and the last series with a time, when at least 2 have one */
export function recordedMinutes(series: SeriesResult[]): { minutes: number; withTime: number } | null {
  const ts = series.map(s => (s.at ? Date.parse(s.at) : NaN)).filter(Number.isFinite).sort((a, b) => a - b);
  if (ts.length < 2) return null;
  return { minutes: (ts[ts.length - 1] - ts[0]) / 60000, withTime: ts.length };
}

// ─── Conditions ──────────────────────────────────────────────────────────────

export const CONDITION_OPTIONS = {
  surface: { label: 'Superficie', options: { terra: 'Terra', sintetico: 'Sintetico', cemento: 'Cemento', erba_sintetica: 'Erba sintetica' } },
  venue: { label: 'Campo', options: { scoperto: 'Scoperto', coperto: 'Coperto' } },
  wind: { label: 'Vento', options: { assente: 'Assente', leggero: 'Leggero', forte: 'Forte' } },
  balls: { label: 'Palle', options: { nuove: 'Nuove', usate: 'Usate' } },
} as const;

export type ConditionKey = keyof typeof CONDITION_OPTIONS;

export function conditionsText(c?: TestConditions): string | null {
  if (!c) return null;
  const parts = (Object.keys(CONDITION_OPTIONS) as ConditionKey[])
    .filter(k => c[k])
    .map(k => `${CONDITION_OPTIONS[k].label.toLowerCase()} ${(CONDITION_OPTIONS[k].options as Record<string, string>)[c[k] as string].toLowerCase()}`);
  return parts.length ? parts.join(', ') : null;
}

/** Conditions that differ between two tests (only those set on both) */
export function conditionDifferences(a?: TestConditions, b?: TestConditions): string[] {
  if (!a || !b) return [];
  return (Object.keys(CONDITION_OPTIONS) as ConditionKey[])
    .filter(k => a[k] && b[k] && a[k] !== b[k])
    .map(k => {
      const o = CONDITION_OPTIONS[k].options as Record<string, string>;
      return `${CONDITION_OPTIONS[k].label.toLowerCase()} ${o[a[k] as string].toLowerCase()} invece di ${o[b[k] as string].toLowerCase()}`;
    });
}
