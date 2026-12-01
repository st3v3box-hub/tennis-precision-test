import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Cell, ReferenceLine, ReferenceArea, Tooltip,
} from 'recharts';
import type { AppSettings, ErrorType, TestSession } from '../../types';
import { ERROR_META, moduleErrors, dominantError, recordedMinutes, conditionsText, MIN_ASSIGNED_ERRORS, MIN_COVERAGE } from '../../lib/intelligence/errors';
import {
  FORMULA_VERSION, NEGATIVE_MAX, RECOVERY_MIN, WINDOW, MIN_NEGATIVES_RELIABLE,
  sessionIndicators, previousComparable, type ModuleIndicators,
} from '../../lib/intelligence/indicators';
import { useAppData } from '../../contexts/AppDataContext';
import { Fit } from '../report/ReportBlocks';

// ─── Formatting ──────────────────────────────────────────────────────────────

const f0 = (v: number) => Math.round(v).toLocaleString('it-IT');
const f1 = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const signed0 = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${f0(Math.abs(v))}`;
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${f1(Math.abs(v))}`;
const span = (start: number, length: number, no: number[]) =>
  length === 1 ? `serie ${no[start]}` : `serie ${no[start]}–${no[start + length - 1]}`;
const dateShort = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' });
};

const C = {
  perfect: '#17663e',
  good: '#7fb894',
  mid: '#c9d9cd',
  neg: '#e3a08a',
  avg: '#0f3d26',
  peak: '#17663e',
  low: '#b45309',
};

const barColor = (s: number, threshold: number) => (s === 10 ? C.perfect : s <= NEGATIVE_MAX ? C.neg : s >= threshold ? C.good : C.mid);

// ─── Timeline ────────────────────────────────────────────────────────────────

/** Series bars + 5-series moving average + peak and lowest windows + category threshold */
export const GtTimeline: React.FC<{ ind: ModuleIndicators; width: number; height?: number; highlight?: number }> = ({ ind, width, height = 210, highlight }) => {
  const data = ind.scores.map((score, i) => ({
    i, n: ind.seriesNo[i], score,
    ma: ind.movingAvg[i] === null ? null : (ind.movingAvg[i] as number) / 10,
  }));
  const showLow = ind.low && ind.peak && ind.low.start !== ind.peak.start && ind.peak.value - ind.low.value >= 10;
  return (
    <ComposedChart width={width} height={height} data={data} margin={{ top: 18, right: 6, left: -26, bottom: 0 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="#eeeeee" vertical={false} />
      {ind.peak && (
        <ReferenceArea x1={ind.peak.start - 0.45} x2={ind.peak.start + WINDOW - 0.55} y1={0} y2={10} fill={C.peak} fillOpacity={0.08}
          stroke={C.peak} strokeOpacity={0.35} strokeDasharray="3 3"
          label={{ value: `picco ${f0(ind.peak.value)}%`, position: 'top', fontSize: 10, fontWeight: 600, fill: C.peak }} />
      )}
      {showLow && ind.low && (
        <ReferenceArea x1={ind.low.start - 0.45} x2={ind.low.start + WINDOW - 0.55} y1={0} y2={10} fill={C.low} fillOpacity={0.07}
          stroke={C.low} strokeOpacity={0.35} strokeDasharray="3 3"
          label={{ value: `calo ${f0(ind.low.value)}%`, position: 'top', fontSize: 10, fontWeight: 600, fill: C.low }} />
      )}
      {highlight !== undefined && (
        <ReferenceArea x1={highlight - 0.5} x2={highlight + 0.5} y1={0} y2={10} fill="#0ea5e9" fillOpacity={0.18} stroke="#0284c7" strokeOpacity={0.6} />
      )}
      <XAxis dataKey="i" type="number" domain={[-0.5, data.length - 0.5]} ticks={data.map(d => d.i)}
        tickFormatter={(i: number) => String(ind.seriesNo[i] ?? '')} tick={{ fontSize: 9 }} tickLine={false}
        interval={width < 420 && data.length > 12 ? 1 : 0} />
      <YAxis domain={[0, 10]} ticks={[0, 5, 10]} tick={{ fontSize: 9 }} tickLine={false} />
      <ReferenceLine y={ind.threshold} stroke="#9ca3af" strokeDasharray="5 4" />
      <ReferenceLine y={ind.precision / 10} stroke={C.avg} strokeOpacity={0.45} strokeDasharray="1 3" strokeWidth={1.5} />
      <Bar dataKey="score" barSize={Math.max(6, Math.min(22, (width - 60) / data.length - 4))} radius={[3, 3, 0, 0]} isAnimationActive={false}>
        {data.map(d => <Cell key={d.i} fill={barColor(d.score, ind.threshold)} />)}
      </Bar>
      <Line dataKey="ma" type="monotone" stroke={C.avg} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
      <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }}
        content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const p = payload[0].payload as typeof data[number];
          return (
            <div className="bg-white border border-gray-200 rounded-lg shadow px-2.5 py-1.5 text-xs">
              <p className="font-semibold">Serie {p.n}: {p.score}/10</p>
              {p.ma !== null && <p className="text-gray-500">Media ultime {WINDOW}: {f0(p.ma * 10)}%</p>}
              {ind.errors[p.i] && <p className="text-amber-800">{Object.entries(ind.errors[p.i]!).map(([t, n]) => `${ERROR_META[t as ErrorType].label} ${n}`).join(' · ')}</p>}
            </div>
          );
        }} />
    </ComposedChart>
  );
};

