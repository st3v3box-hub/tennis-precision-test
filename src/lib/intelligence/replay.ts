/**
 * GT Performance Replay (phase 5) — simulation of a test on a top-down court.
 *
 * MEASURED: how many balls of each series landed in the target and, when the coach
 * split them, where the missed ones went (rete, lungo, largo…).
 * SIMULATED: the exact landing point of each ball and the order inside a series.
 * Positions are drawn with a seeded generator, so a test always replays the same way.
 *
 * Coordinates (metres, as the hitter sees the court): X from the hitter's left singles
 * sideline (0 … 8.23, negative or above 8.23 = outside), D = distance beyond the net on
 * the target side (0 … 11.885; negative = on the hitter's side, beyond 11.885 = long).
 * The player is right-handed in the drawing (forehand on the right).
 */
import type { Category, Direction, ErrorType, SeriesResult, SessionZones, TestSession, TestType, ZoneMeasures } from '../../types';
import { COURT, DROPSHOT_FROM_NET, PROTOCOL_ZONES, serveStripsFor, withDropshot } from '../zones';
import { isPairModule } from '../protocol';

export const SW = COURT.halfWidth * 2;                    // singles width 8.23
export const HALF = COURT.serviceDepth + COURT.backDepth; // net → baseline 11.885
export const ALLEY = 1.37;

export interface Rect { x0: number; x1: number; d0: number; d1: number }

export type ShotKind = 'in' | ErrorType | 'ignoto';

export interface Shot {
  kind: ShotKind;
  /** Landing point */
  x: number;
  d: number;
}

export interface SeriesReplay {
  seriesIndex: number;
  score: number;
  label: string;
  target: Rect;
  /** Second rectangle when the target is split (not used for now, kept for both corners) */
  player: { x: number; d: number };
  shots: Shot[];
  /** Series where the missed balls were split by the coach */
  errorsMeasured: boolean;
}

export interface ModuleReplay {
  module: TestType;
  series: SeriesReplay[];
  /** Zones drawn from defaults (U10/U12 or zones missing) */
  indicativeZones: boolean;
}

