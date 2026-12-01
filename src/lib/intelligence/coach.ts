/**
 * GT Intelligent Coach (phase 2) — rule-based report of a test.
 *
 * Written rules only, no external AI: every sentence comes from a threshold that can be
 * read here and explained to a parent. Four levels are always kept apart:
 *   misurato        → numbers taken from the series
 *   interpretazione → what the numbers mean statistically (margins, trends)
 *   ipotesi         → possible causes to verify on court (coach view only)
 *   raccomandazione → priorities, drills, goals for the next test
 * No biomechanical diagnosis: technique is never inferred from scores.
 */
import type { AppSettings, Category, TestSession } from '../../types';
import {
  FORMULA_VERSION, NEGATIVE_MAX, RECOVERY_MIN, MIN_NEGATIVES_RELIABLE,
  sessionIndicators, previousComparable, playerProgressions, moduleIndicators,
  type ModuleIndicators, type Progression,
} from './indicators';
import {
  moduleErrors, dominantError, conditionDifferences, conditionsText, ERROR_META, MIN_ASSIGNED_ERRORS,
  type ModuleErrors, type ErrorShare,
} from './errors';
import type { ErrorType } from '../../types';

export const COACH_VERSION = `${FORMULA_VERSION} · regole C-1.1`;

// ─── Rule thresholds (one place, documented in the instructions) ─────────────
export const RULES = {
  gapHigh: 20,          // points between peak and mean
  consistencyLow: 40,
  consistencyGood: 60,
  negativeRunLong: 3,
  recoveryLow: 50,
  recoveryGood: 67,
  halfDrop: 10,         // points lost from the first to the second half
  peakHigh: 90,
  stabilityGood: 60,
  stabilityLow: 40,
  belowTarget: 5,       // points under the category precision target
  minGroupPlayers: 5,
};

export type PriorityId = 'continuita' | 'recupero' | 'tenuta' | 'precisione' | 'difficolta';

export interface Point { coach: string; player: string }

export interface Priority { id: PriorityId; title: string; why: string; playerTitle: string; playerWhy: string }

export interface Drill { name: string; setup: string; goal: string; player: string }

export interface Goal { label: string; target: string; now: string; /** Name in the player view (no jargon) */ playerLabel?: string }

export interface GroupComparison { players: number; median: number | null; below: number | null }

export interface ModuleCoach {
  ind: ModuleIndicators;
  /** Category precision target, % (average score of the objective × 10) */
  target: number;
  prev: { date: string; ind: ModuleIndicators } | null;
  progression: Progression | null;
  group: GroupComparison;
  measured: string[];
  strengths: Point[];
  issues: Point[];
  interpretations: string[];
  hypotheses: string[];
  priorities: Priority[];
  drills: Drill[];
  goals: Goal[];
  /** Error split entered at the end of the series (null when none) */
  errors: ModuleErrors | null;
  /** Most frequent error with its specific drill, when the data allow a conclusion */
  errorFocus: { error: ErrorShare; drill: Drill; coach: string; player: string } | null;
}

export interface CoachReport {
  session: TestSession;
  modules: ModuleCoach[];
  summary: string[];
  playerSummary: string[];
  version: string;
}

// ─── Formatting ──────────────────────────────────────────────────────────────
const f0 = (v: number) => Math.round(v).toLocaleString('it-IT');
const f1 = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 1 });
const dIt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' });
};
const span = (start: number, length: number, no: number[]) =>
  length === 1 ? `serie ${no[start]}` : `serie ${no[start]}–${no[start + length - 1]}`;

/** Precision the category objective asks for: average score × 10 */
export const precisionTarget = (category: Category, settings: Pick<AppSettings, 'promotionTargets'>) =>
  settings.promotionTargets[category] * 10;

const byTime = (a: TestSession, b: TestSession) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt);

// ─── Pieces ──────────────────────────────────────────────────────────────────

