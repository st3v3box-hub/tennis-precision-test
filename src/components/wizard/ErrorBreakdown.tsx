import React from 'react';
import type { ErrorType, SeriesResult } from '../../types';
import { ERROR_META, MODULE_ERRORS, addError, removeError, unassigned, missedUnits } from '../../lib/intelligence/errors';
import { isPairModule } from '../../lib/protocol';

/**
 * Optional split of the missed balls, at the end of the series.
 * Tap a type = +1; the small "−" removes one. Nothing is required.
 */
export const ErrorBreakdown: React.FC<{ series: SeriesResult; onChange: (s: SeriesResult) => void }> = ({ series, onChange }) => {
  const missed = missedUnits(series);
  if (missed === 0) return null;
  const left = unassigned(series);
  const unit = isPairModule(series.testType) ? (left === 1 ? 'coppia' : 'coppie') : (left === 1 ? 'palla' : 'palle');
  const types = MODULE_ERRORS[series.testType];

  return (
    <div className="mt-3 pt-3 border-t border-brand-200/70">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs font-semibold text-gray-700">Dove sono finite? <span className="font-normal text-gray-500">(facoltativo)</span></p>
        <p className={`text-xs font-semibold whitespace-nowrap ${left === 0 ? 'text-ok-700' : 'text-gray-500'}`}>
          {left === 0 ? 'Tutte ✓' : `${left} ${unit} da assegnare`}
        </p>
      </div>
      <div className={`grid gap-1.5 ${types.length === 3 ? 'grid-cols-3' : types.length >= 5 ? 'grid-cols-2 min-[440px]:grid-cols-3' : 'grid-cols-2'}`}>
        {types.map((t: ErrorType) => {
          const n = series.errors?.[t] ?? 0;
          return (
            <div key={t} className={`flex rounded-lg border-2 overflow-hidden ${n > 0 ? 'border-amber-500 bg-amber-50' : 'border-gray-200 bg-white'}`}>
              <button type="button" onClick={() => onChange(addError(series, t))} disabled={left === 0}
                aria-label={`${ERROR_META[t].label}: aggiungi un errore`}
                className="flex-1 min-w-0 flex items-center justify-between gap-1 px-2.5 py-2.5 text-left disabled:cursor-not-allowed">
                <span className={`text-sm font-semibold truncate ${n > 0 ? 'text-amber-900' : left === 0 ? 'text-gray-400' : 'text-gray-700'}`}>{ERROR_META[t].label}</span>
                {n > 0 && <span className="text-sm font-black text-amber-800">{n}</span>}
              </button>
              {n > 0 && (
                <button type="button" onClick={() => onChange(removeError(series, t))} aria-label={`${ERROR_META[t].label}: togli un errore`}
                  className="px-2.5 border-l-2 border-amber-200 text-amber-800 font-black text-base active:bg-amber-100">−</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
