/**
 * GT Performance Intelligence — indicators (phase 1).
 *
 * Everything here is computed on the fly from the series already saved: nothing is stored,
 * so a formula change applies to every test at once. FORMULA_VERSION is shown in the UI and PDFs.
 *
 * Unit of analysis = one module of one test (e.g. "Solo rovescio incrociato" of 30/11),
 * series in protocol order (seriesIndex). Scores are 0–10 balls in the target.
 */
import type { AppSettings, Category, SeriesResult, TestSession, TestType } from '../../types';
import {
  MODULE_SERIES, MODULE_PASS, detectedModules, detectedOption, isOptionModule, moduleDisplayName,
} from '../protocol';
import { gameThresholdFor } from '../match';

export const FORMULA_VERSION = 'GT-1.0';

/** A series is "negative" at this score or below */
export const NEGATIVE_MAX = 5;
/** A series after a negative one counts as recovered from this score up */
export const RECOVERY_MIN = 7;
/** Window (series) of the peak and of the moving average */
export const WINDOW = 5;
/** Below this many series the indicators are shown as "indicativi" */
export const MIN_SERIES_RELIABLE = 10;
/** Recovery needs at least this many negative series to be meaningful */
export const MIN_NEGATIVES_RELIABLE = 3;

export interface Run { start: number; length: number } // start = 0-based series position

export interface Window { start: number; value: number } // value in %

export interface ModuleIndicators {
  module: TestType;
  /** Module name with its option, e.g. "Solo rovescio incrociato" */
  label: string;
  /** Scores in play order */
  scores: number[];
  /** Series numbers as shown to the coach (seriesIndex + 1) */
  seriesNo: number[];
  /** Error split of each series, when the coach entered it */
  errors: SeriesResult['errors'][];
  n: number;
  balls: number;
  inTarget: number;
  /** GT Precision Index, % of balls in the target */
  precision: number;
  /** Approximate 95% margin of the precision (± points), binomial; a lower bound since balls in a series are correlated */
  precisionMargin: number;
  /** Population standard deviation of the series */
  sd: number;
  /** GT Consistency Index 0–100 = 100 (1 − σ/5) */
  consistency: number;
  /** GT Peak Performance: best 5-series window (null with fewer than 5 series) */
  peak: Window | null;
  /** Worst 5-series window, for the timeline */
  low: Window | null;
  /** GT Performance Gap = peak − precision, in points */
  gap: number | null;
  /** GT Recovery Index: % of negative series (with a next one) followed by ≥ 7; null = no negative series */
  recovery: number | null;
  recoveryEvents: number;
  recovered: number;
  /** Average change of score in the series after a negative one */
  avgRebound: number | null;
  /** Threshold of the player's category used by Stability */
  threshold: number;
  /** GT Stability Index: % of series ≥ threshold */
  stability: number;
  longestAbove: Run | null;
  perfectRun: Run | null;
  negativeRun: Run | null;
  negatives: number;
  perfect: number;
  /** First half vs second half, % */
  firstHalf: number | null;
  secondHalf: number | null;
  /** Trailing moving average (last 5 series), % — null for the first 4 series */
  movingAvg: (number | null)[];
  /** Fewer series than needed for a reliable reading */
  lowData: boolean;
  /** Module stopped before its end without being passed */
  interrupted: boolean;
  /** Key of the tests this module can be compared with (same player excluded) */
  comparableKey: string;
}

const pct = (balls: number, total: number) => (total > 0 ? (balls / total) * 100 : 0);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function popSd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = avg(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
}

/** Best (or worst) window of `size` consecutive series, as a % */
export function bestWindow(scores: number[], size = WINDOW, worst = false): Window | null {
  if (scores.length < size) return null;
  let best: Window | null = null;
  for (let j = 0; j + size <= scores.length; j++) {
    const v = pct(scores.slice(j, j + size).reduce((a, b) => a + b, 0), size * 10);
    // ties: keep the first one
    if (!best || (worst ? v < best.value : v > best.value)) best = { start: j, value: v };
  }
  return best;
}

/** Longest run of series matching `pred` (first one on ties); null when none */
export function longestRun(scores: number[], pred: (s: number) => boolean): Run | null {
  let best: Run | null = null;
  let start = -1;
  scores.forEach((s, i) => {
    if (pred(s)) {
      if (start < 0) start = i;
      const length = i - start + 1;
      if (!best || length > best.length) best = { start, length };
    } else start = -1;
  });
  return best;
}