function measured(ind: ModuleIndicators, target: number): string[] {
  const out = [
    `Precisione ${f1(ind.precision)}%: ${ind.inTarget} palle su ${ind.balls} in ${ind.n} serie; obiettivo di categoria ${f0(target)}%.`,
    `Serie perfette ${ind.perfect}, serie negative (≤ ${NEGATIVE_MAX}) ${ind.negatives}, serie alla soglia di ${ind.threshold} o sopra ${f0(ind.stability)}%.`,
  ];
  if (ind.peak && ind.gap !== null) out.push(`Picco ${f0(ind.peak.value)}% nelle ${span(ind.peak.start, 5, ind.seriesNo)}: ${f0(ind.gap)} punti sopra la media.`);
  if (ind.firstHalf !== null && ind.secondHalf !== null) out.push(`Prima metà ${f0(ind.firstHalf)}%, seconda metà ${f0(ind.secondHalf)}%.`);
  if (ind.recovery !== null) out.push(`Dopo una serie negativa: ${ind.recovered} volte su ${ind.recoveryEvents} la serie dopo arriva a ${RECOVERY_MIN} o più.`);
  return out;
}

function strengthsOf(ind: ModuleIndicators, target: number, prev: ModuleCoach['prev']): Point[] {
  const out: Point[] = [];
  if (ind.precision >= target)
    out.push({ coach: `Precisione sopra l'obiettivo di categoria (${f1(ind.precision)}% su ${f0(target)}%).`, player: `Hai superato l'obiettivo della tua categoria: ${f0(ind.precision)}%.` });
  if (ind.peak && ind.peak.value >= RULES.peakHigh)
    out.push({ coach: `Sa tenere ${f0(ind.peak.value / 10)} palle su 10 per 5 serie di fila (${span(ind.peak.start, 5, ind.seriesNo)}).`, player: `Per 5 serie di fila hai messo ${f0(ind.peak.value / 10)} palle su 10 nel bersaglio: il livello ce l'hai.` });
  if (ind.perfectRun && ind.perfectRun.length >= 3)
    out.push({ coach: `${ind.perfectRun.length} serie perfette consecutive.`, player: `${ind.perfectRun.length} serie perfette di fila.` });
  if (ind.consistency >= RULES.consistencyGood)
    out.push({ coach: `Serie regolari (costanza ${f0(ind.consistency)}/100).`, player: 'Le tue serie sono regolari, senza grandi alti e bassi.' });
  if (ind.stability >= RULES.stabilityGood)
    out.push({ coach: `${f0(ind.stability)}% delle serie alla soglia di categoria (${ind.threshold}) o sopra.`, player: `Più della metà delle serie al livello della tua categoria.` });
  if (ind.recovery !== null && ind.recoveryEvents >= MIN_NEGATIVES_RELIABLE && ind.recovery >= RULES.recoveryGood)
    out.push({ coach: `Reagisce alle serie negative: ${ind.recovered} su ${ind.recoveryEvents} seguite da ${RECOVERY_MIN}+.`, player: 'Dopo una serie storta reagisci subito bene.' });
  if (ind.firstHalf !== null && ind.secondHalf !== null && ind.secondHalf - ind.firstHalf >= RULES.halfDrop)
    out.push({ coach: `Cresce durante il test (+${f0(ind.secondHalf - ind.firstHalf)} punti nella seconda metà).`, player: 'Sei migliorato man mano che il test andava avanti.' });
  if (prev) {
    const diff = ind.precision - prev.ind.precision;
    const margin = Math.hypot(ind.precisionMargin, prev.ind.precisionMargin);
    if (diff > margin)
      out.push({ coach: `Precisione migliorata di ${f1(diff)} punti rispetto al ${dIt(prev.date)}, oltre il margine d'errore.`, player: `Sei migliorato di ${f0(diff)} punti rispetto all'ultimo test.` });
  }
  return out;
}

