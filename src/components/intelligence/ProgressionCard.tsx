import React, { useMemo } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, ErrorBar, Tooltip } from 'recharts';
import type { AppSettings, TestSession } from '../../types';
import { playerProgressions, MIN_TESTS_PROGRESSION, FORMULA_VERSION, type Progression } from '../../lib/intelligence/indicators';
import { CATEGORY_TARGETS } from '../../lib/protocol';
import { Card } from '../ui/Card';
import { Fit } from '../report/ReportBlocks';

const f1 = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 1 });
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${f1(Math.abs(v))}`;
const dateShort = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric', year: '2-digit' });
};

const TREND: Record<Progression['trend'], { text: string; cls: string }> = {
  crescita: { text: 'In crescita', cls: 'bg-ok-100 text-ok-800' },
  calo: { text: 'In calo', cls: 'bg-amber-100 text-amber-800' },
  non_dimostrabile: { text: 'Tendenza non ancora dimostrabile', cls: 'bg-gray-100 text-gray-700' },
  pochi_test: { text: `Servono ${MIN_TESTS_PROGRESSION} test`, cls: 'bg-gray-100 text-gray-600' },
};

function trendLine(p: Progression): string {
  if (p.slope === null) return `${p.points.length} ${p.points.length === 1 ? 'test' : 'test'} confrontabil${p.points.length === 1 ? 'e' : 'i'}: la tendenza si calcola da ${MIN_TESTS_PROGRESSION}.`;
  return `${signed(p.slope)} punti per test (intervallo 95% da ${signed(p.slopeLow!)} a ${signed(p.slopeHigh!)}).`;
}

const ProgressionRow: React.FC<{ p: Progression; print?: boolean }> = ({ p, print }) => {
  const data = p.points.map((pt, i) => ({ i, label: dateShort(pt.date), precision: Math.round(pt.precision * 10) / 10, err: pt.margin }));
  return (
    <div className="break-inside-avoid border-t border-gray-100 first:border-0 pt-3 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-semibold text-sm text-ink">
          {p.label}
          <span className="text-gray-400 font-normal"> · {CATEGORY_TARGETS[p.category].label}{p.customZones ? ' · zone personalizzate' : ''}</span>
        </p>
        <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${TREND[p.trend].cls}`}>{TREND[p.trend].text}</span>
      </div>
      <p className="text-xs text-gray-500 mt-0.5">{trendLine(p)}</p>
      {p.points.length >= 2 && (
        <Fit printWidth={print ? 640 : 600} className="w-full mt-1">{w => (
          <LineChart width={w} height={150} data={data} margin={{ top: 8, right: 12, left: -22, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis dataKey="label" tick={{ fontSize: 9 }} tickLine={false} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 9 }} tickLine={false} />
            {!print && <Tooltip formatter={(v: number) => [`${f1(v)}%`, 'Precisione']} />}
            <Line type="linear" dataKey="precision" stroke="#17663e" strokeWidth={2} dot={{ r: 3, fill: '#17663e' }} isAnimationActive={false}>
              <ErrorBar dataKey="err" width={4} strokeWidth={1} stroke="#7fb894" direction="y" />
            </Line>
          </LineChart>
        )}</Fit>
      )}
      {p.points.length === 1 && (
        <p className="text-xs text-gray-600 mt-1">{dateShort(p.points[0].date)}: {f1(p.points[0].precision)}% (± {Math.round(p.points[0].margin)})</p>
      )}
    </div>
  );
};

/**
 * GT Progression Index: precision of comparable tests over time, one line per
 * stroke + direction + category + zones. Vertical bars = margin of each test.
 */
export const ProgressionCard: React.FC<{ sessions: TestSession[]; settings: AppSettings; print?: boolean }> = ({ sessions, settings, print }) => {
  const list = useMemo(() => playerProgressions(sessions, settings), [sessions, settings]);
  if (list.length === 0) return null;
  return (
    <Card title="Progressione per colpo" subtitle="Precisione nei test confrontabili: stesso colpo, direzione, zone e categoria">
      <div className="space-y-3">
        {list.map(p => <ProgressionRow key={p.key} p={p} print={print} />)}
      </div>
      <p className="text-[11px] text-gray-500 mt-3">
        Le barre verticali sono il margine d'errore di ogni test. La tendenza è dichiarata solo quando tutto l'intervallo sta sopra o sotto lo zero. Formule {FORMULA_VERSION}.
      </p>
    </Card>
  );
};
