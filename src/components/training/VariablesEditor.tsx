import React from 'react';
import type { DrillVariables } from '../../types';
import { VAR_LABELS } from '../../lib/intelligence/training';

const field = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-gray-50 disabled:text-gray-600';

const Num: React.FC<{ label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; onChange: (v: number) => void }> =
  ({ label, value, min, max, step = 1, unit, disabled, onChange }) => (
    <label className="block">
      <span className="block text-xs font-semibold text-gray-600 mb-1">{label}</span>
      <span className="flex items-center gap-1.5">
        <input type="number" inputMode="numeric" min={min} max={max} step={step} value={value} disabled={disabled}
          onChange={e => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, Math.round(n / step) * step)));
          }}
          className={field} />
        {unit && <span className="text-xs text-gray-500 flex-shrink-0">{unit}</span>}
      </span>
    </label>
  );

function Sel<K extends keyof typeof VAR_LABELS>({ label, k, value, disabled, onChange }: {
  label: string; k: K; value: string; disabled?: boolean; onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-gray-600 mb-1">{label}</span>
      <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)} className={field}>
        {Object.entries(VAR_LABELS[k]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

/** The ten variables of a drill or plan (coach can change all of them) */
export const VariablesEditor: React.FC<{ value: DrillVariables; onChange: (v: DrillVariables) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const set = <K extends keyof DrillVariables>(k: K, v: DrillVariables[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-2 gap-3">
      <Num label="Serie" value={value.series} min={1} max={40} disabled={disabled} onChange={v => set('series', v)} />
      <Num label="Colpi per serie" value={value.shotsPerSeries} min={1} max={30} disabled={disabled}
        onChange={v => onChange({ ...value, shotsPerSeries: v, minPerSeries: Math.min(value.minPerSeries, v) })} />
      <Num label="Minimo per serie" value={value.minPerSeries} min={0} max={value.shotsPerSeries} unit={`/${value.shotsPerSeries}`} disabled={disabled} onChange={v => set('minPerSeries', v)} />
      <Num label="Recupero" value={value.recoverySec} min={0} max={300} step={5} unit="s" disabled={disabled} onChange={v => set('recoverySec', v)} />
      <Sel label="Bersaglio" k="target" value={value.target} disabled={disabled} onChange={v => set('target', v as DrillVariables['target'])} />
      <Sel label="Profondità" k="depth" value={value.depth} disabled={disabled} onChange={v => set('depth', v as DrillVariables['depth'])} />
      <Sel label="Ritmo di alimentazione" k="feedPace" value={value.feedPace} disabled={disabled} onChange={v => set('feedPace', v as DrillVariables['feedPace'])} />
      <Sel label="Spostamento" k="movement" value={value.movement} disabled={disabled} onChange={v => set('movement', v as DrillVariables['movement'])} />
      <div className="col-span-2">
        <Sel label="Pressione di punteggio" k="pressure" value={value.pressure} disabled={disabled} onChange={v => set('pressure', v as DrillVariables['pressure'])} />
      </div>
    </div>
  );
};