function issuesOf(ind: ModuleIndicators, target: number, prev: ModuleCoach['prev']): Point[] {
  const out: Point[] = [];
  if (ind.gap !== null && ind.gap >= RULES.gapHigh)
    out.push({ coach: `Gap di ${f0(ind.gap)} punti tra media e picco: rende al suo livello solo a tratti.`, player: 'Il livello ce l\'hai, ma per ora solo a tratti: l\'obiettivo è tenerlo più a lungo.' });
  if (ind.negativeRun && ind.negativeRun.length >= RULES.negativeRunLong)
    out.push({ coach: `${ind.negativeRun.length} serie negative di fila (${span(ind.negativeRun.start, ind.negativeRun.length, ind.seriesNo)}).`, player: `C'è stato un momento con ${ind.negativeRun.length} serie difficili di fila.` });
  if (ind.consistency < RULES.consistencyLow)
    out.push({ coach: `Serie molto irregolari (costanza ${f0(ind.consistency)}/100, scarto ${f1(ind.sd)} palle).`, player: 'Le serie cambiano molto l\'una dall\'altra.' });
  if (ind.recovery !== null && ind.recoveryEvents >= MIN_NEGATIVES_RELIABLE && ind.recovery < RULES.recoveryLow)
    out.push({ coach: `Recupero basso: solo ${ind.recovered} serie negative su ${ind.recoveryEvents} seguite da ${RECOVERY_MIN}+.`, player: 'Dopo una serie storta fai fatica a ripartire subito.' });
  if (ind.firstHalf !== null && ind.secondHalf !== null && ind.firstHalf - ind.secondHalf >= RULES.halfDrop)
    out.push({ coach: `Calo nella seconda metà: da ${f0(ind.firstHalf)}% a ${f0(ind.secondHalf)}%.`, player: 'Nella seconda parte del test la precisione scende.' });
  if (ind.stability < RULES.stabilityLow)
    out.push({ coach: `Solo il ${f0(ind.stability)}% delle serie alla soglia di categoria (${ind.threshold}).`, player: `Poche serie arrivano a ${ind.threshold} palle su 10.` });
  if (ind.precision < target - RULES.belowTarget)
    out.push({ coach: `${f0(target - ind.precision)} punti sotto l'obiettivo di precisione della categoria (${f0(target)}%).`, player: `Mancano ${f0(target - ind.precision)} punti all'obiettivo della tua categoria.` });
  if (prev) {
    const diff = ind.precision - prev.ind.precision;
    const margin = Math.hypot(ind.precisionMargin, prev.ind.precisionMargin);
    if (-diff > margin)
      out.push({ coach: `Precisione scesa di ${f1(-diff)} punti rispetto al ${dIt(prev.date)}, oltre il margine d'errore.`, player: 'Rispetto all\'ultimo test la precisione è scesa.' });
  }
  return out;
}

