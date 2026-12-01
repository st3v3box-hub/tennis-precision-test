import React from 'react';
import type { TestSession } from '../../types';
import { FAMILY_META, MODULE_FAMILY, detectedModules, moduleDisplayName } from '../../lib/protocol';

/** What a test contains, one chip per module in its family colour (e.g. "Solo rovescio incrociato") */
export const ModuleTags: React.FC<{ session: Pick<TestSession, 'series' | 'moduleOptions'>; className?: string }> = ({ session, className = '' }) => {
  const mods = detectedModules(session.series);
  if (mods.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {mods.map(m => (
        <span key={m} className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${FAMILY_META[MODULE_FAMILY[m]].soft}`}>
          {moduleDisplayName(session.series, m, session.moduleOptions)}
        </span>
      ))}
    </div>
  );
};
