import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { TestSession, TestType } from '../types';
import { can, getCredentials } from '../lib/auth';
import { proposePlan } from '../lib/intelligence/training';
import { useAppData } from '../contexts/AppDataContext';
import { CATEGORY_TARGETS } from '../lib/protocol';
import { coachReport, type ModuleCoach } from '../lib/intelligence/coach';
import { BrandLockup } from '../components/brand/BrandLockup';
import { Fit, REPORT_PRINT_CSS } from '../components/report/ReportBlocks';
import { GtTimeline } from '../components/intelligence/GtAnalysis';

type View = 'maestro' | 'giocatore';

const dateIt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
};
const f0 = (v: number) => Math.round(v).toLocaleString('it-IT');

/** The four levels of the report, each with its own colour so they never get mixed up */
const LEVEL = {
  misurato: { name: 'Dati misurati', tag: 'bg-gray-100 text-gray-700', bar: 'border-gray-300' },
  interpretazione: { name: 'Interpretazione statistica', tag: 'bg-sky-50 text-sky-800', bar: 'border-sky-300' },
  ipotesi: { name: 'Ipotesi da verificare', tag: 'bg-violet-50 text-violet-800', bar: 'border-violet-300' },
  raccomandazione: { name: 'Raccomandazioni', tag: 'bg-brand-50 text-brand-800', bar: 'border-brand-400' },
} as const;

