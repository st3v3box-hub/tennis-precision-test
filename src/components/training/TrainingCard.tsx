import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData } from '../../contexts/AppDataContext';
import { Card } from '../ui/Card';
import { LEVELS, evaluatePlan, variablesText } from '../../lib/intelligence/training';
import type { TrainingPlan } from '../../types';

const dShort = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric' });
};

/** Training plans of a player: to approve, in progress (with the check of the goal), history */
export const TrainingCard: React.FC<{ playerId: string }> = ({ playerId }) => {
  const navigate = useNavigate();
  const { plans, sessions, settings } = useAppData();
  const [showOld, setShowOld] = useState(false);

  const rows = useMemo(() => {
    const own = plans.filter(p => p.playerId === playerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const continued = new Set(own.map(p => p.previousPlanId).filter(Boolean));
    return own.map(p => ({ p, out: evaluatePlan(p, sessions, settings), continued: continued.has(p.id) }));
  }, [plans, sessions, settings, playerId]);

  const toApprove = rows.filter(r => r.p.status === 'proposta');
  const active = rows.filter(r => r.p.status === 'approvata' && !r.continued);
  const old = rows.filter(r => r.p.status === 'rifiutata' || (r.p.status === 'approvata' && r.continued));

  const Row: React.FC<{ p: TrainingPlan; status: React.ReactNode }> = ({ p, status }) => (
    <button type="button" onClick={() => navigate(`/plans/${p.id}`)}
      className="w-full text-left rounded-xl border border-gray-100 bg-gray-50 hover:bg-brand-50 px-3 py-2.5">
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-semibold text-sm text-ink truncate">{p.moduleLabel}</span>
        <span className="text-[11px] text-gray-500 flex-shrink-0">passo {p.level} · {LEVELS[p.level].name.toLowerCase()}</span>
      </span>
      <span className="block text-xs text-gray-600 truncate">{p.drillName} · {variablesText(p.variables)}</span>
      <span className="block text-xs mt-0.5">{status}</span>
    </button>
  );

  return (
    <Card title="Allenamento" subtitle="Piani proposti dopo i test: il maestro li approva, modifica o rifiuta">
      <div className="space-y-3">
        {rows.length === 0 && (
          <p className="text-sm text-gray-500">Nessun piano. Si propone dal <strong>Report del maestro</strong> di un test.</p>
        )}
        {toApprove.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-amber-800">Da approvare</p>
            {toApprove.map(({ p }) => <Row key={p.id} p={p} status={<span className="text-amber-800">Proposta del {dShort(p.createdAt)}</span>} />)}
          </div>
        )}
        {active.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-ok-800">In corso</p>
            {active.map(({ p, out }) => (
              <Row key={p.id} p={p} status={
                !out ? <span className="text-gray-500">Obiettivo {Math.round(p.goal.precision)}%: in attesa del prossimo test</span>
                  : out.met ? <span className="text-ok-700 font-semibold">Obiettivo raggiunto il {dShort(out.session.date)} ✓ · proponi il passo successivo</span>
                    : <span className="text-amber-800">Test del {dShort(out.session.date)}: obiettivo non ancora raggiunto</span>
              } />
            ))}
          </div>
        )}
        {old.length > 0 && (
          <div>
            <button type="button" onClick={() => setShowOld(o => !o)} className="text-xs font-semibold text-gray-500 underline">
              {showOld ? 'Nascondi lo storico' : `Storico (${old.length})`}
            </button>
            {showOld && (
              <div className="space-y-1.5 mt-1.5">
                {old.map(({ p, out }) => (
                  <Row key={p.id} p={p} status={<span className="text-gray-500">
                    {p.status === 'rifiutata' ? 'Rifiutato' : out?.met ? 'Obiettivo raggiunto' : 'Superato da un nuovo piano'}
                  </span>} />
                ))}
              </div>
            )}
          </div>
        )}
        <button type="button" onClick={() => navigate('/drills')} className="text-sm text-brand-700 underline">Libreria esercizi</button>
      </div>
    </Card>
  );
};
