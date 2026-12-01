import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData } from '../contexts/AppDataContext';
import { can, getCredentials } from '../lib/auth';
import type { Drill, DrillFocus, TestType } from '../types';
import { BUILTIN_DRILLS, FOCUS_LABEL, variablesText } from '../lib/intelligence/training';
import { MODULE_LABELS } from '../lib/protocol';
import { VariablesEditor } from '../components/training/VariablesEditor';

const field = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-brand-500';

const newDrill = (): Drill => ({
  id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  name: '', module: 'tutti', focus: 'continuita', setup: '',
  variables: { ...BUILTIN_DRILLS[0].variables },
});

const DrillRow: React.FC<{ d: Drill; onEdit?: () => void }> = ({ d, onEdit }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-gray-100 last:border-0 py-2.5">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full text-left flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block font-semibold text-sm text-ink">{d.name}</span>
          <span className="block text-xs text-gray-500">{FOCUS_LABEL[d.focus]} · {d.module === 'tutti' ? 'tutti i colpi' : MODULE_LABELS[d.module]}</span>
        </span>
        <span className="text-gray-400 text-sm" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="mt-2 text-sm text-gray-700 space-y-1">
          <p>{d.setup}</p>
          <p className="text-xs text-gray-500">{variablesText(d.variables)}</p>
          {onEdit && <button type="button" onClick={onEdit} className="text-sm font-semibold text-brand-700 underline">Modifica</button>}
        </div>
      )}
    </div>
  );
};

/** Drill library: built-in drills plus the academy's own (used first by the plans) */
export const DrillsPage: React.FC = () => {
  const navigate = useNavigate();
  const { drills, upsertDrill, deleteDrill } = useAppData();
  const editor = can('createTest');
  const [edit, setEdit] = useState<Drill | null>(null);
  const [err, setErr] = useState('');
  const mine = useMemo(() => [...drills].sort((a, b) => a.name.localeCompare(b.name)), [drills]);

  const save = async () => {
    if (!edit) return;
    if (!edit.name.trim() || !edit.setup.trim()) { setErr('Nome e descrizione sono obbligatori.'); return; }
    const who = getCredentials()?.username;
    await upsertDrill({ ...edit, name: edit.name.trim(), setup: edit.setup.trim(), createdAt: edit.createdAt ?? new Date().toISOString(), ...(who && !edit.createdBy ? { createdBy: who } : {}) });
    setEdit(null); setErr('');
  };

  const modules = Object.keys(MODULE_LABELS) as TestType[];

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <div className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-10 shadow-sm flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-gray-500 text-xl" aria-label="Indietro">←</button>
        <h1 className="text-lg font-bold">Libreria esercizi</h1>
      </div>
      <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
        <p className="text-sm text-gray-600">
          I piani di allenamento scelgono prima gli esercizi Gladiators Training (quelli aggiunti qui), poi quelli di base.
          Ogni esercizio lavora su una priorità o su un tipo di errore.
        </p>

        {edit ? (
          <section className="bg-white rounded-2xl border-2 border-brand-300 p-4 space-y-3">
            <h2 className="font-display font-bold text-lg">{drills.some(d => d.id === edit.id) ? 'Modifica esercizio' : 'Nuovo esercizio'}</h2>
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Nome</span>
              <input value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} className={field} placeholder="Es. Rovescio a 3 bersagli" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-semibold text-gray-600 mb-1">Colpo</span>
                <select value={edit.module} onChange={e => setEdit({ ...edit, module: e.target.value as Drill['module'] })} className={field}>
                  <option value="tutti">Tutti i colpi</option>
                  {modules.map(m => <option key={m} value={m}>{MODULE_LABELS[m]}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="block text-xs font-semibold text-gray-600 mb-1">Lavora su</span>
                <select value={edit.focus} onChange={e => setEdit({ ...edit, focus: e.target.value as DrillFocus })} className={field}>
                  {(Object.keys(FOCUS_LABEL) as DrillFocus[]).map(f => <option key={f} value={f}>{FOCUS_LABEL[f]}</option>)}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Descrizione</span>
              <textarea value={edit.setup} rows={3} onChange={e => setEdit({ ...edit, setup: e.target.value })} className={field}
                placeholder="Come si svolge, dove si mettono i riferimenti, cosa conta…" />
            </label>
            <p className="text-xs text-gray-500">Valori di partenza: il piano li adatta al passo del giocatore (ritmo, spostamento, pressione, minimo).</p>
            <VariablesEditor value={edit.variables} onChange={v => setEdit({ ...edit, variables: v })} />
            {err && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setEdit(null); setErr(''); }} className="rounded-xl border-2 border-gray-300 font-bold py-3">Annulla</button>
              <button type="button" onClick={save} className="rounded-xl bg-brand-600 text-white font-bold py-3">Salva</button>
            </div>
            {drills.some(d => d.id === edit.id) && (
              <button type="button" onClick={async () => { await deleteDrill(edit.id); setEdit(null); }} className="w-full text-sm text-red-600 py-1">Elimina esercizio</button>
            )}
          </section>
        ) : editor && (
          <button type="button" onClick={() => setEdit(newDrill())} className="w-full rounded-2xl bg-brand-600 text-white font-bold py-3.5">+ Aggiungi un esercizio</button>
        )}

        <section className="bg-white rounded-2xl border border-black/[0.06] p-4">
          <h2 className="font-display font-bold text-lg mb-1">Esercizi Gladiators Training ({mine.length})</h2>
          {mine.length === 0
            ? <p className="text-sm text-gray-500">Ancora nessuno. Aggiungi gli esercizi del metodo: verranno proposti prima di quelli di base.</p>
            : mine.map(d => <DrillRow key={d.id} d={d} onEdit={editor ? () => setEdit(d) : undefined} />)}
        </section>

        <section className="bg-white rounded-2xl border border-black/[0.06] p-4">
          <h2 className="font-display font-bold text-lg mb-1">Esercizi di base ({BUILTIN_DRILLS.length})</h2>
          {BUILTIN_DRILLS.map(d => <DrillRow key={d.id} d={d} onEdit={editor ? () => setEdit({ ...d, id: newDrill().id, builtin: false, name: `${d.name} (GT)` }) : undefined} />)}
          <p className="text-[11px] text-gray-500 mt-2">"Modifica" su un esercizio di base ne crea una copia Gladiators Training da adattare.</p>
        </section>
      </div>
    </div>
  );
};
