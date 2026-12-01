import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAppData } from '../contexts/AppDataContext';
import { can, getCredentials } from '../lib/auth';
import type { Drill, PlanGoal, TrainingPlan } from '../types';
import {
  BUILTIN_DRILLS, FOCUS_LABEL, LEVELS, evaluatePlan, proposePlan, variablesText, type Level,
} from '../lib/intelligence/training';
import { ERROR_META } from '../lib/intelligence/errors';
import { VariablesEditor } from '../components/training/VariablesEditor';

const dateIt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
};

const STATUS = {
  proposta: { text: 'Proposta: da approvare', cls: 'bg-amber-100 text-amber-900' },
  approvata: { text: 'Approvata', cls: 'bg-ok-100 text-ok-800' },
  rifiutata: { text: 'Rifiutata', cls: 'bg-gray-200 text-gray-700' },
} as const;

const field = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-gray-50 disabled:text-gray-600';

const LevelSteps: React.FC<{ level: Level; onChange?: (l: Level) => void }> = ({ level, onChange }) => (
  <div className="grid grid-cols-4 gap-1">
    {([1, 2, 3, 4] as Level[]).map(l => (
      <button key={l} type="button" disabled={!onChange} onClick={() => onChange?.(l)} aria-pressed={l === level}
        className={`rounded-lg px-1.5 py-2 text-center border-2 ${l === level ? 'bg-brand-600 border-brand-600 text-white' : l < level ? 'bg-brand-50 border-brand-100 text-brand-800' : 'bg-white border-gray-200 text-gray-500'}`}>
        <span className="block text-[11px] font-bold">Passo {l}</span>
        <span className="block text-[11px] leading-tight">{LEVELS[l].name}</span>
      </button>
    ))}
  </div>
);