export function movingAverage(scores: number[], size = WINDOW): (number | null)[] {
  return scores.map((_, i) => (i + 1 < size ? null : pct(scores.slice(i + 1 - size, i + 1).reduce((a, b) => a + b, 0), size * 10)));
}

export function recoveryOf(scores: number[]) {
  let events = 0, recovered = 0;
  const rebounds: number[] = [];
  for (let i = 0; i + 1 < scores.length; i++) {
    if (scores[i] <= NEGATIVE_MAX) {
      events++;
      if (scores[i + 1] >= RECOVERY_MIN) recovered++;
      rebounds.push(scores[i + 1] - scores[i]);
    }
  }
  return {
    events, recovered,
    recovery: events ? (recovered / events) * 100 : null,
    avgRebound: rebounds.length ? avg(rebounds) : null,
  };
}

/** Zones signature: tests are comparable only with the same target zones */
function zonesKey(session: Pick<TestSession, 'zones' | 'category'>): string {
  const z = session.zones;
  if (!z || (z.standard && z.level === session.category)) return 'std';
  return `custom:${z.level}:${z.measures ? JSON.stringify(z.measures) : 'none'}`;
}

/** Module option id (direction, side…) — 'base' for modules without options */
export function moduleOptionId(series: SeriesResult[], module: TestType, saved?: Partial<Record<string, string>>): string {
  return isOptionModule(module) ? detectedOption(series, module, saved?.[module]).id : 'base';
}

export function comparableKey(session: Pick<TestSession, 'series' | 'category' | 'zones' | 'moduleOptions'>, module: TestType): string {
  return [module, moduleOptionId(session.series, module, session.moduleOptions), session.category, zonesKey(session)].join('|');
}

/** Indicators of one module of a test */
export function moduleIndicators(
  session: TestSession,
  module: TestType,
  settings: Pick<AppSettings, 'matchGameThresholds'>,
): ModuleIndicators | null {
  const own = session.series.filter(s => s.testType === module).sort((a, b) => a.seriesIndex - b.seriesIndex);
  if (own.length === 0) return null;
  const scores = own.map(s => Math.max(0, Math.min(10, s.score)));
  const n = scores.length;
  const inTarget = scores.reduce((a, b) => a + b, 0);
  const balls = n * 10;
  const precision = pct(inTarget, balls);
  const p = precision / 100;
  const sd = popSd(scores);
  const peak = bestWindow(scores);
  const low = bestWindow(scores, WINDOW, true);
  const threshold = gameThresholdFor(session.category, settings.matchGameThresholds);
  const rec = recoveryOf(scores);
  const half = Math.floor(n / 2);
  const perfect = scores.filter(s => s === 10).length;
  const passed = perfect >= MODULE_PASS[module];

  return {
    module,
    label: moduleDisplayName(session.series, module, session.moduleOptions),
    scores,
    seriesNo: own.map(s => s.seriesIndex + 1),
    errors: own.map(s => s.errors),
    n, balls, inTarget, precision,
    precisionMargin: 196 * Math.sqrt((p * (1 - p)) / balls),
    sd,
    consistency: Math.max(0, Math.min(100, 100 * (1 - sd / 5))),
    peak, low,
    gap: peak ? peak.value - precision : null,
    recovery: rec.recovery,
    recoveryEvents: rec.events,
    recovered: rec.recovered,
    avgRebound: rec.avgRebound,
    threshold,
    stability: pct(scores.filter(s => s >= threshold).length, n) ,
    longestAbove: longestRun(scores, s => s >= threshold),
    perfectRun: longestRun(scores, s => s === 10),
    negativeRun: longestRun(scores, s => s <= NEGATIVE_MAX),
    negatives: scores.filter(s => s <= NEGATIVE_MAX).length,
    perfect,
    firstHalf: n >= 6 ? pct(scores.slice(0, half).reduce((a, b) => a + b, 0), half * 10) : null,
    secondHalf: n >= 6 ? pct(scores.slice(half).reduce((a, b) => a + b, 0), (n - half) * 10) : null,
    movingAvg: movingAverage(scores),
    lowData: n < MIN_SERIES_RELIABLE,
    interrupted: !passed && n < MODULE_SERIES[module],
    comparableKey: comparableKey(session, module),
  };
}

