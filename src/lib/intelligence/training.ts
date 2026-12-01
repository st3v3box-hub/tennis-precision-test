/**
 * GT Adaptive Training (phase 4).
 *
 * After a test the app proposes a training plan for one module: a drill, its variables
 * and a goal for the next comparable test. The coach approves, edits or rejects it.
 * Progression always stabilises before making things harder:
 *   1 Stabilizzare → 2 Consolidare → 3 Sotto pressione → 4 Più difficile
 * The next step is chosen from the outcome of the previous approved plan on the same
 * stroke, direction, zones and category: goal met → one step up; missed → same step;
 * clearly worse → one step down.
 */
import type {
  AppSettings, Drill, DrillFocus, DrillVariables, ErrorType, PlanGoal, TestSession, TestType, TrainingPlan,
} from '../../types';
import { coachReport, type ModuleCoach } from './coach';
import { moduleIndicators, comparableKey, type ModuleIndicators } from './indicators';
import { moduleErrors, ERROR_META } from './errors';

export type Level = TrainingPlan['level'];

export const LEVELS: Record<Level, { name: string; hint: string }> = {
  1: { name: 'Stabilizzare', hint: 'ritmo lento, recupero lungo, nessuna pressione' },
  2: { name: 'Consolidare', hint: 'ritmo normale, più serie, recupero normale' },
  3: { name: 'Sotto pressione', hint: 'spostamento e punteggio' },
  4: { name: 'Più difficile', hint: 'bersaglio ridotto, ritmo alto' },
};

export const FOCUS_LABEL: Record<DrillFocus, string> = {
  continuita: 'Continuità', recupero: 'Reazione dopo l\'errore', tenuta: 'Tenuta', precisione: 'Volume al bersaglio',
  difficolta: 'Difficoltà', ...Object.fromEntries(Object.entries(ERROR_META).map(([k, v]) => [k, `Errore: ${v.label.toLowerCase()}`])) as Record<ErrorType, string>,
};

export const VAR_LABELS = {
  target: { ampio: 'Più ampio', categoria: 'Della categoria', ridotto: 'Ridotto', superiore: 'Categoria superiore' },
  depth: { standard: 'Standard', profonda: 'Profonda', corta: 'Corta' },
  feedPace: { lento: 'Lento', medio: 'Medio', veloce: 'Veloce' },
  movement: { fermo: 'Da fermo', laterale: 'Laterale', avanti_indietro: 'Avanti e indietro' },
  pressure: { nessuna: 'Nessuna', punteggio: 'Punteggio (serie sotto il minimo = punto perso)', eliminazione: 'Eliminazione (si riparte da capo sotto il minimo)' },
} as const;

const V = (o: Partial<DrillVariables> = {}): DrillVariables => ({
  shotsPerSeries: 10, series: 10, target: 'categoria', depth: 'standard', feedPace: 'medio',
  movement: 'fermo', recoverySec: 30, pressure: 'nessuna', minPerSeries: 6, ...o,
});