function interpretationsOf(ind: ModuleIndicators, prev: ModuleCoach['prev'], prog: Progression | null, group: GroupComparison): string[] {
  const out: string[] = [];
  if (ind.lowData) out.push(`Solo ${ind.n} serie: tutti gli indicatori sono indicativi.`);
  out.push(`Margine d'errore della precisione: circa ± ${f0(ind.precisionMargin)} punti (di più, perché le palle di una serie non sono indipendenti).`);
  if (prev) {
    const diff = ind.precision - prev.ind.precision;
    const margin = Math.hypot(ind.precisionMargin, prev.ind.precisionMargin);
    out.push(Math.abs(diff) <= margin
      ? `Rispetto al ${dIt(prev.date)} (${f1(prev.ind.precision)}%) la differenza di ${diff < 0 ? '−' : '+'}${f1(Math.abs(diff))} punti sta dentro il margine d'errore (± ${f0(margin)}): non è un cambiamento dimostrato.`
      : `Rispetto al ${dIt(prev.date)} (${f1(prev.ind.precision)}%) la differenza di ${diff < 0 ? '−' : '+'}${f1(Math.abs(diff))} punti supera il margine d'errore (± ${f0(margin)}): cambiamento probabile.`);
  } else out.push('Nessun test precedente confrontabile (stesso colpo, direzione, zone e categoria).');
  if (prog && prog.slope !== null) {
    out.push(prog.trend === 'non_dimostrabile'
      ? `Su ${prog.points.length} test confrontabili la tendenza è di ${f1(prog.slope)} punti per test, ma l'intervallo (${f1(prog.slopeLow!)} / ${f1(prog.slopeHigh!)}) comprende lo zero: tendenza non ancora dimostrabile.`
      : `Su ${prog.points.length} test confrontabili la precisione è ${prog.trend === 'crescita' ? 'in crescita' : 'in calo'}: ${f1(prog.slope)} punti per test.`);
  }
  if (ind.gap !== null && ind.gap >= RULES.gapHigh && ind.peak)
    out.push('Il picco mostra che la precisione richiesta è alla sua portata: il dato da migliorare è la durata, non il livello massimo.');
  out.push(group.median !== null && group.below !== null
    ? `Rispetto a ${group.players} giocatori della stessa categoria con lo stesso test: meglio del ${f0(group.below)}% (mediana ${f0(group.median)}%).`
    : `Confronto con il gruppo non disponibile: ${group.players} ${group.players === 1 ? 'altro giocatore' : 'altri giocatori'} con lo stesso test, ne servono ${RULES.minGroupPlayers}.`);
  return out;
}

function hypothesesOf(ind: ModuleIndicators): string[] {
  const out: string[] = [];
  if (ind.firstHalf !== null && ind.secondHalf !== null && ind.firstHalf - ind.secondHalf >= RULES.halfDrop)
    out.push('Calo nella seconda metà: stanchezza fisica o di attenzione? Verifica con lo stesso test a recupero più lungo o diviso in due blocchi.');
  const first = ind.scores.slice(0, 5);
  if (first.length === 5 && (first.reduce((a, b) => a + b, 0) * 2) < ind.precision - 10)
    out.push('Partenza lenta: riscaldamento o adattamento al bersaglio? Prova due serie di prova prima del test.');
  if (ind.negativeRun && ind.negativeRun.length >= RULES.negativeRunLong)
    out.push(`Serie negative di fila (${span(ind.negativeRun.start, ind.negativeRun.length, ind.seriesNo)}): dopo l'errore cambia qualcosa nella scelta del colpo, nel ritmo o nella tensione? Osservalo in campo o con un video.`);
  if (ind.consistency < RULES.consistencyLow)
    out.push('Grande variabilità tra le serie: il gesto potrebbe non essere ancora stabile sotto ripetizione. L\'app non misura la tecnica: va valutato in campo.');
  if (ind.recovery !== null && ind.recoveryEvents >= MIN_NEGATIVES_RELIABLE && ind.recovery < RULES.recoveryLow)
    out.push('Dopo una serie storta la successiva resta bassa: osserva la routine tra una serie e l\'altra (respiro, obiettivo, tempi).');
  return out;
}

