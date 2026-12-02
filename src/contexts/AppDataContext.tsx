import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  collection, doc, setDoc, getDocsFromServer, getDocFromServer, onSnapshot, writeBatch,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import type { PlayerProfile, TestSession, AppSettings, KillerSession, MatchSession, TrainingPlan, Drill } from '../types';
import { loadState, DEFAULT_SETTINGS, normalizeSettings } from '../lib/storage';
import { mergedProfile, profileName } from '../lib/playerMatch';

/** Sync state shown in the UI so coaches know whether data reached the cloud. */
export interface SyncStatus {
  online: boolean;
  /** Writes made on this device that the server has not confirmed yet */
  pending: number;
  /** Last write the server rejected (e.g. permissions), if any */
  error: string | null;
}

interface AppDataContextValue {
  players: PlayerProfile[];
  sessions: TestSession[];
  killerSessions: KillerSession[];
  matchSessions: MatchSession[];
  /** Adaptive training plans (phase 4) */
  plans: TrainingPlan[];
  /** Drills added by the academy (built-in ones live in the code) */
  drills: Drill[];
  settings: AppSettings;
  lastCoach: string;
  loading: boolean;
  sync: SyncStatus;
  clearSyncError: () => void;

  upsertPlayer: (profile: PlayerProfile) => Promise<void>;
  deletePlayer: (id: string) => Promise<void>;
  /** Moves every test, Killer and Match of `mergeId` to `keepId`, fills the gaps of the kept profile, deletes the other */
  mergePlayers: (keepId: string, mergeId: string) => Promise<{ moved: number }>;
  getPlayer: (id: string) => PlayerProfile | undefined;
  getPlayerSessions: (playerId: string) => TestSession[];
  getChallengeSessions: (challengeId: string) => TestSession[];
  getSession: (id: string) => TestSession | undefined;
  upsertSession: (session: TestSession) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  upsertKiller: (session: KillerSession) => Promise<void>;
  deleteKiller: (id: string) => Promise<void>;
  upsertMatch: (session: MatchSession) => Promise<void>;
  deleteMatch: (id: string) => Promise<void>;
  upsertPlan: (plan: TrainingPlan) => Promise<void>;
  deletePlan: (id: string) => Promise<void>;
  upsertDrill: (drill: Drill) => Promise<void>;
  deleteDrill: (id: string) => Promise<void>;
  saveSettings: (s: AppSettings) => Promise<void>;
  saveLastCoach: (coach: string) => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}

/**
 * How long a save waits for the server before letting the UI continue.
 * Online, the server answers well within this window, so real errors still reach
 * the caller. Offline, the write stays queued on the device and syncs later —
 * the UI must not hang waiting for a network that is not there.
 */
const ACK_WAIT_MS = 1500;

function upsertLocal<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex(x => x.id === item.id);
  if (idx < 0) return [...list, item];
  const next = [...list];
  next[idx] = item;
  return next;
}

