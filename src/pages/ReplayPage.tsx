import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAppData } from '../contexts/AppDataContext';
import type { SeriesResult, TestType } from '../types';
import { DIRECTION_TEXT, detectedModules } from '../lib/protocol';
import { moduleReplay, replayUnsupported, ALLEY, HALF, SW, type ModuleReplay, type Shot, type ShotKind } from '../lib/intelligence/replay';
import { sessionIndicators } from '../lib/intelligence/indicators';
import { ERROR_META } from '../lib/intelligence/errors';
import { GtTimeline } from '../components/intelligence/GtAnalysis';
import { Fit } from '../components/report/ReportBlocks';
import { COURT } from '../lib/zones';

// ─── Timing (ms at 1×) ───────────────────────────────────────────────────────
const SHOT = 850;      // one ball
const FLIGHT = 600;    // part of SHOT the ball is in the air
const GAP = 1300;      // pause between series

// ─── Court drawing: 1 m = 20 units, target half at the top ──────────────────
const S = 20;
const MX = ALLEY + 0.9;     // margin beyond the singles sideline (doubles alley + room for "largo")
const MY = 2.4;             // beyond the baselines
const VW = (SW + 2 * MX) * S;
const VH = (2 * HALF + 2 * MY) * S;
const NET_Y = (MY + HALF) * S;
const px = (x: number) => (MX + x) * S;
const py = (d: number) => NET_Y - d * S;

const COLORS: Record<'in' | 'err' | 'ignoto', string> = { in: '#e8ff3a', err: '#ff7a45', ignoto: '#cbd5e1' };
const colorOf = (k: ShotKind) => (k === 'in' ? COLORS.in : k === 'ignoto' ? COLORS.ignoto : COLORS.err);

const seriesLabel = (s: SeriesResult) => {
  if (s.testType === 'serve') return `${s.serveType === 'seconda' ? '2ª' : '1ª'} di servizio da ${s.side === 'left' ? 'sinistra' : 'destra'}${s.targetStrip ? ` · striscia ${s.targetStrip === 'T' ? 'T' : s.targetStrip === 'body' ? 'corpo' : 'esterna'}` : ''}`;
  return s.direction ? DIRECTION_TEXT[s.direction] : '';
};

interface Clock { series: number; shot: number; p: number; inGap: boolean }

/** Where the replay is at a given time: series, ball, progress of that ball (0–1) */
function clockAt(t: number, r: ModuleReplay): Clock {
  let acc = 0;
  for (let i = 0; i < r.series.length; i++) {
    const len = r.series[i].shots.length * SHOT;
    if (t < acc + len) { const k = Math.floor((t - acc) / SHOT); return { series: i, shot: k, p: ((t - acc) - k * SHOT) / SHOT, inGap: false }; }
    acc += len;
    if (t < acc + GAP) return { series: i, shot: r.series[i].shots.length, p: 0, inGap: true };
    acc += GAP;
  }
  const last = r.series.length - 1;
  return { series: last, shot: r.series[last].shots.length, p: 0, inGap: true };
}

const startOf = (i: number, r: ModuleReplay) => r.series.slice(0, i).reduce((a, s) => a + s.shots.length * SHOT + GAP, 0);
const totalOf = (r: ModuleReplay) => startOf(r.series.length, r);

const CourtLines: React.FC = () => {
  const hw = COURT.halfWidth;
  return (
    <g>
      <rect x={0} y={0} width={VW} height={VH} rx={16} fill="#0b3a21" />
      <rect x={px(-ALLEY)} y={py(HALF)} width={(SW + 2 * ALLEY) * S} height={2 * HALF * S} fill="#17663e" />
      <g stroke="#ffffff" strokeWidth={2} fill="none">
        <rect x={px(-ALLEY)} y={py(HALF)} width={(SW + 2 * ALLEY) * S} height={2 * HALF * S} />
        <line x1={px(0)} y1={py(HALF)} x2={px(0)} y2={py(-HALF)} />
        <line x1={px(SW)} y1={py(HALF)} x2={px(SW)} y2={py(-HALF)} />
        {[COURT.serviceDepth, -COURT.serviceDepth].map(d => <line key={d} x1={px(0)} y1={py(d)} x2={px(SW)} y2={py(d)} />)}
        <line x1={px(hw)} y1={py(COURT.serviceDepth)} x2={px(hw)} y2={py(-COURT.serviceDepth)} />
        <line x1={px(hw)} y1={py(HALF)} x2={px(hw)} y2={py(HALF) + 8} />
        <line x1={px(hw)} y1={py(-HALF)} x2={px(hw)} y2={py(-HALF) - 8} />
      </g>
      <line x1={px(-ALLEY) - 8} y1={NET_Y} x2={px(SW + ALLEY) + 8} y2={NET_Y} stroke="#ffffff" strokeWidth={4} />
    </g>
  );
};