const Legend: React.FC<{ ind: ModuleIndicators }> = ({ ind }) => (
  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500 mt-1">
    <span><i className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: C.perfect }} />10/10</span>
    <span><i className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: C.good }} />sopra soglia</span>
    <span><i className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: C.mid }} />sotto soglia</span>
    <span><i className="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: C.neg }} />negativa (≤ {NEGATIVE_MAX})</span>
    <span><i className="inline-block w-3 h-0.5 mr-1 align-middle" style={{ background: C.avg }} />media ultime {WINDOW} serie</span>
    <span><i className="inline-block w-3 mr-1 align-middle border-t-2 border-dotted" style={{ borderColor: C.avg }} />media del test {f1(ind.precision)}%</span>
    <span><i className="inline-block w-3 mr-1 align-middle border-t-2 border-dashed border-gray-400" />soglia {ind.threshold}</span>
  </div>
);

// ─── Indicator cards ─────────────────────────────────────────────────────────

interface Tile { key: string; name: string; value: string; unit?: string; note: string; delta?: number | null; deltaUnit?: string; weak?: boolean }

function tiles(ind: ModuleIndicators, prev?: ModuleIndicators | null): Tile[] {
  const d = (a: number | null | undefined, b: number | null | undefined) => (prev && a !== null && a !== undefined && b !== null && b !== undefined ? a - b : null);
  return [
    { key: 'p', name: 'Precisione', value: f1(ind.precision), unit: '%', note: `${ind.inTarget}/${ind.balls} palle · margine ± ${f0(ind.precisionMargin)} punti`, delta: d(ind.precision, prev?.precision) },
    { key: 'c', name: 'Costanza', value: f0(ind.consistency), unit: '/100', note: `scarto tra le serie ${f1(ind.sd)} palle`, delta: d(ind.consistency, prev?.consistency) },
    {
      key: 'pk', name: 'Picco', value: ind.peak ? f0(ind.peak.value) : '—', unit: ind.peak ? '%' : undefined,
      note: ind.peak ? `meglio su ${WINDOW} serie di fila (${span(ind.peak.start, WINDOW, ind.seriesNo)})` : `servono almeno ${WINDOW} serie`, delta: d(ind.peak?.value, prev?.peak?.value),
    },
    {
      key: 'g', name: 'Gap', value: ind.gap === null ? '—' : f0(ind.gap), unit: ind.gap === null ? undefined : 'punti',
      note: 'distanza tra la media e il picco', delta: d(ind.gap, prev?.gap),
    },
    {
      key: 'r', name: 'Recupero', value: ind.recovery === null ? '—' : f0(ind.recovery), unit: ind.recovery === null ? undefined : '%',
      note: ind.recovery === null ? 'nessuna serie negativa da recuperare'
        : `${ind.recovered} su ${ind.recoveryEvents} serie negative seguite da ${RECOVERY_MIN}+`,
      weak: ind.recovery !== null && ind.recoveryEvents < MIN_NEGATIVES_RELIABLE,
      delta: d(ind.recovery, prev?.recovery),
    },
    {
      key: 's', name: 'Stabilità', value: f0(ind.stability), unit: '%',
      note: `serie da ${ind.threshold} in su${ind.longestAbove ? ` · striscia più lunga ${ind.longestAbove.length}` : ''}`, delta: d(ind.stability, prev?.stability),
    },
  ];
}