/** Plan of one module: the coach approves, edits or rejects; once approved, the next comparable test checks the goal */
export const PlanPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { plans, drills, sessions, settings, upsertPlan, deletePlan } = useAppData();
  const stored = plans.find(p => p.id === id);
  const [draft, setDraft] = useState<TrainingPlan | null>(stored ?? null);
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editor = can('createTest');

  useEffect(() => { if (stored && !dirty) setDraft(stored); }, [stored, dirty]);

  const library: Drill[] = useMemo(() => {
    if (!draft) return [];
    return [...drills, ...BUILTIN_DRILLS].filter(d => d.module === 'tutti' || d.module === draft.module);
  }, [drills, draft]);

  const outcome = useMemo(() => (stored ? evaluatePlan(stored, sessions, settings) : null), [stored, sessions, settings]);
  const nextExisting = useMemo(() => (stored ? plans.find(p => p.previousPlanId === stored.id && p.status !== 'rifiutata') : undefined), [plans, stored]);

  if (!draft) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-gray-500">
        <p>Piano non trovato.</p>
        <button onClick={() => navigate('/')} className="text-brand-700 underline text-sm">Torna alla home</button>
      </div>
    );
  }

  const editable = editor && draft.status === 'proposta';
  const change = (patch: Partial<TrainingPlan>) => { setDraft({ ...draft, ...patch }); setDirty(true); };
  const changeGoal = (patch: Partial<PlanGoal>) => change({ goal: { ...draft.goal, ...patch } });
  const who = getCredentials()?.username;

  const save = async (status?: TrainingPlan['status']) => {
    const next: TrainingPlan = {
      ...draft,
      ...(status ? { status, decidedAt: new Date().toISOString(), ...(who ? { decidedBy: who } : {}) } : {}),
    };
    await upsertPlan(next);
    setDirty(false);
  };

  const proposeNext = async () => {
    if (!outcome) return;
    const p = proposePlan({ session: outcome.session, module: draft.module, sessions, plans, drills, settings, by: who });
    if (!p) return;
    await upsertPlan(p);
    navigate(`/plans/${p.id}`);
  };

  const chooseDrill = (drillId: string) => {
    const d = library.find(x => x.id === drillId);
    if (d) change({ drillId: d.id, drillName: d.name, setup: d.setup });
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <div className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-10 shadow-sm flex items-center gap-3 print:hidden">
        <button onClick={() => navigate(-1)} className="text-gray-500 text-xl" aria-label="Indietro">←</button>
        <div className="flex-1 min-w-0">
          <p className="font-bold truncate">Piano di allenamento · {draft.playerName}</p>
          <p className="text-[11px] text-gray-500 truncate">{draft.moduleLabel}</p>
        </div>
        <button onClick={() => window.print()} className="text-sm font-semibold text-brand-700 px-2">PDF</button>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
        <section className="bg-white rounded-2xl border border-black/[0.06] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display font-extrabold text-2xl leading-tight">{draft.moduleLabel}</h1>
            <span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${STATUS[draft.status].cls}`}>{STATUS[draft.status].text}</span>
          </div>
          <p className="text-sm text-gray-600">
            {draft.playerName} · dal test del{' '}
            <button type="button" onClick={() => navigate(`/results/${draft.sessionId}`)} className="underline text-brand-700">{dateIt(draft.sessionDate)}</button>
            {draft.decidedAt && draft.status !== 'proposta' ? ` · ${draft.status === 'approvata' ? 'approvato' : 'rifiutato'} il ${dateIt(draft.decidedAt)}${draft.decidedBy ? ` da ${draft.decidedBy}` : ''}` : ''}
          </p>
          <LevelSteps level={draft.level} onChange={editable ? l => change({ level: l }) : undefined} />
          <p className="text-xs text-gray-500">{LEVELS[draft.level].hint}. Prima si stabilizza, poi si aumenta la difficoltà.</p>
          <p className="text-sm text-gray-800 bg-chalk/60 rounded-xl px-3 py-2">{draft.reason}</p>
        </section>

        <section className="bg-white rounded-2xl border border-black/[0.06] p-4 space-y-3">
          <h2 className="font-display font-bold text-lg">Esercizio</h2>
          {editable ? (
            <select value={draft.drillId} onChange={e => chooseDrill(e.target.value)} className={field} aria-label="Esercizio">
              {library.map(d => (
                <option key={d.id} value={d.id}>{d.name} — {FOCUS_LABEL[d.focus]}{d.builtin ? '' : ' (GT)'}</option>
              ))}
            </select>
          ) : <p className="font-semibold">{draft.drillName}</p>}
          <textarea value={draft.setup} disabled={!editable} rows={3} onChange={e => change({ setup: e.target.value })} className={field} aria-label="Descrizione" />
          <p className="text-xs text-gray-500">Direzione e zone come nel test: {draft.moduleLabel.toLowerCase()}.</p>
          <VariablesEditor value={draft.variables} onChange={v => change({ variables: v })} disabled={!editable} />
          {editor && (
            <button type="button" onClick={() => navigate('/drills')} className="text-sm text-brand-700 underline print:hidden">Libreria esercizi</button>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-black/[0.06] p-4 space-y-3">
          <h2 className="font-display font-bold text-lg">Obiettivo per il prossimo test</h2>
          <p className="text-xs text-gray-500">Si verifica da solo al primo test confrontabile dopo l'approvazione (stesso colpo, direzione, zone e categoria).</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Precisione minima</span>
              <span className="flex items-center gap-1.5">
                <input type="number" inputMode="numeric" min={0} max={100} step={5} value={draft.goal.precision} disabled={!editable}
                  onChange={e => changeGoal({ precision: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className={field} />
                <span className="text-xs text-gray-500">%</span>
              </span>
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Serie negative, massimo</span>
              <input type="number" inputMode="numeric" min={0} max={40} placeholder="—" value={draft.goal.negativesMax ?? ''} disabled={!editable}
                onChange={e => changeGoal({ negativesMax: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} className={field} />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Stabilità minima</span>
              <span className="flex items-center gap-1.5">
                <input type="number" inputMode="numeric" min={0} max={100} step={5} placeholder="—" value={draft.goal.stabilityMin ?? ''} disabled={!editable}
                  onChange={e => changeGoal({ stabilityMin: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className={field} />
                <span className="text-xs text-gray-500">%</span>
              </span>
            </label>
            {draft.goal.errorType && (
              <label className="block">
                <span className="block text-xs font-semibold text-gray-600 mb-1">Errori {ERROR_META[draft.goal.errorType].label.toLowerCase()} per serie</span>
                <input type="number" inputMode="numeric" min={0} max={10} value={draft.goal.errorPerSeriesMax ?? 1} disabled={!editable}
                  onChange={e => changeGoal({ errorPerSeriesMax: Math.max(0, Number(e.target.value) || 0) })} className={field} />
              </label>
            )}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-black/[0.06] p-4 space-y-2">
          <h2 className="font-display font-bold text-lg">Note del maestro</h2>
          <textarea value={draft.coachNote ?? ''} disabled={!editor} rows={2} placeholder="Facoltative"
            onChange={e => change({ coachNote: e.target.value })} className={field} />
        </section>

        {draft.status === 'approvata' && (
          <section className="bg-white rounded-2xl border border-black/[0.06] p-4 space-y-2">
            <h2 className="font-display font-bold text-lg">Verifica</h2>
            {!outcome ? (
              <p className="text-sm text-gray-600">In attesa del prossimo test confrontabile.</p>
            ) : (
              <>
                <p className={`text-sm font-semibold ${outcome.met ? 'text-ok-700' : outcome.met === false ? 'text-amber-800' : 'text-gray-600'}`}>
                  Test del {dateIt(outcome.session.date)}: {outcome.met ? 'obiettivo raggiunto ✓' : outcome.met === false ? 'obiettivo non ancora raggiunto' : 'non verificabile'}
                </p>
                <table className="w-full text-sm">
                  <tbody>
                    {outcome.checks.map(c => (
                      <tr key={c.label} className="border-t border-gray-100">
                        <td className="py-1.5 pr-2 font-semibold">{c.label}</td>
                        <td className="py-1.5 pr-2 text-gray-600">{c.target}</td>
                        <td className={`py-1.5 text-right ${c.ok ? 'text-ok-700' : c.ok === false ? 'text-amber-800' : 'text-gray-500'}`}>{c.actual} {c.ok ? '✓' : c.ok === false ? '✗' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {editor && (nextExisting ? (
                  <button type="button" onClick={() => navigate(`/plans/${nextExisting.id}`)} className="w-full rounded-xl border-2 border-brand-600 text-brand-700 font-bold py-3 print:hidden">Apri il passo successivo</button>
                ) : (
                  <button type="button" onClick={proposeNext} className="w-full rounded-xl bg-brand-600 text-white font-bold py-3 print:hidden">Proponi il passo successivo</button>
                ))}
              </>
            )}
          </section>
        )}

        {editor && (
          <div className="space-y-2 print:hidden">
            {draft.status === 'proposta' && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => save('rifiutata')} className="rounded-xl border-2 border-gray-300 text-gray-700 font-bold py-3">Rifiuta</button>
                <button type="button" onClick={() => save('approvata')} className="rounded-xl bg-brand-600 text-white font-bold py-3">Approva</button>
              </div>
            )}
            {dirty && (
              <button type="button" onClick={() => save()} className="w-full rounded-xl border-2 border-brand-600 text-brand-700 font-bold py-3">Salva le modifiche</button>
            )}
            {draft.status !== 'proposta' && (
              <button type="button" onClick={() => { change({ status: 'proposta' }); }} className="w-full text-sm text-gray-500 underline py-1">
                Riporta a proposta per modificarlo
              </button>
            )}
            {confirmDelete ? (
              <div className="flex gap-2">
                <button type="button" onClick={async () => { await deletePlan(draft.id); navigate(-1); }} className="flex-1 rounded-xl bg-red-600 text-white font-bold py-2.5">Elimina il piano</button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="px-4 rounded-xl border border-gray-300">Annulla</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="w-full text-sm text-red-600 py-1">Elimina</button>
            )}
          </div>
        )}

        <p className="text-[11px] text-gray-500">Riepilogo: {variablesText(draft.variables)}.</p>
      </div>
    </div>
  );
};