function prioritiesOf(ind: ModuleIndicators, target: number): Priority[] {
  const out: Priority[] = [];
  if ((ind.gap !== null && ind.gap >= RULES.gapHigh) || (ind.negativeRun?.length ?? 0) >= RULES.negativeRunLong || ind.consistency < RULES.consistencyLow)
    out.push({ id: 'continuita', title: 'Continuità', why: 'stabilizzare il rendimento prima di alzare la difficoltà', playerTitle: 'Più continuità', playerWhy: 'meno serie storte, più serie al tuo livello' });
  if (ind.recovery !== null && ind.recoveryEvents >= MIN_NEGATIVES_RELIABLE && ind.recovery < RULES.recoveryLow)
    out.push({ id: 'recupero', title: 'Reazione dopo l\'errore', why: 'ripartire subito dopo una serie negativa', playerTitle: 'Ripartire dopo una serie storta', playerWhy: 'la serie dopo un errore deve tornare buona' });
  if (ind.firstHalf !== null && ind.secondHalf !== null && ind.firstHalf - ind.secondHalf >= RULES.halfDrop)
    out.push({ id: 'tenuta', title: 'Tenuta nel test', why: 'mantenere la precisione nella seconda metà', playerTitle: 'Tenere fino alla fine', playerWhy: 'la seconda parte deve valere quanto la prima' });
  if (out.length === 0 && ind.precision < target - RULES.belowTarget)
    out.push({ id: 'precisione', title: 'Volume al bersaglio', why: 'il rendimento è regolare ma sotto l\'obiettivo: servono ripetizioni sullo stesso bersaglio', playerTitle: 'Più palle nel bersaglio', playerWhy: 'il ritmo è buono, ora serve alzare la media' });
  if (out.length === 0)
    out.push({ id: 'difficolta', title: 'Aumentare la difficoltà', why: 'rendimento stabile e vicino all\'obiettivo: si può ridurre il bersaglio o alzare il ritmo', playerTitle: 'Un bersaglio più difficile', playerWhy: 'sei pronto per alzare il livello' });
  return out.slice(0, 2);
}

function drillFor(p: PriorityId, ind: ModuleIndicators, target: number, category: Category): Drill {
  const floor = Math.max(5, ind.threshold - 2);
  const avgGoal = Math.max(5, Math.min(10, Math.round(target / 10)));
  switch (p) {
    case 'continuita': return {
      name: 'Serie di continuità',
      setup: `10 serie da 10 sullo stesso bersaglio del test, 45 s di recupero.`,
      goal: `Nessuna serie sotto ${floor}; si passa avanti quando 8 serie su 10 rispettano il minimo per due allenamenti di fila.`,
      player: `10 serie da 10: non scendere mai sotto ${floor}.`,
    };
    case 'recupero': return {
      name: 'Serie dopo l\'errore',
      setup: '6 blocchi da 2 serie. Si conta solo la seconda serie di ogni blocco, giocata subito dopo la prima.',
      goal: `Quando la prima serie va a ${NEGATIVE_MAX} o meno, la seconda deve arrivare a ${RECOVERY_MIN}. Obiettivo: 4 blocchi su 6.`,
      player: `Dopo una serie storta, la successiva deve arrivare a ${RECOVERY_MIN}.`,
    };
    case 'tenuta': return {
      name: 'Test lungo a recupero ridotto',
      setup: '20 serie con 20 s di recupero invece del solito.',
      goal: 'La seconda metà non deve valere più di 5 punti meno della prima.',
      player: '20 serie con poco recupero: la seconda metà deve valere quanto la prima.',
    };
    case 'precisione': return {
      name: 'Volume al bersaglio',
      setup: '15 serie al bersaglio della categoria, alimentazione regolare.',
      goal: `Media di almeno ${avgGoal} palle su 10.`,
      player: `15 serie: in media almeno ${avgGoal} palle su 10.`,
    };
    case 'difficolta': return {
      name: category === 'prima' ? 'Ritmo e spostamento' : 'Bersaglio della categoria superiore',
      setup: category === 'prima'
        ? '10 serie con alimentazione più veloce e spostamento laterale tra un colpo e l\'altro.'
        : '10 serie con le zone della categoria superiore (o il bersaglio ridotto con il cursore "difficile").',
      goal: `Restare a ${Math.max(5, ind.threshold - 1)} o più in 7 serie su 10 prima di renderlo la difficoltà standard.`,
      player: 'Bersaglio più piccolo o ritmo più alto: prima si stabilizza, poi diventa la normalità.',
    };
  }
}