/** Gap goes the other way: a smaller gap is better */
const deltaGood = (key: string, v: number) => (key === 'g' ? v < 0 : v > 0);

export const IndicatorGrid: React.FC<{ ind: ModuleIndicators; prev?: ModuleIndicators | null; prevDate?: string; compact?: boolean }> = ({ ind, prev, prevDate, compact }) => (
  <div className={`grid gap-2 ${compact ? 'grid-cols-2 min-[480px]:grid-cols-3 print:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'}`}>
    {tiles(ind, prev).map(t => (
      <div key={t.key} className="rounded-xl bg-chalk/60 px-3 py-2.5 break-inside-avoid">
        <p className="text-[11px] font-semibold text-gray-600">{t.name}</p>
        <p className="leading-tight">
          <span className="font-display font-extrabold text-xl">{t.value}</span>
          {t.unit && <span className="text-xs text-gray-500 ml-0.5">{t.unit}</span>}
          {t.delta !== null && t.delta !== undefined && Math.abs(t.delta) >= 0.5 && (
            <span className={`ml-1.5 text-[11px] font-semibold ${deltaGood(t.key, t.delta) ? 'text-ok-700' : 'text-amber-700'}`}
              title={prevDate ? `rispetto al test del ${prevDate}` : undefined}>
              {t.key === 'p' ? signed(t.delta) : signed0(t.delta)}
            </span>
          )}
        </p>
        <p className={`text-[11px] leading-snug mt-0.5 ${t.weak ? 'text-amber-700' : 'text-gray-500'}`}>
          {t.note}{t.weak ? ' · pochi casi, da leggere su più test' : ''}
        </p>
      </div>
    ))}
  </div>
);

// ─── Sequence facts (measured, no causes) ────────────────────────────────────

export function sequenceFacts(ind: ModuleIndicators): string[] {
  const out: string[] = [];
  const first = ind.scores.slice(0, Math.min(WINDOW, ind.n));
  out.push(`Inizio (prime ${first.length} serie): ${f0((first.reduce((a, b) => a + b, 0) / (first.length * 10)) * 100)}%.`);
  if (ind.peak) out.push(`Picco: ${f0(ind.peak.value)}% nelle ${span(ind.peak.start, WINDOW, ind.seriesNo)}.`);
  if (ind.low && ind.peak && ind.low.start !== ind.peak.start) out.push(`Tratto più basso: ${f0(ind.low.value)}% nelle ${span(ind.low.start, WINDOW, ind.seriesNo)}.`);
  if (ind.perfectRun && ind.perfectRun.length >= 2) out.push(`Serie perfette di fila: ${ind.perfectRun.length} (${span(ind.perfectRun.start, ind.perfectRun.length, ind.seriesNo)}).`);
  else out.push(`Serie perfette: ${ind.perfect}, mai due di fila.`);
  if (ind.negativeRun && ind.negativeRun.length >= 2) out.push(`Serie negative di fila: ${ind.negativeRun.length} (${span(ind.negativeRun.start, ind.negativeRun.length, ind.seriesNo)}).`);
  else out.push(`Serie negative (≤ ${NEGATIVE_MAX}): ${ind.negatives}${ind.negatives > 1 ? ', mai due di fila' : ''}.`);
  if (ind.firstHalf !== null && ind.secondHalf !== null) out.push(`Prima metà ${f0(ind.firstHalf)}%, seconda metà ${f0(ind.secondHalf)}%.`);
  if (ind.avgRebound !== null) out.push(`Dopo una serie negativa la serie successiva cambia in media di ${signed(ind.avgRebound)} palle.`);
  return out;
}

const Warnings: React.FC<{ ind: ModuleIndicators }> = ({ ind }) => (ind.lowData || ind.interrupted ? (
  <div className="text-[11px] text-amber-700 space-y-0.5">
    {ind.lowData && <p className="font-semibold">Solo {ind.n} serie: indicatori indicativi.</p>}
    {ind.interrupted && <p>Modulo interrotto: escluso dal confronto con gli altri test.</p>}
  </div>
) : null);