const Ball: React.FC<{ x: number; y: number; r: number; kind: ShotKind; faded?: boolean }> = ({ x, y, r, kind, faded }) => (
  <circle cx={x} cy={y} r={r} fill={colorOf(kind)} fillOpacity={faded ? 0.35 : 1}
    stroke={kind === 'ignoto' ? '#475569' : '#062a17'} strokeWidth={1.5} strokeDasharray={kind === 'ignoto' ? '3 2' : undefined} />
);

/** Animated top-down replay of one module */
const ReplayCourt: React.FC<{ r: ModuleReplay; clock: Clock; showAll: boolean }> = ({ r, clock, showAll }) => {
  const cur = r.series[clock.series];
  const landed = (shots: Shot[], upTo: number) => shots.slice(0, upTo);
  const done = Math.min(cur.shots.length, clock.shot + (clock.inGap ? 0 : clock.p >= FLIGHT / SHOT ? 1 : 0));
  const flying = !clock.inGap && clock.p < FLIGHT / SHOT ? cur.shots[clock.shot] : null;
  const f = flying ? clock.p / (FLIGHT / SHOT) : 0;
  const t = cur.target;

  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full h-auto max-h-[56vh] mx-auto block" role="img" aria-label="Campo visto dall'alto con le palle della serie">
      <CourtLines />
      {/* Target */}
      <rect x={px(t.x0)} y={py(t.d1)} width={(t.x1 - t.x0) * S} height={(t.d1 - t.d0) * S}
        fill="rgba(217,240,74,0.30)" stroke="#d9f04a" strokeWidth={2} strokeDasharray="6 4" />
      {/* Earlier series (optional) */}
      {showAll && r.series.slice(0, clock.series).flatMap((s, i) => s.shots.map((b, j) => (
        <circle key={`o${i}-${j}`} cx={px(b.x)} cy={py(b.d)} r={4} fill={colorOf(b.kind)} fillOpacity={0.3} />
      )))}
      {/* This series */}
      {landed(cur.shots, done).map((b, j) => <Ball key={j} x={px(b.x)} y={py(b.d)} r={6} kind={b.kind} />)}
      {/* Player */}
      <g>
        <circle cx={px(cur.player.x)} cy={py(cur.player.d)} r={11} fill="#0f172a" stroke="#ffffff" strokeWidth={2} />
        <text x={px(cur.player.x)} y={py(cur.player.d) + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#ffffff">G</text>
      </g>
      {/* Ball in the air: straight path, bigger in the middle (height), shadow on the ground */}
      {flying && (() => {
        const x = cur.player.x + (flying.x - cur.player.x) * f;
        const d = cur.player.d + (flying.d - cur.player.d) * f;
        const h = Math.sin(Math.PI * f);
        return (
          <g>
            <circle cx={px(x)} cy={py(d)} r={5} fill="#000" fillOpacity={0.25} />
            <Ball x={px(x)} y={py(d) - h * 22} r={6 + h * 4} kind={flying.kind} />
          </g>
        );
      })()}
    </svg>
  );
};