function goalsOf(ind: ModuleIndicators, target: number, priorities: Priority[]): Goal[] {
  const out: Goal[] = [];
  const nextP = Math.min(target, Math.ceil((ind.precision + 5) / 5) * 5);
  out.push({ label: 'Precisione', playerLabel: 'Palle nel bersaglio', target: ind.precision >= target ? `mantenere ${f0(target)}% o più` : `${f0(nextP)}% o più`, now: `${f1(ind.precision)}%` });
  for (const p of priorities) {
    if (p.id === 'continuita') out.push({ label: 'Serie negative', playerLabel: 'Serie da 5 o meno', target: `al massimo ${Math.max(0, ind.negatives - 2)}`, now: `${ind.negatives}` });
    if (p.id === 'continuita' && ind.gap !== null) out.push({ label: 'Gap', playerLabel: 'Distanza dal tuo meglio', target: `sotto ${f0(Math.max(10, ind.gap - 10))} punti`, now: `${f0(ind.gap)} punti` });
    if (p.id === 'recupero') out.push({ label: 'Recupero', playerLabel: 'Ripartenze dopo una serie storta', target: '50% o più', now: ind.recovery === null ? '—' : `${f0(ind.recovery)}%` });
    if (p.id === 'tenuta' && ind.firstHalf !== null && ind.secondHalf !== null) out.push({ label: 'Seconda metà', playerLabel: 'Seconda metà del test', target: 'al massimo 5 punti sotto la prima', now: `${f0(ind.secondHalf - ind.firstHalf)} punti` });
    if (p.id === 'difficolta') out.push({ label: 'Stabilità', playerLabel: `Serie da ${ind.threshold} in su`, target: `${f0(Math.min(100, ind.stability + 10))}% o più`, now: `${f0(ind.stability)}%` });
  }
  if (!out.some(g => g.label === 'Stabilità')) out.push({ label: 'Stabilità', playerLabel: `Serie da ${ind.threshold} in su`, target: `${f0(Math.min(100, Math.ceil((ind.stability + 10) / 5) * 5))}% o più`, now: `${f0(ind.stability)}%` });
  return out.slice(0, 4);
}

/** Latest comparable module of every other player, same key (category + zones included) */
export function groupComparison(ind: ModuleIndicators, session: TestSession, all: TestSession[], settings: Pick<AppSettings, 'matchGameThresholds'>): GroupComparison {
  const latest = new Map<string, number>();
  for (const s of [...all].filter(x => x.completed && x.playerId !== session.playerId).sort(byTime)) {
    if (!s.series.some(x => x.testType === ind.module)) continue;
    const other = moduleIndicators(s, ind.module, settings);
    if (other && !other.interrupted && other.comparableKey === ind.comparableKey) latest.set(s.playerId, other.precision);
  }
  const vals = [...latest.values()].sort((a, b) => a - b);
  if (vals.length < RULES.minGroupPlayers) return { players: vals.length, median: null, below: null };
  const mid = Math.floor(vals.length / 2);
  const median = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
  return { players: vals.length, median, below: (vals.filter(v => v < ind.precision).length / vals.length) * 100 };
}


// ─── Errors ──────────────────────────────────────────────────────────────────