/** Built-in drills, valid for any stroke. Coaches add their own in the library. */
export const BUILTIN_DRILLS: Drill[] = [
  { id: 'b_continuita', name: 'Serie di continuità', module: 'tutti', focus: 'continuita', builtin: true,
    setup: 'Serie sullo stesso bersaglio del test. Conta solo il minimo di ogni serie: si passa avanti quando 8 serie su 10 lo rispettano.', variables: V({ recoverySec: 45 }) },
  { id: 'b_recupero', name: 'Serie dopo l\'errore', module: 'tutti', focus: 'recupero', builtin: true,
    setup: 'Blocchi da 2 serie: si conta solo la seconda, giocata subito dopo la prima. Se la prima va sotto il minimo, la seconda deve arrivarci.', variables: V({ series: 12, recoverySec: 15 }) },
  { id: 'b_tenuta', name: 'Test lungo a recupero ridotto', module: 'tutti', focus: 'tenuta', builtin: true,
    setup: 'Serie con recupero ridotto: la seconda metà non deve valere più di 5 punti meno della prima.', variables: V({ series: 20, recoverySec: 20 }) },
  { id: 'b_precisione', name: 'Volume al bersaglio', module: 'tutti', focus: 'precisione', builtin: true,
    setup: 'Molte serie al bersaglio della categoria, alimentazione regolare.', variables: V({ series: 15 }) },
  { id: 'b_difficolta', name: 'Bersaglio più difficile', module: 'tutti', focus: 'difficolta', builtin: true,
    setup: 'Bersaglio ridotto o della categoria superiore: prima si stabilizza, poi diventa la normalità.', variables: V({ target: 'ridotto' }) },
  { id: 'b_rete', name: 'Margine sopra la rete', module: 'tutti', focus: 'rete', builtin: true,
    setup: 'Un riferimento (corda o asta) circa 1 m sopra il nastro: la palla deve passarci sopra.', variables: V() },
  { id: 'b_lungo', name: 'Controllo della lunghezza', module: 'tutti', focus: 'lungo', builtin: true,
    setup: 'Una linea di riferimento 1 m dentro la linea di fondo: la palla deve atterrare prima.', variables: V() },
  { id: 'b_largo', name: 'Margine laterale', module: 'tutti', focus: 'largo', builtin: true,
    setup: 'Bersaglio spostato di 50 cm – 1 m verso il centro.', variables: V() },
  { id: 'b_corta', name: 'Profondità', module: 'tutti', focus: 'corta', builtin: true,
    setup: 'Vale solo la palla che atterra oltre una linea 2 m dietro la linea del servizio.', variables: V({ depth: 'profonda' }) },
  { id: 'b_direzione', name: 'Direzione', module: 'tutti', focus: 'direzione', builtin: true,
    setup: 'Un cono nell\'angolo del bersaglio come riferimento.', variables: V() },
  { id: 'b_centrale', name: 'Angolo', module: 'tutti', focus: 'centrale', builtin: true,
    setup: 'Una striscia vicina alla linea laterale, segnata a terra.', variables: V() },
  { id: 'b_striscia', name: 'Una striscia alla volta', module: 'serve', focus: 'striscia', builtin: true,
    setup: 'Servizi sulla stessa striscia finché il minimo entra, poi si cambia striscia.', variables: V() },
  { id: 'b_troppo_lunga', name: 'Smorzata corta', module: 'dropshot', focus: 'troppo_lunga', builtin: true,
    setup: 'La palla deve rimbalzare due volte dentro il quadrato.', variables: V({ depth: 'corta' }) },
  { id: 'b_fuori', name: 'Margine della smorzata', module: 'dropshot', focus: 'fuori', builtin: true,
    setup: 'Si mira al centro del quadrato invece che all\'angolo.', variables: V() },
  { id: 'b_attacco', name: 'Solo attacco', module: 'approach', focus: 'attacco', builtin: true,
    setup: 'Serie di soli attacchi senza volée, poi di nuovo le coppie.', variables: V({ series: 5 }) },
  { id: 'b_volee', name: 'Volée in avanzamento', module: 'approach', focus: 'volee', builtin: true,
    setup: 'Serie di volée in avanzamento alimentate dal maestro, poi di nuovo le coppie.', variables: V({ series: 5 }) },
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** What changes with the progression step (focus "tenuta" keeps its series and recovery) */
export function levelVariables(base: DrillVariables, level: Level, threshold: number, focus: DrillFocus, category: TestSession['category']): DrillVariables {
  const keepVolume = focus === 'tenuta';
  const by: Record<Level, Partial<DrillVariables>> = {
    1: { feedPace: 'lento', movement: 'fermo', pressure: 'nessuna', minPerSeries: threshold - 3, ...(keepVolume ? {} : { recoverySec: 45, series: 10 }) },
    2: { feedPace: 'medio', movement: 'fermo', pressure: 'nessuna', minPerSeries: threshold - 2, ...(keepVolume ? {} : { recoverySec: 30, series: 12 }) },
    3: { feedPace: 'medio', movement: 'laterale', pressure: 'punteggio', minPerSeries: threshold - 1, ...(keepVolume ? {} : { recoverySec: 30, series: 12 }) },
    4: { feedPace: 'veloce', movement: 'laterale', pressure: 'punteggio', minPerSeries: threshold - 1, target: category === 'prima' ? 'ridotto' : 'superiore', ...(keepVolume ? {} : { recoverySec: 30, series: 10 }) },
  };
  const v = { ...base, ...by[level] };
  // A drill that already narrows the target keeps it from step 2
  if (level >= 2 && base.target === 'ridotto' && v.target === 'categoria') v.target = 'ridotto';
  return { ...v, minPerSeries: clamp(v.minPerSeries, 1, 10), series: clamp(v.series, 1, 40), recoverySec: clamp(v.recoverySec, 0, 300) };
}

/** Starting step when there is no previous plan */
export function startLevel(m: ModuleCoach): Level {
  const p = m.priorities[0]?.id;
  if (p === 'continuita' || p === 'recupero' || p === 'tenuta') return 1;
  if (p === 'precisione') return 2;
  return m.ind.stability >= 60 ? 4 : 3;
}

// ─── Evaluation of an approved plan ──────────────────────────────────────────

export interface GoalCheck { label: string; target: string; actual: string; ok: boolean | null }

export interface PlanOutcome {
  session: TestSession;
  checks: GoalCheck[];
  /** true / false; null when nothing could be checked */
  met: boolean | null;
  precisionDelta: number;
  /** Precision clearly worse than the plan's starting test (beyond the margin) */
  worse: boolean;
}

const f0 = (v: number) => Math.round(v).toLocaleString('it-IT');
const f1 = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 1 });
const after = (s: TestSession, iso: string) => (s.createdAt ?? '') > iso;

