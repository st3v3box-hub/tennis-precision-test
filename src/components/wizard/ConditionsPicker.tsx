import React from 'react';
import type { TestConditions } from '../../types';
import { CONDITION_OPTIONS, type ConditionKey } from '../../lib/intelligence/errors';

/** Surface, venue, wind, balls: optional, tap again to clear */
export const ConditionsPicker: React.FC<{ value?: TestConditions; onChange: (c: TestConditions) => void }> = ({ value, onChange }) => (
  <div>
    <p className="text-sm font-medium text-gray-700">Condizioni <span className="font-normal text-gray-400">(facoltative)</span></p>
    <p className="text-xs text-gray-500 mb-2">Servono a confrontare test fatti in condizioni simili. Tocca di nuovo per togliere.</p>
    <div className="space-y-2">
      {(Object.keys(CONDITION_OPTIONS) as ConditionKey[]).map(k => (
        <div key={k} className="flex items-center gap-2">
          <span className="w-20 flex-shrink-0 text-xs font-semibold text-gray-600">{CONDITION_OPTIONS[k].label}</span>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(CONDITION_OPTIONS[k].options).map(([v, label]) => {
              const on = value?.[k] === v;
              return (
                <button key={v} type="button" aria-pressed={on}
                  onClick={() => {
                    const next: TestConditions = { ...value };
                    if (on) delete next[k]; else (next as Record<string, string>)[k] = v;
                    onChange(next);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${on ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700 border-gray-300'}`}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  </div>
);