const ERROR_DRILLS: Record<ErrorType, { name: string; setup: string; player: string }> = {
  rete: { name: 'Margine sopra la rete', setup: '10 serie con un riferimento (corda o asta) circa 1 m sopra il nastro: la palla deve passarci sopra.', player: 'Passa più alto sopra la rete' },
  lungo: { name: 'Controllo della lunghezza', setup: '10 serie con una linea di riferimento 1 m dentro la linea di fondo: la palla deve atterrare prima.', player: 'Fai atterrare la palla un metro prima della riga' },
  largo: { name: 'Margine laterale', setup: '10 serie con il bersaglio spostato di 50 cm – 1 m verso il centro.', player: 'Mira un po\' più dentro rispetto alla riga laterale' },
  corta: { name: 'Profondità', setup: '10 serie in cui vale solo la palla che atterra oltre una linea 2 m dietro la linea del servizio.', player: 'Cerca più profondità: la palla deve arrivare più in fondo' },
  direzione: { name: 'Direzione', setup: '10 serie con un cono nell\'angolo del bersaglio come riferimento.', player: 'Mira il cono nell\'angolo, non il centro' },
  centrale: { name: 'Angolo', setup: '10 serie verso una striscia vicina alla linea laterale, segnata a terra.', player: 'Cerca l\'angolo, lontano dal centro' },
  striscia: { name: 'Una striscia alla volta', setup: 'Servizi sulla stessa striscia finché 7 su 10 entrano, poi si cambia striscia.', player: 'Una striscia alla volta, finché 7 su 10 entrano' },
  troppo_lunga: { name: 'Smorzata corta', setup: '10 serie in cui la palla deve rimbalzare due volte dentro il quadrato.', player: 'La palla deve rimbalzare due volte nel quadrato' },
  fuori: { name: 'Margine della smorzata', setup: '10 serie mirando al centro del quadrato invece che all\'angolo.', player: 'Mira al centro del quadrato' },
  attacco: { name: 'Solo attacco', setup: '5 serie da 10 attacchi senza volée, poi di nuovo le coppie.', player: 'Prima solo attacchi, poi di nuovo le coppie' },
  volee: { name: 'Volée in avanzamento', setup: '5 serie da 10 volée in avanzamento, palla alimentata dal maestro, poi di nuovo le coppie.', player: 'Prima solo volée in avanzamento, poi di nuovo le coppie' },
};

const ERROR_HYPOTHESIS: Partial<Record<ErrorType, string>> = {
  rete: 'Errori soprattutto in rete: osserva in campo su quali palle succede (basse, veloci, in spostamento).',
  lungo: 'Errori soprattutto lunghi: osserva se succede sulle palle più alte o più lente.',
  largo: 'Errori soprattutto larghi: verifica in campo se il bersaglio è troppo vicino alla riga per il livello attuale.',
  corta: 'Palle spesso corte: osserva se succede quando il giocatore è in difesa o in spostamento.',
  direzione: 'Errori di direzione: osserva se la scelta del lato cambia sotto pressione o con la stanchezza.',
};

function errorFocusOf(e: ModuleErrors | null): ModuleCoach['errorFocus'] {
  const d = dominantError(e);
  if (!d || !e) return null;
  const meta = ERROR_DRILLS[d.type];
  const unit = e.unit === 'coppie' ? 'coppia' : 'palla';
  return {
    error: d,
    drill: { name: meta.name, setup: meta.setup, goal: `${ERROR_META[d.type].label}: al massimo 1 ${unit} per serie.`, player: `${meta.player}.` },
    coach: `${f0(d.share)}% degli errori indicati è "${d.label.toLowerCase()}" (${d.count} su ${e.assigned}).`,
    player: `Il tuo errore più frequente: ${d.label.toLowerCase()} (${f0(d.share)}% degli errori).`,
  };
}

// ─── Report ──────────────────────────────────────────────────────────────────

