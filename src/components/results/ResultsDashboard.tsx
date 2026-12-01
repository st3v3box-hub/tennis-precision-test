import { radarStrokes, radarValuesFor, strokeLabel, familiesWithSpecials, isBaseStroke } from '../../lib/formulas';
import { FamilyCharts } from '../report/ReportBlocks';
import { SessionOutcome } from './SessionOutcome';
import { GameSimCard } from './GameSimCard';
import { GtAnalysisPanel } from '../intelligence/GtAnalysis';
import { MODULE_LABELS, CATEGORY_TARGETS } from '../../lib/protocol';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TestSession, AppSettings, SessionResults } from '../../types';
import { computeSessionResults } from '../../lib/formulas';
import { exportSessionCSV, downloadCSV } from '../../lib/export';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { StatsTable } from './StatsTable';
import { RadarSpider } from '../charts/RadarSpider';
import { SeriesLine } from '../charts/SeriesLine';
import { PrecisionTimeChart } from '../charts/PrecisionTime';
import { ServeChart } from '../charts/ServeChart';

interface Props {
  session: TestSession;
  settings: AppSettings;
  compareSession?: TestSession;
}

export const ResultsDashboard: React.FC<Props> = ({ session, settings, compareSession }) => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'stats' | 'gt' | 'radar' | 'series' | 'precision' | 'serve'>('stats');

  const results: SessionResults = computeSessionResults(session, settings);
  const baseTested = results.stats.some(s => isBaseStroke(s.stroke) && s.scores.length > 0);

  const compareResults = compareSession
    ? computeSessionResults(compareSession, settings)
    : undefined;

  const fhScores = session.series
    .filter(s => s.testType === 'forehand' || (s.testType === 'groundstrokes' && s.direction === 'fh_cross'))
    .sort((a, b) => a.seriesIndex - b.seriesIndex)
    .map(s => s.score);

  const bhScores = session.series
    .filter(s => s.testType === 'backhand' || (s.testType === 'groundstrokes' && s.direction === 'bh_cross'))
    .sort((a, b) => a.seriesIndex - b.seriesIndex)
    .map(s => s.score);

  const serveSeries = session.series
    .filter(s => s.testType === 'serve')
    .sort((a, b) => a.seriesIndex - b.seriesIndex);

  const tabs = [
    { id: 'stats', label: 'Stats' },
    { id: 'gt', label: 'Analisi GT' },
    { id: 'radar', label: 'Radar' },
    { id: 'series', label: 'FH/BH' },
    { id: 'precision', label: 'Precision' },
    { id: 'serve', label: 'Servizio' },
  ] as const;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-gray-900">{session.playerName}</h2>
            <p className="text-sm text-gray-500">
              {session.date} · {CATEGORY_TARGETS[session.category].label} · Coach: {session.coach}
              {session.dateOfBirth && (() => {
                const dob = new Date(session.dateOfBirth);
                const ref = new Date(session.date);
                let age = ref.getFullYear() - dob.getFullYear();
                if (ref.getMonth() < dob.getMonth() || (ref.getMonth() === dob.getMonth() && ref.getDate() < dob.getDate())) age--;
                return ` · ${age} anni`;
              })()}
            </p>
            {session.selectedModules && (
              <span className="inline-block mt-1.5 bg-chalk text-brand-800 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                Moduli: {session.selectedModules.map(m => MODULE_LABELS[m]).join(', ')}
              </span>
            )}
            {session.note && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2 italic">
                {session.note}
              </p>
            )}
          </div>
          <div className="flex gap-2 flex-wrap sm:justify-end">
            <Button size="sm" onClick={() => navigate(`/results/${session.id}/report`)}>
              PDF del test
            </Button>
            <Button size="sm" variant="secondary" onClick={() => navigate(`/results/${session.id}/coach`)}>
              Report del maestro
            </Button>
            <Button size="sm" variant="secondary" onClick={() => navigate(`/results/${session.id}/replay`)}>
              ▶ Replay
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const csv = exportSessionCSV(session, settings);
                downloadCSV(csv, `tpt_${session.playerName}_${session.date}.csv`);
              }}
            >
              Export CSV
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate('/')}>
              Home
            </Button>
          </div>
        </div>
      </div>

      <SessionOutcome session={session} />

      <GameSimCard session={session} />

      {/* Tab bar */}
      <div className="flex overflow-x-auto bg-white rounded-2xl border border-gray-200 shadow-sm p-1 gap-1">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex-1 py-2 px-2.5 sm:px-3 rounded-xl text-[13px] sm:text-sm font-semibold transition-all whitespace-nowrap
              ${activeTab === t.id
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-gray-600 hover:bg-gray-100'
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === 'stats' && (
        <Card title="Riepilogo per Stroke" subtitle={`Deviazione: ${settings.stdDevMode === 'sample' ? 'campionaria' : 'di popolazione'}`}>
          <StatsTable
            stats={results.stats}
            radarArea={results.radarArea}
            percentOfIdeal={results.percentOfIdeal}
            axes={results.radarValues.length}
          />
        </Card>
      )}

      {activeTab === 'gt' && <GtAnalysisPanel session={session} settings={settings} />}

      {activeTab === 'radar' && baseTested && (
        <Card
          title="Radar generale — 6 colpi base"
          subtitle={`Area: ${results.radarArea.toFixed(1)} · ${results.percentOfIdeal.toFixed(1)}% dell'ideale`}
        >
          <RadarSpider
            labels={radarStrokes(results.stats, compareResults?.stats).map(strokeLabel)}
            values={radarValuesFor(results.stats, radarStrokes(results.stats, compareResults?.stats))}
            compareValues={compareResults ? radarValuesFor(compareResults.stats, radarStrokes(results.stats, compareResults.stats)) : undefined}
            compareLabel={compareSession ? `${compareSession.playerName} (${compareSession.date})` : undefined}
          />
        </Card>
      )}
      {activeTab === 'radar' && familiesWithSpecials(results.stats, compareResults?.stats).length > 0 && (
        <Card title="Colpi speciali per famiglia" subtitle="Radar con 3 colpi o più, altrimenti barre">
          <FamilyCharts results={results} compare={compareResults} size={300} />
        </Card>
      )}

      {activeTab === 'series' && (
        <Card title="Andamento Serie — Forehand & Backhand" subtitle="Groundstrokes: 10 serie FH + 10 serie BH">
          <SeriesLine fhScores={fhScores} bhScores={bhScores} />
        </Card>
      )}

      {activeTab === 'precision' && (
        <Card
          title={`Precision–Time (${results.precisionTime.length} punti)`}
          subtitle={`Strategia: ${settings.precisionTimeStrategy} — media FH/BH/Combined per punto`}
        >
          <PrecisionTimeChart data={results.precisionTime} />
        </Card>
      )}

      {activeTab === 'serve' && (
        <Card title="Servizio — 1ª / 2ª" subtitle="Confronto 1ª e 2ª servizio per serie">
          <ServeChart serveSeries={serveSeries} />
        </Card>
      )}
    </div>
  );
};