export const AppDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [sessions, setSessions] = useState<TestSession[]>([]);
  const [killerSessions, setKillerSessions] = useState<KillerSession[]>([]);
  const [matchSessions, setMatchSessions] = useState<MatchSession[]>([]);
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [drills, setDrills] = useState<Drill[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [lastCoach, setLastCoachState] = useState('');
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pending, setPending] = useState(0);
  // Documents with local changes not yet confirmed by the server, per collection.
  // Comes from Firestore itself, so it also covers writes queued before a reload.
  const [pendingDocs, setPendingDocs] = useState<Record<string, number>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const mounted = useRef(true);

  // ── Online/offline indicator ────────────────────────────────────────────────
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // ── Who is signed in: the listeners restart when it changes, because the database
  // rules serve data only to confirmed users (an anonymous session gets nothing).
  const [authKey, setAuthKey] = useState<string>('pending');
  useEffect(() => onAuthStateChanged(auth, u => {
    const key = !u ? 'none' : u.isAnonymous ? 'anon' : u.uid;
    setAuthKey(prev => {
      if (prev !== key && (key === 'anon' || key === 'none') && prev !== 'pending') {
        // Signed out: nothing of the previous user stays in memory
        setPlayers([]); setSessions([]); setKillerSessions([]); setMatchSessions([]); setPlans([]); setDrills([]);
      }
      return key;
    });
  }), []);

  // ── Live data (served from the device cache first, then kept in sync) ──────
  useEffect(() => {
    if (authKey === 'pending') return;
    mounted.current = true;
    if (authKey !== 'anon' && authKey !== 'none') setLoading(true);
    const ready = { players: false, sessions: false, killer: false, match: false, meta: false, plans: false, drills: false };
    const markReady = (k: keyof typeof ready) => {
      ready[k] = true;
      if (Object.values(ready).every(Boolean) && mounted.current) setLoading(false);
    };
    const onError = (k: keyof typeof ready) => (err: Error) => {
      console.error(`Firestore listener (${k}) error:`, err);
      markReady(k);
    };

    const countPending = (k: string, n: number) =>
      setPendingDocs(prev => (prev[k] === n ? prev : { ...prev, [k]: n }));

    const unsubs = [
      onSnapshot(collection(db, 'players'), { includeMetadataChanges: true }, snap => {
        setPlayers(snap.docs.map(d => d.data() as PlayerProfile));
        countPending('players', snap.docs.filter(d => d.metadata.hasPendingWrites).length);
        markReady('players');
      }, onError('players')),
      onSnapshot(collection(db, 'sessions'), { includeMetadataChanges: true }, snap => {
        setSessions(snap.docs.map(d => d.data() as TestSession));
        countPending('sessions', snap.docs.filter(d => d.metadata.hasPendingWrites).length);
        markReady('sessions');
      }, onError('sessions')),
      onSnapshot(collection(db, 'killer'), { includeMetadataChanges: true }, snap => {
        setKillerSessions(snap.docs.map(d => d.data() as KillerSession));
        countPending('killer', snap.docs.filter(d => d.metadata.hasPendingWrites).length);
        markReady('killer');
      }, onError('killer')),
      onSnapshot(collection(db, 'match'), { includeMetadataChanges: true }, snap => {
        setMatchSessions(snap.docs.map(d => d.data() as MatchSession));
        countPending('match', snap.docs.filter(d => d.metadata.hasPendingWrites).length);
        markReady('match');
      }, onError('match')),
      onSnapshot(collection(db, 'plans'), { includeMetadataChanges: true }, snap => {
        setPlans(snap.docs.map(d => d.data() as TrainingPlan));
        countPending('plans', snap.docs.filter(d => d.metadata.hasPendingWrites).length);
        markReady('plans');
      }, onError('plans')),
      onSnapshot(collection(db, 'drills'), snap => {
        setDrills(snap.docs.map(d => d.data() as Drill));
        markReady('drills');
      }, onError('drills')),
      onSnapshot(doc(db, 'meta', 'app'), snap => {
        if (snap.exists()) {
          const data = snap.data();
          setSettings(normalizeSettings(data.settings));
          setLastCoachState(data.lastCoach ?? '');
        }
        markReady('meta');
      }, onError('meta')),
    ];

    // Safety net: never leave the app stuck on the loading screen.
    const timeout = window.setTimeout(() => { if (mounted.current) setLoading(false); }, 8000);

    return () => {
      mounted.current = false;
      window.clearTimeout(timeout);
      unsubs.forEach(u => u());
    };
  }, [authKey]);

  // ── One-time migration from the old localStorage version ───────────────────
  // Runs only when the SERVER confirms the cloud was never initialised (no meta doc
  // and no data). Offline or on error it simply does nothing and retries next start.
  useEffect(() => {
    (async () => {
      try {
        const meta = await getDocFromServer(doc(db, 'meta', 'app'));
        if (meta.exists()) return;
        const [p, s] = await Promise.all([
          getDocsFromServer(collection(db, 'players')),
          getDocsFromServer(collection(db, 'sessions')),
        ]);
        if (!p.empty || !s.empty) return;
        const local = loadState();
        const batch = writeBatch(db);
        local.playerProfiles.forEach(pr => batch.set(doc(db, 'players', pr.id), pr));
        local.sessions.forEach(se => batch.set(doc(db, 'sessions', se.id), se));
        batch.set(doc(db, 'meta', 'app'), {
          settings: local.settings,
          lastCoach: localStorage.getItem('tpt_last_coach') ?? '',
        }, { merge: true });
        await batch.commit();
      } catch (err) {
        console.warn('Migration check skipped:', err);
      }
    })();
  }, []);

  /**
   * Starts a write and waits briefly for the server. Offline the write stays
   * queued on the device (Firestore persists it) and this resolves anyway.
   * Errors that arrive later are shown through `sync.error`.
   */
  const queueWrite = useCallback(async (write: () => Promise<void>, label: string): Promise<void> => {
    setPending(n => n + 1);
    const promise = write();
    const tracked = promise
      .then(() => undefined)
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Save failed (${label}):`, err);
        if (mounted.current) setSyncError(`${label}: ${msg}`);
        throw err;
      })
      .finally(() => { if (mounted.current) setPending(n => Math.max(0, n - 1)); });

    let timer: number | undefined;
    const timeout = new Promise<'timeout'>(resolve => {
      timer = window.setTimeout(() => resolve('timeout'), ACK_WAIT_MS);
    });
    try {
      await Promise.race([tracked, timeout]); // rethrows if the server rejected within the window
    } finally {
      window.clearTimeout(timer);
    }
    tracked.catch(() => { /* already reported through sync.error */ });
  }, []);

  const upsertPlayer = useCallback(async (profile: PlayerProfile) => {
    setPlayers(prev => upsertLocal(prev, profile));
    await queueWrite(() => setDoc(doc(db, 'players', profile.id), profile), 'Giocatore');
  }, [queueWrite]);

  /** Deletes a player together with all of their tests (precision and Killer). */
  const deletePlayer = useCallback(async (id: string) => {
    const refs = [
      ...sessions.filter(s => s.playerId === id).map(s => doc(db, 'sessions', s.id)),
      ...killerSessions.filter(k => k.playerId === id).map(k => doc(db, 'killer', k.id)),
      ...matchSessions.filter(m => m.playerId === id).map(m => doc(db, 'match', m.id)),
      ...plans.filter(pl => pl.playerId === id).map(pl => doc(db, 'plans', pl.id)),
      doc(db, 'players', id),
    ];
    setPlayers(prev => prev.filter(p => p.id !== id));
    setSessions(prev => prev.filter(s => s.playerId !== id));
    setKillerSessions(prev => prev.filter(k => k.playerId !== id));
    setMatchSessions(prev => prev.filter(m => m.playerId !== id));
    setPlans(prev => prev.filter(pl => pl.playerId !== id));
    // Firestore batches are limited to 500 writes
    for (let i = 0; i < refs.length; i += 450) {
      const batch = writeBatch(db);
      refs.slice(i, i + 450).forEach(r => batch.delete(r));
      await queueWrite(() => batch.commit(), 'Eliminazione giocatore');
    }
  }, [sessions, killerSessions, matchSessions, plans, queueWrite]);

  const mergePlayers = useCallback(async (keepId: string, mergeId: string) => {
    const keep = players.find(p => p.id === keepId);
    const merge = players.find(p => p.id === mergeId);
    if (!keep || !merge || keepId === mergeId) throw new Error('Profili non trovati');
    const now = new Date().toISOString();
    const name = profileName(keep);
    const merged = mergedProfile(keep, merge, now);
    const movedSessions = sessions.filter(s => s.playerId === mergeId).map(s => ({ ...s, playerId: keepId, playerName: name }));
    const movedKiller = killerSessions.filter(k => k.playerId === mergeId).map(k => ({ ...k, playerId: keepId, playerName: name }));
    const movedMatch = matchSessions.filter(m => m.playerId === mergeId).map(m => ({ ...m, playerId: keepId, playerName: name }));
    const movedPlans = plans.filter(pl => pl.playerId === mergeId).map(pl => ({ ...pl, playerId: keepId, playerName: name }));

    setSessions(prev => prev.map(s => movedSessions.find(x => x.id === s.id) ?? s));
    setKillerSessions(prev => prev.map(k => movedKiller.find(x => x.id === k.id) ?? k));
    setMatchSessions(prev => prev.map(m => movedMatch.find(x => x.id === m.id) ?? m));
    setPlans(prev => prev.map(pl => movedPlans.find(x => x.id === pl.id) ?? pl));
    setPlayers(prev => prev.filter(p => p.id !== mergeId).map(p => (p.id === keepId ? merged : p)));

    // Profile, moved records and deletion in batches (max 500 writes each); the old profile goes last
    type Op = (b: ReturnType<typeof writeBatch>) => void;
    const ops: Op[] = [
      b => b.set(doc(db, 'players', keepId), merged),
      ...movedSessions.map(s => (b: ReturnType<typeof writeBatch>) => b.set(doc(db, 'sessions', s.id), s)),
      ...movedKiller.map(k => (b: ReturnType<typeof writeBatch>) => b.set(doc(db, 'killer', k.id), k)),
      ...movedMatch.map(m => (b: ReturnType<typeof writeBatch>) => b.set(doc(db, 'match', m.id), m)),
      ...movedPlans.map(pl => (b: ReturnType<typeof writeBatch>) => b.set(doc(db, 'plans', pl.id), pl)),
      b => b.delete(doc(db, 'players', mergeId)),
    ];
    for (let i = 0; i < ops.length; i += 450) {
      const batch = writeBatch(db);
      ops.slice(i, i + 450).forEach(op => op(batch));
      await queueWrite(() => batch.commit(), 'Unione profili');
    }
    return { moved: movedSessions.length + movedKiller.length + movedMatch.length };
  }, [players, sessions, killerSessions, matchSessions, plans, queueWrite]);

  const getPlayer = useCallback((id: string) => players.find(p => p.id === id), [players]);
  const getPlayerSessions = useCallback((playerId: string) => sessions.filter(s => s.playerId === playerId), [sessions]);
  const getChallengeSessions = useCallback((challengeId: string) => sessions.filter(s => s.challengeId === challengeId), [sessions]);
  const getSession = useCallback((id: string) => sessions.find(s => s.id === id), [sessions]);

  const upsertSession = useCallback(async (session: TestSession) => {
    // Optimistic local update so result pages find the session immediately
    setSessions(prev => upsertLocal(prev, session));
    await queueWrite(() => setDoc(doc(db, 'sessions', session.id), session), 'Sessione');
  }, [queueWrite]);

  const deleteSession = useCallback(async (id: string) => {
    setSessions(prev => prev.filter(s => s.id !== id));
    const batch = writeBatch(db);
    batch.delete(doc(db, 'sessions', id));
    await queueWrite(() => batch.commit(), 'Eliminazione sessione');
  }, [queueWrite]);

  const upsertKiller = useCallback(async (session: KillerSession) => {
    setKillerSessions(prev => upsertLocal(prev, session));
    await queueWrite(() => setDoc(doc(db, 'killer', session.id), session), 'Test Killer');
  }, [queueWrite]);

  const deleteKiller = useCallback(async (id: string) => {
    setKillerSessions(prev => prev.filter(k => k.id !== id));
    const batch = writeBatch(db);
    batch.delete(doc(db, 'killer', id));
    await queueWrite(() => batch.commit(), 'Eliminazione test Killer');
  }, [queueWrite]);

  const upsertMatch = useCallback(async (session: MatchSession) => {
    setMatchSessions(prev => upsertLocal(prev, session));
    await queueWrite(() => setDoc(doc(db, 'match', session.id), session), 'Match Test');
  }, [queueWrite]);

  const deleteMatch = useCallback(async (id: string) => {
    setMatchSessions(prev => prev.filter(m => m.id !== id));
    const batch = writeBatch(db);
    batch.delete(doc(db, 'match', id));
    await queueWrite(() => batch.commit(), 'Eliminazione Match Test');
  }, [queueWrite]);

  const upsertPlan = useCallback(async (plan: TrainingPlan) => {
    setPlans(prev => upsertLocal(prev, plan));
    await queueWrite(() => setDoc(doc(db, 'plans', plan.id), plan), 'Piano di allenamento');
  }, [queueWrite]);

  const deletePlan = useCallback(async (id: string) => {
    setPlans(prev => prev.filter(p => p.id !== id));
    const batch = writeBatch(db);
    batch.delete(doc(db, 'plans', id));
    await queueWrite(() => batch.commit(), 'Eliminazione piano');
  }, [queueWrite]);

  const upsertDrill = useCallback(async (drill: Drill) => {
    setDrills(prev => upsertLocal(prev, drill));
    await queueWrite(() => setDoc(doc(db, 'drills', drill.id), drill), 'Esercizio');
  }, [queueWrite]);

  const deleteDrill = useCallback(async (id: string) => {
    setDrills(prev => prev.filter(d => d.id !== id));
    const batch = writeBatch(db);
    batch.delete(doc(db, 'drills', id));
    await queueWrite(() => batch.commit(), 'Eliminazione esercizio');
  }, [queueWrite]);

  const saveSettings = useCallback(async (newSettings: AppSettings) => {
    setSettings(newSettings);
    await queueWrite(() => setDoc(doc(db, 'meta', 'app'), { settings: newSettings }, { merge: true }), 'Impostazioni');
  }, [queueWrite]);

  const saveLastCoach = useCallback(async (coach: string) => {
    if (!coach.trim()) return;
    setLastCoachState(coach.trim());
    await queueWrite(() => setDoc(doc(db, 'meta', 'app'), { lastCoach: coach.trim() }, { merge: true }), 'Coach');
  }, [queueWrite]);

  const clearSyncError = useCallback(() => setSyncError(null), []);

  return (
    <AppDataContext.Provider value={{
      players, sessions, killerSessions, matchSessions, plans, drills, settings, lastCoach, loading,
      sync: {
        online,
        pending: Math.max(pending, Object.values(pendingDocs).reduce((a, b) => a + b, 0)),
        error: syncError,
      },
      clearSyncError,
      upsertPlayer, deletePlayer, getPlayer, getPlayerSessions, getChallengeSessions,
      getSession, upsertSession, deleteSession, upsertKiller, deleteKiller, upsertMatch, deleteMatch, upsertPlan, deletePlan, upsertDrill, deleteDrill, saveSettings, mergePlayers, saveLastCoach,
    }}>
      {children}
    </AppDataContext.Provider>
  );
};