export function coachReport(
  session: TestSession,
  all: TestSession[],
  settings: Pick<AppSettings, 'matchGameThresholds' | 'promotionTargets'>,
): CoachReport {
  const target = precisionTarget(session.category, settings);
  const own = all.filter(s => s.playerId === session.playerId);
  // Progression up to this test only: an old report must not change with later tests
  const upTo = own.filter(s => s.id === session.id || byTime(s, session) <= 0);
  const progs = playerProgressions(upTo.map(s => (s.id === session.id ? { ...s, completed: true } : s)), settings);

  const modules: ModuleCoach[] = sessionIndicators(session, settings).map(ind => {
    const p = previousComparable(session, ind.module, own, settings);
    const prev = p ? { date: p.session.date, ind: p.ind } : null;
    const progression = progs.find(x => x.key === ind.comparableKey) ?? null;
    const group = groupComparison(ind, session, all, settings);
    const priorities = prioritiesOf(ind, target);
    const errors = moduleErrors(session, ind.module);
    const errorFocus = errorFocusOf(errors);
    const meas = measured(ind, target);
    if (errors) meas.push(`Errori indicati: ${errors.byType.map(t => `${t.label.toLowerCase()} ${t.count}`).join(', ')} (${errors.assigned} ${errors.unit} su ${errors.missed} mancate).`);
    const cond = conditionsText(session.conditions);
    if (cond) meas.push(`Condizioni: ${cond}.`);
    const issues = issuesOf(ind, target, prev);
    if (errorFocus) issues.push({ coach: `Errore prevalente: ${errorFocus.coach}`, player: errorFocus.player });
    const interpretations = interpretationsOf(ind, prev, progression, group);
    if (errors && !errorFocus) interpretations.push(errors.assigned < MIN_ASSIGNED_ERRORS || errors.coverage < 50
      ? `Errori indicati in ${errors.seriesWithErrors} serie: troppo pochi per una conclusione (servono almeno ${MIN_ASSIGNED_ERRORS} e metà delle palle mancate).`
      : 'Errori distribuiti senza un tipo prevalente.');
    if (p) {
      const diffs = conditionDifferences(session.conditions, p.session.conditions);
      if (diffs.length) interpretations.push(`Condizioni diverse dal test del ${dIt(p.session.date)}: ${diffs.join(', ')}. Il confronto va letto con cautela.`);
    }
    const hypotheses = hypothesesOf(ind);
    if (errorFocus && ERROR_HYPOTHESIS[errorFocus.error.type]) hypotheses.push(ERROR_HYPOTHESIS[errorFocus.error.type]!);
    return {
      ind, target, prev, progression, group,
      measured: meas,
      strengths: strengthsOf(ind, target, prev),
      issues,
      interpretations,
      hypotheses,
      priorities,
      drills: priorities.map(pr => drillFor(pr.id, ind, target, session.category)),
      goals: errorFocus
        ? [...goalsOf(ind, target, priorities).slice(0, 3), {
          label: `Errori: ${errorFocus.error.label.toLowerCase()}`, playerLabel: `Errori: ${errorFocus.error.label.toLowerCase()}`,
          target: 'al massimo 1 per serie', now: `${f1(errorFocus.error.count / Math.max(1, errors!.seriesWithErrors))} per serie`,
        }]
        : goalsOf(ind, target, priorities),
      errors,
      errorFocus,
    };
  });

  const summary: string[] = [];
  const playerSummary: string[] = [];
  for (const m of modules) {
    const vsTarget = m.ind.precision >= m.target ? 'sopra l\'obiettivo' : m.ind.precision >= m.target - RULES.belowTarget ? 'vicino all\'obiettivo' : 'sotto l\'obiettivo';
    const s = `${m.ind.label}: ${f1(m.ind.precision)}% di precisione, ${vsTarget} di categoria (${f0(m.target)}%)`;
    summary.push(`${s}. Priorità: ${m.priorities[0].title.toLowerCase()}.`);
    playerSummary.push(`${m.ind.label}: ${f0(m.ind.precision)}% delle palle nel bersaglio. Prossimo passo: ${m.priorities[0].playerTitle.toLowerCase()}.`);
  }
  if (modules.length > 1) {
    const sorted = [...modules].sort((a, b) => b.ind.precision - a.ind.precision);
    summary.push(`Colpo migliore: ${sorted[0].ind.label} (${f0(sorted[0].ind.precision)}%); da curare di più: ${sorted[sorted.length - 1].ind.label} (${f0(sorted[sorted.length - 1].ind.precision)}%).`);
  }
  return { session, modules, summary, playerSummary, version: COACH_VERSION };
}