/** Indicators of every module of a test, in protocol order */
export function sessionIndicators(session: TestSession, settings: Pick<AppSettings, 'matchGameThresholds'>): ModuleIndicators[] {
  return detectedModules(session.series)
    .map(m => moduleIndicators(session, m, settings))
    .filter((x): x is ModuleIndicators => x !== null);
}

// ─── Progression ─────────────────────────────────────────────────────────────

export interface ProgressionPoint {
  sessionId: string;
  date: string;
  precision: number;
  margin: number;
  n: number;
}

export interface Progression {
  key: string;
  label: string;
  category: Category;
  customZones: boolean;
  points: ProgressionPoint[];
  /** GT Progression Index: slope in % points per test (null below 3 tests) */
  slope: number | null;
  /** 95% interval of the slope */
  slopeLow: number | null;
  slopeHigh: number | null;
  /** 'crescita' / 'calo' only when the interval excludes 0 */
  trend: 'crescita' | 'calo' | 'non_dimostrabile' | 'pochi_test';
}

/** Two-sided 95% Student t critical values, df 1…30 */
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
const t95 = (df: number) => (df <= 0 ? Infinity : df <= 30 ? T95[df - 1] : 1.96);

export const MIN_TESTS_PROGRESSION = 3;

/** Least-squares slope over test order (1, 2, 3…) with its 95% interval */
export function slopeWithInterval(ys: number[]): { slope: number; low: number; high: number } | null {
  const m = ys.length;
  if (m < MIN_TESTS_PROGRESSION) return null;
  const xs = ys.map((_, i) => i + 1);
  const mx = avg(xs), my = avg(ys);
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx;
  const resid = ys.reduce((a, y, i) => a + (y - (my + slope * (xs[i] - mx))) ** 2, 0);
  const se = Math.sqrt(resid / (m - 2) / sxx);
  const h = t95(m - 2) * se;
  return { slope, low: slope - h, high: slope + h };
}

const byTime = (a: TestSession, b: TestSession) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt);

/**
 * Progression of a player, one line per comparable group (module + option + category + zones).
 * Only tests saved as completed and modules not interrupted are used.
 */
export function playerProgressions(
  sessions: TestSession[],
  settings: Pick<AppSettings, 'matchGameThresholds'>,
): Progression[] {
  const groups = new Map<string, { label: string; category: Category; custom: boolean; points: ProgressionPoint[] }>();
  for (const s of [...sessions].filter(x => x.completed).sort(byTime)) {
    for (const ind of sessionIndicators(s, settings)) {
      if (ind.interrupted) continue;
      const g = groups.get(ind.comparableKey) ?? { label: ind.label, category: s.category, custom: !ind.comparableKey.endsWith('|std'), points: [] };
      g.points.push({ sessionId: s.id, date: s.date, precision: ind.precision, margin: ind.precisionMargin, n: ind.n });
      groups.set(ind.comparableKey, g);
    }
  }
  return [...groups.entries()].map(([key, g]) => {
    const fit = slopeWithInterval(g.points.map(p => p.precision));
    const trend: Progression['trend'] = !fit ? 'pochi_test'
      : fit.low > 0 ? 'crescita' : fit.high < 0 ? 'calo' : 'non_dimostrabile';
    return {
      key, label: g.label, category: g.category, customZones: g.custom, points: g.points,
      slope: fit?.slope ?? null, slopeLow: fit?.low ?? null, slopeHigh: fit?.high ?? null, trend,
    };
  }).sort((a, b) => b.points.length - a.points.length || a.label.localeCompare(b.label));
}

/** Same module, same conditions, in the player's previous completed test (for the "vs precedente" deltas) */
export function previousComparable(
  session: TestSession,
  module: TestType,
  playerSessions: TestSession[],
  settings: Pick<AppSettings, 'matchGameThresholds'>,
): { session: TestSession; ind: ModuleIndicators } | null {
  const key = comparableKey(session, module);
  const before = playerSessions
    .filter(s => s.id !== session.id && s.completed && byTime(s, session) < 0)
    .sort(byTime)
    .reverse();
  for (const s of before) {
    if (!s.series.some(x => x.testType === module) || comparableKey(s, module) !== key) continue;
    const ind = moduleIndicators(s, module, settings);
    if (ind && !ind.interrupted) return { session: s, ind };
  }
  return null;
}