const Caveats: React.FC<{ ind: ModuleIndicators }> = ({ ind }) => (
  <div className="text-[11px] text-gray-500 space-y-0.5">
    <p>Dati misurati. Mostrano quando la precisione cambia, non il perché: stanchezza, tecnica o concentrazione restano da valutare in campo.</p>
    <p>Formule {FORMULA_VERSION} · serie negativa ≤ {NEGATIVE_MAX} · soglia di stabilità della categoria: {ind.threshold}.</p>
  </div>
);


// ─── Errors (phase 3) ────────────────────────────────────────────────────────

/** Where the missed balls went, when the coach split them at the end of the series */
export const ErrorsBlock: React.FC<{ session: TestSession; ind: ModuleIndicators; compact?: boolean }> = ({ session, ind, compact }) => {
  const e = moduleErrors(session, ind.module);
  if (!e) return compact ? null : (
    <p className="text-xs text-gray-500">Errori non indicati in questo test. Si possono segnare a fine serie, con i pulsanti sotto il punteggio.</p>
  );
  const dom = dominantError(e);
  const enough = e.assigned >= MIN_ASSIGNED_ERRORS && e.coverage >= MIN_COVERAGE;
  const top = (l: typeof e.byType) => (l[0] ? `${l[0].label.toLowerCase()} ${f0(l[0].share)}%` : '—');
  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        {e.byType.map(t => (
          <div key={t.type} className="flex items-center gap-2 text-sm">
            <span className="w-28 flex-shrink-0 font-semibold text-gray-700 truncate">{t.label}</span>
            <span className="flex-1 h-3 rounded-full bg-gray-100 overflow-hidden">
              <span className={`block h-full rounded-full ${dom?.type === t.type ? 'bg-amber-500' : 'bg-amber-300'}`} style={{ width: `${t.share}%` }} />
            </span>
            <span className="w-16 text-right text-xs text-gray-600 tabular-nums">{t.count} · {f0(t.share)}%</span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-gray-500">
        {e.assigned} {e.unit} mancate su {e.missed} indicate ({f0(e.coverage)}%), in {e.seriesWithErrors} serie.
        {!enough && ` Per trarre conclusioni servono almeno ${MIN_ASSIGNED_ERRORS} errori indicati e metà delle palle mancate.`}
      </p>
      {dom && <p className="text-sm text-gray-800"><strong>{dom.label}</strong> è l'errore più frequente: {f0(dom.share)}% degli errori indicati.</p>}
      {enough && e.halves && e.halves.first.length > 0 && e.halves.second.length > 0 && e.halves.first[0].type !== e.halves.second[0].type && (
        <p className="text-sm text-gray-800">L'errore principale cambia: prima metà {top(e.halves.first)}, seconda metà {top(e.halves.second)}.</p>
      )}
    </div>
  );
};

const TestInfo: React.FC<{ session: TestSession; ind: ModuleIndicators }> = ({ session, ind }) => {
  const own = session.series.filter(s => s.testType === ind.module);
  const t = recordedMinutes(own);
  const c = conditionsText(session.conditions);
  if (!t && !c) return null;
  return (
    <p className="text-[11px] text-gray-500">
      {[t && t.minutes >= 1 ? `durata registrata ${f0(t.minutes)} min (${t.withTime} serie con orario)` : null, c ? `condizioni: ${c}` : null].filter(Boolean).join(' · ')}
    </p>
  );
};

// ─── Screen panel ────────────────────────────────────────────────────────────

export const GtAnalysisPanel: React.FC<{ session: TestSession; settings: AppSettings }> = ({ session, settings }) => {
  const { sessions } = useAppData();
  const navigate = useNavigate();
  const list = useMemo(() => sessionIndicators(session, settings), [session, settings]);
  const [pick, setPick] = useState(0);
  const ind = list[Math.min(pick, list.length - 1)];
  const prev = useMemo(
    () => (ind ? previousComparable(session, ind.module, sessions.filter(s => s.playerId === session.playerId), settings) : null),
    [ind, session, sessions, settings],
  );

  if (!ind) return <p className="text-sm text-gray-500 text-center py-6">Nessuna serie inserita.</p>;

  return (
    <div className="space-y-4">
      {list.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {list.map((m, i) => (
            <button key={m.module} type="button" onClick={() => setPick(i)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${i === pick ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700 border-gray-200'}`}>
              {m.label}
            </button>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-black/[0.06] p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="font-display font-bold text-lg leading-tight">{ind.label}</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {ind.n} serie · {prev ? `variazioni rispetto al test confrontabile del ${dateShort(prev.session.date)}` : 'nessun test precedente confrontabile (stesso colpo, direzione, zone e categoria)'}
          </p>
        </div>
        <IndicatorGrid ind={ind} prev={prev?.ind} prevDate={prev ? dateShort(prev.session.date) : undefined} />
        <TestInfo session={session} ind={ind} />
      </div>

      <div className="bg-white rounded-2xl border border-black/[0.06] p-4 sm:p-5">
        <h3 className="font-display font-bold text-lg leading-tight">Andamento del test</h3>
        <p className="text-xs text-gray-500 mt-0.5 mb-2">Ogni barra è una serie. Tocca una barra per il dettaglio.</p>
        <Fit printWidth={640} className="w-full">{w => <GtTimeline ind={ind} width={w} />}</Fit>
        <Legend ind={ind} />
        <ul className="mt-3 space-y-1 text-sm text-gray-800">
          {sequenceFacts(ind).map(t => <li key={t} className="pl-3 relative before:content-[''] before:absolute before:left-0 before:top-[0.55em] before:w-1.5 before:h-1.5 before:rounded-full before:bg-brand-500">{t}</li>)}
        </ul>
      </div>

      <div className="bg-white rounded-2xl border border-black/[0.06] p-4 sm:p-5">
        <h3 className="font-display font-bold text-lg leading-tight mb-2">Dove finiscono gli errori</h3>
        <ErrorsBlock session={session} ind={ind} />
      </div>

      <button type="button" onClick={() => navigate(`/results/${session.id}/coach`)}
        className="w-full rounded-2xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-3.5 text-left">
        <span className="block font-bold">Report del maestro</span>
        <span className="block text-xs text-white/80">Punti di forza, criticità, priorità, esercizi e obiettivi · vista maestro e giocatore</span>
      </button>

      <Warnings ind={ind} />
      <Caveats ind={ind} />
    </div>
  );
};

// ─── PDF section ─────────────────────────────────────────────────────────────

/** "Analisi GT" block of the test report: one compact panel per module */
export const GtReportSection: React.FC<{ session: TestSession; settings: AppSettings }> = ({ session, settings }) => {
  const { sessions } = useAppData();
  const list = useMemo(() => sessionIndicators(session, settings), [session, settings]);
  const own = useMemo(() => sessions.filter(s => s.playerId === session.playerId), [sessions, session.playerId]);
  if (list.length === 0) return null;
  return (
    <div className="space-y-5">
      {list.map(ind => {
        const prev = previousComparable(session, ind.module, own, settings);
        return (
          <div key={ind.module} className="space-y-2 break-inside-avoid">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-display font-bold text-base">{ind.label}</p>
              <p className="text-[11px] text-gray-500">{prev ? `variazioni rispetto al ${dateShort(prev.session.date)}` : 'primo test confrontabile'}</p>
            </div>
            <IndicatorGrid ind={ind} prev={prev?.ind} prevDate={prev ? dateShort(prev.session.date) : undefined} compact />
            <Fit printWidth={660} className="w-full">{w => <GtTimeline ind={ind} width={w} height={170} />}</Fit>
            <Legend ind={ind} />
            <ul className="text-xs text-gray-700 space-y-0.5">
              {sequenceFacts(ind).map(t => <li key={t}>· {t}</li>)}
            </ul>
            {moduleErrors(session, ind.module) && (
              <div className="pt-1">
                <p className="text-sm font-semibold mb-1">Dove finiscono gli errori</p>
                <ErrorsBlock session={session} ind={ind} compact />
              </div>
            )}
            <TestInfo session={session} ind={ind} />
            <Warnings ind={ind} />
          </div>
        );
      })}
      <Caveats ind={list[0]} />
    </div>
  );
};