const LevelBlock: React.FC<{ level: keyof typeof LEVEL; title?: string; note?: string; children: React.ReactNode }> = ({ level, title, note, children }) => (
  <div className={`border-l-4 ${LEVEL[level].bar} pl-3 break-inside-avoid`}>
    <div className="flex flex-wrap items-center gap-2 mb-1">
      <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${LEVEL[level].tag}`}>{LEVEL[level].name}</span>
      {title && <span className="text-sm font-semibold text-ink">{title}</span>}
    </div>
    {note && <p className="text-[11px] text-gray-500 mb-1">{note}</p>}
    {children}
  </div>
);

const Bullets: React.FC<{ items: string[]; tone?: 'ok' | 'warn' | 'plain' }> = ({ items, tone = 'plain' }) => (
  <ul className="space-y-1 text-sm text-gray-800">
    {items.map(t => (
      <li key={t} className="pl-4 relative">
        <span aria-hidden className={`absolute left-0 top-[0.5em] w-2 h-2 rounded-full ${tone === 'ok' ? 'bg-ok-500' : tone === 'warn' ? 'bg-amber-500' : 'bg-gray-400'}`} />
        {t}
      </li>
    ))}
  </ul>
);

const GoalsTable: React.FC<{ m: ModuleCoach; player?: boolean }> = ({ m, player }) => (
  <table className="w-full text-sm mt-1">
    <thead>
      <tr className="text-left text-[11px] text-gray-500">
        <th className="font-semibold py-1 pr-2">Obiettivo</th>
        <th className="font-semibold py-1 pr-2">Prossimo test</th>
        <th className="font-semibold py-1">Oggi</th>
      </tr>
    </thead>
    <tbody>
      {m.goals.map(g => (
        <tr key={g.label} className="border-t border-gray-100">
          <td className="py-1.5 pr-2 font-semibold">{player ? g.playerLabel ?? g.label : g.label}</td>
          <td className="py-1.5 pr-2">{g.target}</td>
          <td className="py-1.5 text-gray-500">{g.now}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

const CoachModule: React.FC<{ m: ModuleCoach; plan?: React.ReactNode }> = ({ m, plan }) => (
  <section className="rounded-2xl border border-black/[0.08] p-4 space-y-4">
    <h2 className="font-display font-bold text-xl leading-tight">{m.ind.label}</h2>

    <LevelBlock level="misurato">
      <Bullets items={m.measured} />
      <Fit printWidth={640} className="w-full mt-2">{w => <GtTimeline ind={m.ind} width={w} height={160} />}</Fit>
    </LevelBlock>

    {m.strengths.length > 0 && (
      <LevelBlock level="misurato" title="Punti di forza osservati"><Bullets items={m.strengths.map(s => s.coach)} tone="ok" /></LevelBlock>
    )}
    {m.issues.length > 0 && (
      <LevelBlock level="misurato" title="Criticità statistiche"><Bullets items={m.issues.map(s => s.coach)} tone="warn" /></LevelBlock>
    )}

    <LevelBlock level="interpretazione" title="Confronti e affidabilità"><Bullets items={m.interpretations} /></LevelBlock>

    {m.hypotheses.length > 0 && (
      <LevelBlock level="ipotesi" note="Possibili cause, non misurate dall'app: da confermare o escludere in campo.">
        <Bullets items={m.hypotheses} />
      </LevelBlock>
    )}

    <LevelBlock level="raccomandazione" title="Priorità di allenamento">
      <ol className="space-y-2 text-sm">
        {m.priorities.map((p, i) => (
          <li key={p.id}>
            <p><span className="font-semibold">{i + 1}. {p.title}</span> <span className="text-gray-600">— {p.why}.</span></p>
            <div className="mt-1 rounded-xl bg-chalk/60 px-3 py-2">
              <p className="font-semibold text-ink">{m.drills[i].name}</p>
              <p className="text-gray-700">{m.drills[i].setup}</p>
              <p className="text-gray-700"><span className="font-semibold">Obiettivo:</span> {m.drills[i].goal}</p>
            </div>
          </li>
        ))}
      </ol>
      {m.errorFocus && (
        <div className="mt-3 text-sm">
          <p><span className="font-semibold">Focus sull'errore</span> <span className="text-gray-600">— {m.errorFocus.coach}</span></p>
          <div className="mt-1 rounded-xl bg-amber-50 px-3 py-2">
            <p className="font-semibold text-ink">{m.errorFocus.drill.name}</p>
            <p className="text-gray-700">{m.errorFocus.drill.setup}</p>
            <p className="text-gray-700"><span className="font-semibold">Obiettivo:</span> {m.errorFocus.drill.goal}</p>
          </div>
        </div>
      )}
      <p className="text-sm font-semibold text-ink mt-3">Obiettivi per il prossimo test</p>
      <GoalsTable m={m} />
    </LevelBlock>
    {plan}
  </section>
);

const PlayerModule: React.FC<{ m: ModuleCoach }> = ({ m }) => (
  <section className="rounded-2xl border border-black/[0.08] p-4 space-y-4 break-inside-avoid">
    <h2 className="font-display font-bold text-xl leading-tight">{m.ind.label}</h2>
    <div className="grid grid-cols-3 gap-2">
      {[
        { l: 'Nel bersaglio', v: `${f0(m.ind.precision)}%` },
        { l: 'Serie perfette', v: String(m.ind.perfect) },
        { l: 'Il tuo meglio', v: m.ind.peak ? `${f0(m.ind.peak.value)}%` : '—' },
      ].map(t => (
        <div key={t.l} className="rounded-xl bg-chalk/60 px-3 py-2">
          <p className="text-[11px] text-gray-600">{t.l}</p>
          <p className="font-display font-extrabold text-xl leading-tight">{t.v}</p>
        </div>
      ))}
    </div>
    <p className="text-xs text-gray-500 -mt-2">Obiettivo della tua categoria: {f0(m.target)}% · "Il tuo meglio" = le tue 5 serie di fila migliori.</p>
    {m.strengths.length > 0 && (
      <div><p className="text-sm font-bold text-ok-800 mb-1">Cosa hai fatto bene</p><Bullets items={m.strengths.map(s => s.player)} tone="ok" /></div>
    )}
    {m.issues.length > 0 && (
      <div><p className="text-sm font-bold text-amber-800 mb-1">Su cosa lavorare</p><Bullets items={m.issues.slice(0, 3).map(s => s.player)} tone="warn" /></div>
    )}
    <div>
      <p className="text-sm font-bold text-ink mb-1">Il prossimo passo</p>
      {m.priorities.map((p, i) => (
        <div key={p.id} className="rounded-xl bg-chalk/60 px-3 py-2 mb-1.5 text-sm">
          <p className="font-semibold">{p.playerTitle}: <span className="font-normal text-gray-700">{p.playerWhy}.</span></p>
          <p className="text-gray-700">Esercizio: {m.drills[i].player}</p>
        </div>
      ))}
    </div>
    {m.errorFocus && (
      <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm -mt-2">
        <p className="font-semibold">{m.errorFocus.player}</p>
        <p className="text-gray-700">Esercizio: {m.errorFocus.drill.player}</p>
      </div>
    )}
    <div>
      <p className="text-sm font-bold text-ink">Obiettivi per il prossimo test</p>
      <GoalsTable m={m} player />
    </div>
  </section>
);

/** Training plan of this module from this test: propose it, or open the one already made */
const PlanButton: React.FC<{ session: TestSession; module: TestType }> = ({ session, module }) => {
  const navigate = useNavigate();
  const { plans, drills, sessions, settings, upsertPlan } = useAppData();
  if (!can('createTest')) return null;
  const existing = plans.find(p => p.sessionId === session.id && p.module === module && p.status !== 'rifiutata');
  const propose = async () => {
    const p = proposePlan({ session, module, sessions, plans, drills, settings, by: getCredentials()?.username });
    if (!p) return;
    await upsertPlan(p);
    navigate(`/plans/${p.id}`);
  };
  return (
    <button type="button" onClick={existing ? () => navigate(`/plans/${existing.id}`) : propose}
      className={`no-print w-full rounded-xl px-4 py-3 text-left ${existing ? 'border-2 border-brand-600 text-brand-800' : 'bg-brand-600 text-white'}`}>
      <span className="block font-bold">{existing ? `Piano di allenamento (${existing.status})` : 'Proponi un piano di allenamento'}</span>
      <span className={`block text-xs ${existing ? 'text-brand-700' : 'text-white/80'}`}>
        {existing ? `${existing.drillName} · passo ${existing.level}` : 'Esercizio, variabili e obiettivo: lo approvi, lo modifichi o lo rifiuti'}
      </span>
    </button>
  );
};

/**
 * GT Intelligent Coach report: coach view (all four levels) or player view
 * (no hypotheses, no statistics jargon). Print → "Salva come PDF".
 */
export const CoachReportPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { getSession, getPlayer, sessions, settings } = useAppData();
  const session = id ? getSession(id) : undefined;
  const report = useMemo(() => (session ? coachReport(session, sessions, settings) : null), [session, sessions, settings]);
  const [view, setView] = useState<View>('maestro');
  const [notes, setNotes] = useState<string | null>(null);

  if (!session || !report) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-gray-500">
        <p>Test non trovato.</p>
        <button onClick={() => navigate('/')} className="text-brand-700 underline text-sm">Torna alla home</button>
      </div>
    );
  }
  const profile = getPlayer(session.playerId);
  const notesText = notes ?? (session.note ?? '');
  const isCoach = view === 'maestro';

  return (
    <div className="min-h-screen bg-neutral-200 print:bg-white">
      <style>{REPORT_PRINT_CSS}</style>

      <div className="no-print sticky top-0 z-10 bg-white border-b border-gray-200 shadow-sm">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <button onClick={() => navigate(`/results/${session.id}`)} className="text-gray-500 text-xl" aria-label="Indietro">←</button>
          <div className="flex-1 min-w-0">
            <p className="font-bold truncate">Report del maestro · {session.playerName}</p>
            <p className="text-[11px] text-gray-500">Stampa → "Salva come PDF"</p>
          </div>
          <button onClick={() => window.print()} className="bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold px-4 py-2 rounded-xl">
            Crea PDF
          </button>
        </div>
        <div className="max-w-3xl mx-auto px-4 pb-3 space-y-2">
          <div role="tablist" className="grid grid-cols-2 gap-1 bg-gray-100 rounded-xl p-1">
            {(['maestro', 'giocatore'] as View[]).map(v => (
              <button key={v} role="tab" aria-selected={view === v} type="button" onClick={() => setView(v)}
                className={`py-2 rounded-lg text-sm font-semibold ${view === v ? 'bg-white shadow text-ink' : 'text-gray-500'}`}>
                {v === 'maestro' ? 'Vista maestro' : 'Vista giocatore'}
              </button>
            ))}
          </div>
          <textarea value={notesText} onChange={e => setNotes(e.target.value)} rows={2}
            placeholder={isCoach ? 'Note del maestro (non vengono salvate)' : 'Un messaggio per il giocatore o la famiglia (non viene salvato)'}
            className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
        </div>
      </div>

      <div className="report-sheet mx-auto my-3 sm:my-6 bg-white shadow-xl w-full max-w-[210mm] p-4 sm:p-[10mm] print:p-0 text-ink space-y-4">
        <header className="bg-pitch text-white rounded-2xl px-5 py-4 flex items-center gap-4 break-inside-avoid">
          <BrandLockup size={56} />
          <div className="ml-auto text-right">
            <p className="font-display font-bold text-ball">{isCoach ? 'Report del maestro' : 'Il tuo report'}</p>
            <p className="text-sm text-chalk/80">{dateIt(session.date)}</p>
          </div>
        </header>

        <section className="break-inside-avoid">
          <h1 className="text-3xl font-display font-extrabold leading-tight">{session.playerName}</h1>
          <p className="text-sm text-gray-600 mt-1">
            {[CATEGORY_TARGETS[session.category].label, profile?.club, session.coach ? `Maestro ${session.coach}` : null].filter(Boolean).join(' · ')}
          </p>
        </section>

        <section className="rounded-2xl bg-chalk/60 p-4 break-inside-avoid">
          <p className="font-display font-bold text-lg mb-1">{isCoach ? 'Sintesi' : 'In breve'}</p>
          <Bullets items={isCoach ? report.summary : report.playerSummary} />
        </section>

        {report.modules.map(m => (isCoach
          ? <CoachModule key={m.ind.module} m={m} plan={<PlanButton session={session} module={m.ind.module} />} />
          : <PlayerModule key={m.ind.module} m={m} />))}

        {notesText.trim() && (
          <section className="rounded-2xl border border-black/[0.08] p-4 break-inside-avoid">
            <p className="font-display font-bold text-lg mb-1">{isCoach ? 'Note del maestro' : 'Dal tuo maestro'}</p>
            <p className="text-sm whitespace-pre-wrap">{notesText}</p>
          </section>
        )}

        <footer className="text-[11px] text-gray-500 space-y-0.5 break-inside-avoid">
          {isCoach ? (
            <>
              <p>Report generato con regole fisse a partire dalle serie registrate. I dati misurati sono separati dalle interpretazioni statistiche, dalle ipotesi (non misurate) e dalle raccomandazioni.</p>
              <p>Nessuna valutazione tecnica o biomeccanica: l'app non la misura. Versione {report.version}.</p>
            </>
          ) : (
            <p>Calcolato dalle palle messe nel bersaglio in ogni serie. Gladiators Training · {report.version}.</p>
          )}
        </footer>
      </div>
    </div>
  );
};