export function checkGoal(goal: PlanGoal, ind: ModuleIndicators, session: TestSession): GoalCheck[] {
  const out: GoalCheck[] = [{ label: 'Precisione', target: `${f0(goal.precision)}% o più`, actual: `${f1(ind.precision)}%`, ok: ind.precision >= goal.precision - 1e-9 }];
  if (goal.negativesMax !== undefined) out.push({ label: 'Serie negative', target: `al massimo ${goal.negativesMax}`, actual: String(ind.negatives), ok: ind.negatives <= goal.negativesMax });
  if (goal.stabilityMin !== undefined) out.push({ label: 'Stabilità', target: `${f0(goal.stabilityMin)}% o più`, actual: `${f0(ind.stability)}%`, ok: ind.stability >= goal.stabilityMin - 1e-9 });
  if (goal.errorType && goal.errorPerSeriesMax !== undefined) {
    const e = moduleErrors(session, ind.module);
    const t = e?.byType.find(x => x.type === goal.errorType);
    const rate = e ? (t?.count ?? 0) / Math.max(1, e.seriesWithErrors) : null;
    out.push({
      label: `Errori: ${ERROR_META[goal.errorType].label.toLowerCase()}`, target: `al massimo ${goal.errorPerSeriesMax} per serie`,
      actual: rate === null ? 'errori non segnati' : `${f1(rate)} per serie`, ok: rate === null ? null : rate <= goal.errorPerSeriesMax,
    });
  }
  return out;
}

/** First comparable completed test after the plan was approved, checked against its goal */
export function evaluatePlan(plan: TrainingPlan, sessions: TestSession[], settings: Pick<AppSettings, 'matchGameThresholds'>): PlanOutcome | null {
  if (plan.status !== 'approvata') return null;
  const since = plan.decidedAt ?? plan.createdAt;
  const candidates = sessions
    .filter(s => s.playerId === plan.playerId && s.completed && s.id !== plan.sessionId && after(s, since) && s.series.some(x => x.testType === plan.module))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const start = sessions.find(s => s.id === plan.sessionId);
  const startInd = start ? moduleIndicators(start, plan.module, settings) : null;
  for (const s of candidates) {
    if (comparableKey(s, plan.module) !== plan.comparableKey) continue;
    const ind = moduleIndicators(s, plan.module, settings);
    if (!ind || ind.interrupted) continue;
    const checks = checkGoal(plan.goal, ind, s);
    const known = checks.filter(c => c.ok !== null);
    const delta = startInd ? ind.precision - startInd.precision : 0;
    const margin = startInd ? Math.hypot(ind.precisionMargin, startInd.precisionMargin) : Infinity;
    return { session: s, checks, met: known.length ? known.every(c => c.ok) : null, precisionDelta: delta, worse: -delta > margin };
  }
  return null;
}

// ─── Proposal ────────────────────────────────────────────────────────────────

/** Library order: the academy's own drills first, exact stroke before "any stroke" */
export function pickDrill(library: Drill[], module: TestType, focus: DrillFocus): Drill {
  const fits = (d: Drill) => d.focus === focus && (d.module === module || d.module === 'tutti');
  const rank = (d: Drill) => (d.builtin ? 2 : 0) + (d.module === module ? 0 : 1);
  const found = library.filter(fits).sort((a, b) => rank(a) - rank(b))[0];
  return found ?? BUILTIN_DRILLS.find(d => d.focus === focus) ?? BUILTIN_DRILLS[0];
}