// ─── Seeded random ───────────────────────────────────────────────────────────

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function rng(seed: string): () => number {
  let a = hash(seed) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (r: () => number, lo: number, hi: number) => (hi <= lo ? lo : lo + r() * (hi - lo));

// ─── Targets ─────────────────────────────────────────────────────────────────

/** Directions whose target is the hitter's right back corner (the others: left corner) */
const RIGHT_CORNER = new Set<Direction>(['fh_line', 'bh_cross', 'io_cross', 'sl_bh_cross', 'sl_fh_line', 'pa_line', 'sm_bh', 'lungolinea']);
const FOREHAND_SIDE = new Set<Direction>(['fh_cross', 'fh_line', 'sl_fh_cross', 'sl_fh_line', 'pa_cross', 'pa_line', 'sm_fh', 'sm_bh', 'ds_fh_cross', 'ds_fh_line']);

function measuresOf(zones: SessionZones | undefined, category: Category): { m: ZoneMeasures; level: Category; indicative: boolean } {
  if (zones?.measures) return { m: withDropshot(zones.measures, zones.level), level: zones.level, indicative: false };
  if (category === 'u10_u12' || zones?.level === 'u10_u12') return { m: PROTOCOL_ZONES.terza, level: 'terza', indicative: true };
  const level = zones?.level ?? category;
  return { m: PROTOCOL_ZONES[level as Exclude<Category, 'u10_u12'>] ?? PROTOCOL_ZONES.seconda, level, indicative: !zones };
}

/** Target rectangle of a series, in hitter coordinates */
export function targetOf(s: SeriesResult, m: ZoneMeasures, level: Category): Rect {
  const hw = COURT.halfWidth;
  const corner = (right: boolean): Rect => {
    const w = Math.max(0.3, hw - m.gsFromCenter);
    const d0 = COURT.serviceDepth + m.gsFromService;
    return right ? { x0: SW - w, x1: SW, d0, d1: HALF } : { x0: 0, x1: w, d0, d1: HALF };
  };
  switch (s.testType) {
    case 'volley':
      return { x0: SW - m.volley, x1: SW, d0: 0, d1: HALF };
    case 'serve': {
      const n = serveStripsFor(level);
      const idx = s.targetStrip === 'wide' ? n - 1 : s.targetStrip === 'body' && n === 3 ? 1 : 0;
      // Deuce box (server on the right) is the hitter's left box; T strip next to the centre line
      const fromCenter = idx === 0 ? 0 : idx === n - 1 ? hw - m.serve : (hw - m.serve) / 2;
      const left: Rect = { x0: hw - fromCenter - m.serve, x1: hw - fromCenter, d0: 0, d1: COURT.serviceDepth };
      return s.side === 'left' ? { x0: SW - left.x1, x1: SW - left.x0, d0: 0, d1: COURT.serviceDepth } : left;
    }
    case 'dropshot': {
      const ds = m.dropshot;
      const fh = s.direction === 'ds_fh_cross' || s.direction === 'ds_fh_line';
      const cross = s.direction === 'ds_fh_cross' || s.direction === 'ds_bh_cross';
      const right = fh ? !cross : cross;
      return right ? { x0: SW - ds, x1: SW, d0: DROPSHOT_FROM_NET, d1: DROPSHOT_FROM_NET + ds } : { x0: 0, x1: ds, d0: DROPSHOT_FROM_NET, d1: DROPSHOT_FROM_NET + ds };
    }
    case 'return':
      return { x0: 0, x1: SW, d0: COURT.serviceDepth, d1: HALF };
    default:
      return corner(s.direction ? RIGHT_CORNER.has(s.direction) : false);
  }
}

/** Indicative position of the player on the hitter's side (D negative = behind the net) */
export function playerOf(s: SeriesResult): { x: number; d: number } {
  const fhSide = s.direction ? FOREHAND_SIDE.has(s.direction) : false;
  switch (s.testType) {
    case 'volley': return { x: s.direction === 'bh_volley' ? SW / 2 - 0.8 : SW / 2 + 0.8, d: -3 };
    case 'serve': return { x: s.side === 'left' ? SW / 2 - 0.6 : SW / 2 + 0.6, d: -HALF - 0.3 };
    case 'return': return { x: s.direction === 'left' ? 0.4 : SW - 0.4, d: -HALF - 1 };
    case 'dropshot': return { x: fhSide ? SW * 0.65 : SW * 0.35, d: -HALF + 1.5 };
    case 'smash_volo': return { x: SW / 2, d: -4 };
    case 'smash_rimbalzo': return { x: SW / 2, d: -7 };
    case 'putaway': return { x: SW * 0.6, d: -5 };
    case 'insideout': return { x: SW * 0.3, d: -HALF - 0.6 };
    default: return { x: fhSide ? SW * 0.62 : SW * 0.38, d: -HALF - 0.6 };
  }
}

// ─── Landing points ──────────────────────────────────────────────────────────

const inset = (lo: number, hi: number, by: number) => (hi - lo > 2 * by ? [lo + by, hi - by] : [lo, hi]);

/** Landing point consistent with the kind of shot (always outside the target when missed) */
export function landing(kind: ShotKind, t: Rect, s: SeriesResult, r: () => number): { x: number; d: number } {
  const [ix0, ix1] = inset(t.x0, t.x1, 0.12);
  const [id0, id1] = inset(t.d0, t.d1, 0.12);
  const tx = () => between(r, Math.max(0.1, t.x0), Math.min(SW - 0.1, t.x1));
  const rightSide = (t.x0 + t.x1) / 2 >= SW / 2;
  const otherX = () => (rightSide ? between(r, 0.3, Math.max(0.35, t.x0 - 0.25)) : between(r, Math.min(SW - 0.35, t.x1 + 0.25), SW - 0.3));
  const depthIn = () => between(r, t.d0 + 0.1, Math.min(HALF - 0.1, t.d1 - 0.1));
  switch (kind) {
    case 'in': return { x: between(r, ix0, ix1), d: between(r, id0, id1) };
    case 'rete': return { x: tx(), d: -between(r, 0.15, 0.6) };
    case 'lungo': return s.testType === 'serve'
      ? { x: tx(), d: between(r, COURT.serviceDepth + 0.3, COURT.serviceDepth + 1.6) }
      : { x: tx(), d: between(r, HALF + 0.3, HALF + 1.8) };
    case 'largo': case 'fuori':
      return { x: rightSide ? between(r, SW + 0.25, SW + 1.3) : -between(r, 0.25, 1.3), d: between(r, Math.max(0.5, t.d0), Math.min(HALF - 0.3, Math.max(t.d0 + 0.6, t.d1))) };
    case 'corta': {
      const top = Math.max(0.6, t.d0 - 0.3);
      return { x: tx(), d: between(r, Math.max(0.3, top * 0.45), top) };
    }
    case 'direzione': case 'centrale': case 'striscia': {
      if (kind === 'striscia') {
        const boxLeft = t.x1 <= SW / 2 + 0.01;
        const [b0, b1] = boxLeft ? [0.1, COURT.halfWidth - 0.1] : [COURT.halfWidth + 0.1, SW - 0.1];
        const leftGap = t.x0 - b0, rightGap = b1 - t.x1;
        const x = leftGap >= rightGap ? between(r, b0, Math.max(b0 + 0.05, t.x0 - 0.1)) : between(r, Math.min(b1 - 0.05, t.x1 + 0.1), b1);
        return { x, d: between(r, 0.5, COURT.serviceDepth - 0.3) };
      }
      return { x: otherX(), d: depthIn() };
    }
    case 'troppo_lunga': return { x: tx(), d: between(r, t.d1 + 0.3, COURT.serviceDepth) };
    case 'attacco': case 'volee': return { x: tx(), d: -between(r, 0.15, 0.5) };
    case 'ignoto': default: {
      // Position not known: just outside the target, inside the court, drawn grey
      const below = t.d0 > 1.5;
      return below ? { x: tx(), d: between(r, Math.max(0.5, t.d0 - 1.5), t.d0 - 0.25) } : { x: otherX(), d: depthIn() };
    }
  }
}

function shuffle<T>(list: T[], r: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Shots of one series: as many "in" as the score, misses as split by the coach, the rest "ignoto" */
export function seriesShots(s: SeriesResult, target: Rect, seed: string): Shot[] {
  const r = rng(seed);
  const score = Math.max(0, Math.min(10, Math.round(s.score)));
  const kinds: ShotKind[] = Array(score).fill('in');
  let missing = 10 - score;
  for (const [k, n] of Object.entries(s.errors ?? {})) {
    const c = Math.min(missing, n ?? 0);
    for (let i = 0; i < c; i++) kinds.push(k as ErrorType);
    missing -= c;
  }
  for (let i = 0; i < missing; i++) kinds.push('ignoto');
  return shuffle(kinds, r).map(kind => ({ kind, ...landing(kind, target, s, r) }));
}

export const replayUnsupported = (module: TestType) => isPairModule(module);

export function moduleReplay(session: Pick<TestSession, 'id' | 'series' | 'zones' | 'category'>, module: TestType, labelOf: (s: SeriesResult) => string): ModuleReplay | null {
  if (replayUnsupported(module)) return null;
  const own = session.series.filter(s => s.testType === module).sort((a, b) => a.seriesIndex - b.seriesIndex);
  if (own.length === 0) return null;
  const { m, level, indicative } = measuresOf(session.zones, session.category);
  return {
    module,
    indicativeZones: indicative,
    series: own.map(s => {
      const target = targetOf(s, m, level);
      return {
        seriesIndex: s.seriesIndex,
        score: s.score,
        label: labelOf(s),
        target,
        player: playerOf(s),
        shots: seriesShots(s, target, `${session.id}|${module}|${s.seriesIndex}`),
        errorsMeasured: !!s.errors && Object.keys(s.errors).length > 0,
      };
    }),
  };
}

export const inside = (p: { x: number; d: number }, t: Rect) => p.x >= t.x0 && p.x <= t.x1 && p.d >= t.d0 && p.d <= t.d1;