export const ReplayPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { getSession, settings } = useAppData();
  const session = id ? getSession(id) : undefined;

  const modules = useMemo<TestType[]>(() => (session ? detectedModules(session.series).filter(m => !replayUnsupported(m)) : []), [session]);
  const [mod, setMod] = useState<TestType | null>(null);
  const module = mod && modules.includes(mod) ? mod : modules[0];
  const replay = useMemo(() => (session && module ? moduleReplay(session, module, seriesLabel) : null), [session, module]);
  const ind = useMemo(() => (session && module ? sessionIndicators(session, settings).find(x => x.module === module) ?? null : null), [session, module, settings]);

  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [onlyThis, setOnlyThis] = useState(false);
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);
  const stopAt = useRef<number | null>(null);

  useEffect(() => { setT(0); setPlaying(false); }, [module]);

  useEffect(() => {
    if (!playing || !replay) return;
    const total = totalOf(replay);
    const tick = (now: number) => {
      const dt = last.current === null ? 0 : now - last.current;
      last.current = now;
      setT(prev => {
        const next = prev + dt * speed;
        const end = stopAt.current ?? total;
        if (next >= end) { setPlaying(false); return end; }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); raf.current = null; last.current = null; };
  }, [playing, replay, speed]);

  if (!session) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-gray-500">
        <p>Test non trovato.</p>
        <button onClick={() => navigate('/')} className="text-brand-700 underline text-sm">Torna alla home</button>
      </div>
    );
  }

  const clock = replay ? clockAt(t, replay) : null;
  const cur = replay && clock ? replay.series[clock.series] : null;
  const shotsDone = (i: number, c: Clock) => (i < c.series ? replay!.series[i].shots.length : i === c.series ? Math.min(replay!.series[i].shots.length, c.shot + (c.inGap ? 0 : c.p >= FLIGHT / SHOT ? 1 : 0)) : 0);
  let played = 0, inCount = 0;
  if (replay && clock) replay.series.forEach((s, i) => { const k = shotsDone(i, clock); played += k; inCount += s.shots.slice(0, k).filter(b => b.kind === 'in').length; });
  const curDone = cur && clock ? shotsDone(clock.series, clock) : 0;
  const curIn = cur ? cur.shots.slice(0, curDone).filter(b => b.kind === 'in').length : 0;
  const curMiss = cur ? cur.shots.slice(0, curDone).filter(b => b.kind !== 'in') : [];
  const missText = Object.entries(curMiss.reduce<Record<string, number>>((a, b) => ({ ...a, [b.kind]: (a[b.kind] ?? 0) + 1 }), {}))
    .map(([k, n]) => `${k === 'ignoto' ? 'non indicate' : ERROR_META[k as keyof typeof ERROR_META].label.toLowerCase()} ${n}`).join(' · ');

  const goSeries = (i: number, play = false) => {
    if (!replay) return;
    const j = Math.max(0, Math.min(replay.series.length - 1, i));
    setT(startOf(j, replay));
    stopAt.current = onlyThis ? startOf(j, replay) + replay.series[j].shots.length * SHOT : null;
    setPlaying(play);
  };
  const toggle = () => {
    if (!replay || !clock) return;
    if (playing) { setPlaying(false); return; }
    if (t >= totalOf(replay) - 1 || (stopAt.current !== null && t >= stopAt.current - 1)) { goSeries(onlyThis ? clock.series : 0, true); return; }
    stopAt.current = onlyThis ? startOf(clock.series, replay) + replay.series[clock.series].shots.length * SHOT : null;
    setPlaying(true);
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-8">
      <div className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-10 shadow-sm flex items-center gap-3">
        <button onClick={() => navigate(`/results/${session.id}`)} className="text-gray-500 text-xl" aria-label="Indietro">←</button>
        <div className="flex-1 min-w-0">
          <p className="font-bold truncate">Replay · {session.playerName}</p>
          <p className="text-[11px] text-gray-500 truncate">{session.date}</p>
        </div>
      </div>

      <div className="max-w-xl mx-auto px-3 py-3 space-y-3">
        <p className="text-[11px] leading-snug text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          <strong>Simulazione.</strong> Palle nel bersaglio ed errori segnati sono misurati; ordine delle palle e punti d'atterraggio sono simulati. Posizione del giocatore indicativa (destrimano).
        </p>

        {modules.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {modules.map(m => {
              const r = moduleReplay(session, m, seriesLabel);
              const lbl = sessionIndicators(session, settings).find(x => x.module === m)?.label ?? m;
              return r && (
                <button key={m} type="button" onClick={() => setMod(m)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${m === module ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-gray-700 border-gray-200'}`}>{lbl}</button>
              );
            })}
          </div>
        )}

        {!replay || !clock || !cur ? (
          <p className="text-sm text-gray-500 text-center py-8">
            {session.series.some(s => replayUnsupported(s.testType)) && modules.length === 0 ? 'Il Replay non è disponibile per attacco e volée.' : 'Nessuna serie da riprodurre.'}
          </p>
        ) : (
          <>
            <div className="bg-white rounded-2xl border border-black/[0.06] p-3">
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <p className="font-display font-bold text-lg leading-tight">Serie {cur.seriesIndex + 1} <span className="text-gray-400 font-normal text-sm">di {replay.series.length}</span></p>
                <p className="text-sm font-semibold tabular-nums">{curIn}/{curDone}{clock.inGap ? ` → ${cur.score}/10` : ''}</p>
              </div>
              <p className="text-xs text-gray-500 -mt-1 mb-2 truncate">{cur.label}{cur.errorsMeasured ? '' : ' · errori non segnati'}</p>
              <ReplayCourt r={replay} clock={clock} showAll={showAll} />
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-600 mt-2">
                <span><i className="inline-block w-2.5 h-2.5 rounded-full mr-1 align-middle border border-black/40" style={{ background: COLORS.in }} />nel bersaglio</span>
                <span><i className="inline-block w-2.5 h-2.5 rounded-full mr-1 align-middle border border-black/40" style={{ background: COLORS.err }} />errore segnato</span>
                <span><i className="inline-block w-2.5 h-2.5 rounded-full mr-1 align-middle border border-dashed border-slate-600" style={{ background: COLORS.ignoto }} />fuori, punto non noto</span>
              </div>
              {missText && <p className="text-xs text-gray-700 mt-1">Fuori bersaglio: {missText}</p>}
            </div>

            <div className="bg-white rounded-2xl border border-black/[0.06] p-3 space-y-3">
              <div className="grid grid-cols-4 gap-2">
                <button type="button" onClick={() => goSeries(clock.series - 1)} className="rounded-xl border-2 border-gray-200 py-3 font-bold" aria-label="Serie precedente">⏮</button>
                <button type="button" onClick={toggle} className="col-span-2 rounded-xl bg-brand-600 text-white py-3 font-bold">
                  {playing ? 'Pausa' : t > 0 && t < totalOf(replay) ? 'Riprendi' : 'Play'}
                </button>
                <button type="button" onClick={() => goSeries(clock.series + 1)} className="rounded-xl border-2 border-gray-200 py-3 font-bold" aria-label="Serie successiva">⏭</button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1" role="group" aria-label="Velocità">
                  {[1, 2, 4].map(v => (
                    <button key={v} type="button" onClick={() => setSpeed(v)} aria-pressed={speed === v}
                      className={`px-3 py-1.5 rounded-lg text-sm font-semibold border ${speed === v ? 'bg-ink text-white border-ink' : 'bg-white border-gray-200'}`}>{v}×</button>
                  ))}
                </div>
                <button type="button" onClick={() => goSeries(clock.series, true)} className="text-sm font-semibold text-brand-700 underline">Ripeti la serie</button>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={onlyThis} onChange={e => { setOnlyThis(e.target.checked); stopAt.current = null; }} />Solo la serie scelta</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />Mostra le serie precedenti</label>
              </div>
              <input type="range" min={0} max={totalOf(replay)} step={50} value={Math.round(t)} aria-label="Avanzamento"
                onChange={e => { setPlaying(false); stopAt.current = null; setT(Number(e.target.value)); }} className="w-full accent-brand-600" />
            </div>

            <div className="bg-white rounded-2xl border border-black/[0.06] p-3">
              <div className="grid grid-cols-3 gap-2 mb-2">
                <div className="rounded-xl bg-chalk/60 px-3 py-2"><p className="text-[11px] text-gray-600">Precisione finora</p><p className="font-display font-extrabold text-xl tabular-nums">{played ? Math.round((inCount / played) * 100) : 0}%</p></div>
                <div className="rounded-xl bg-chalk/60 px-3 py-2"><p className="text-[11px] text-gray-600">Palle</p><p className="font-display font-extrabold text-xl tabular-nums">{inCount}/{played}</p></div>
                <div className="rounded-xl bg-chalk/60 px-3 py-2"><p className="text-[11px] text-gray-600">Test intero</p><p className="font-display font-extrabold text-xl tabular-nums">{ind ? Math.round(ind.precision) : 0}%</p></div>
              </div>
              {ind && <Fit printWidth={560} className="w-full">{w => <GtTimeline ind={ind} width={w} height={150} highlight={clock.series} />}</Fit>}
              {replay.indicativeZones && <p className="text-[11px] text-gray-500 mt-1">Zone indicative: il test non ha misure salvate per la categoria.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