export function nextPrecisionGoal(precision: number, target: number): number {
  return precision >= target ? target : Math.min(target, Math.ceil((precision + 5) / 5) * 5);
}

const genId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

/** Latest approved plan on the same comparable line, approved before this test */
export function previousPlan(plans: TrainingPlan[], session: TestSession, key: string): TrainingPlan | null {
  return plans
    .filter(p => p.playerId === session.playerId && p.comparableKey === key && p.status === 'approvata' && p.sessionId !== session.id && (p.decidedAt ?? p.createdAt) < (session.createdAt ?? ''))
    .sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt))[0] ?? null;
}

export function proposePlan(args: {
  session: TestSession;
  module: TestType;
  sessions: TestSession[];
  plans: TrainingPlan[];
  drills: Drill[];
  settings: Pick<AppSettings, 'matchGameThresholds' | 'promotionTargets'>;
  by?: string;
  now?: string;
}): TrainingPlan | null {
  const { session, module, sessions, plans, drills, settings } = args;
  const m = coachReport(session, sessions, settings).modules.find(x => x.ind.module === module);
  if (!m) return null;
  const ind = m.ind;

  const prev = previousPlan(plans, session, ind.comparableKey);
  let level: Level = startLevel(m);
  let reason: string;
  if (prev) {
    const out = evaluatePlan(prev, sessions, settings);
    const sameTest = out?.session.id === session.id;
    if (sameTest && out.met) { level = Math.min(4, prev.level + 1) as Level; reason = `Obiettivo del piano precedente raggiunto: si sale al passo ${level}.`; }
    else if (sameTest && out.worse) { level = Math.max(1, prev.level - 1) as Level; reason = `Precisione scesa oltre il margine d'errore: si torna al passo ${level}.`; }
    else if (sameTest) { level = prev.level; reason = `Obiettivo del piano precedente non ancora raggiunto: si resta al passo ${level}.`; }
    else reason = `Nuova proposta dal test del ${session.date}.`;
  } else {
    reason = `Primo piano su questo colpo: ${m.priorities[0]?.title.toLowerCase() ?? 'precisione'} (${m.priorities[0]?.why ?? ''}).`;
  }

  const focus: DrillFocus = m.errorFocus ? m.errorFocus.error.type : (m.priorities[0]?.id ?? 'precisione');
  if (m.errorFocus) reason += ` Focus sull'errore più frequente: ${m.errorFocus.error.label.toLowerCase()} (${f0(m.errorFocus.error.share)}%).`;
  const drill = pickDrill([...drills, ...BUILTIN_DRILLS], module, focus);

  const goal: PlanGoal = { precision: nextPrecisionGoal(ind.precision, m.target) };
  if (m.priorities.some(p => p.id === 'continuita')) goal.negativesMax = Math.max(0, ind.negatives - 2);
  if (level >= 2) goal.stabilityMin = Math.min(100, Math.ceil((ind.stability + 10) / 5) * 5);
  if (m.errorFocus) { goal.errorType = m.errorFocus.error.type; goal.errorPerSeriesMax = 1; }

  const now = args.now ?? new Date().toISOString();
  return {
    id: genId(),
    playerId: session.playerId, playerName: session.playerName,
    sessionId: session.id, sessionDate: session.date,
    module, moduleLabel: ind.label, comparableKey: ind.comparableKey,
    level, reason,
    drillId: drill.id, drillName: drill.name, setup: drill.setup,
    variables: levelVariables(drill.variables, level, ind.threshold, focus, session.category),
    goal,
    status: 'proposta',
    createdAt: now,
    ...(args.by ? { createdBy: args.by } : {}),
    ...(prev ? { previousPlanId: prev.id } : {}),
  };
}

/** One line of the variables, for lists and the player sheet */
export function variablesText(v: DrillVariables): string {
  return [
    `${v.series} serie da ${v.shotsPerSeries}`,
    `minimo ${v.minPerSeries}/${v.shotsPerSeries} per serie`,
    `bersaglio ${VAR_LABELS.target[v.target].toLowerCase()}`,
    `ritmo ${VAR_LABELS.feedPace[v.feedPace].toLowerCase()}`,
    VAR_LABELS.movement[v.movement].toLowerCase(),
    `recupero ${v.recoverySec} s`,
    v.pressure === 'nessuna' ? null : `pressione: ${v.pressure}`,
    v.depth === 'standard' ? null : `profondità ${VAR_LABELS.depth[v.depth].toLowerCase()}`,
  ].filter(Boolean).join(' · ');
}
