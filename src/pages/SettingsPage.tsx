import { ZONE_LABELS, DEPTH_LABELS } from '../lib/killer';
import { CATEGORY_OPTIONS } from '../lib/protocol';
import { targetPercent } from '../lib/objectives';
import type { KillerZone, KillerDepth } from '../types';
import { ZoneDefaultsEditor } from '../components/zones/ZoneDefaultsEditor';
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AppSettings } from '../types';
import { useAppData } from '../contexts/AppDataContext';
import {
  changeCredentials, getCredentials,
  getAccountsByRole, upsertAccount, removeAccount, confirmAccount, listAccounts, isMigratedSession,
  ROLE_LABELS, MIN_PASSWORD, type ManagedAccount, type AccountStatus,
} from '../lib/auth';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

// ── Shared password input ─────────────────────────────────────────────────────

const EyeIcon: React.FC<{ visible: boolean }> = ({ visible }) =>
  visible ? (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
    </svg>
  ) : (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
    </svg>
  );

const PwdInput: React.FC<{ value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }> = ({ value, onChange, placeholder, autoFocus }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoCorrect="off"
        autoCapitalize="off"
        className="w-full border border-gray-300 rounded-xl px-4 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
      <button type="button" onClick={() => setShow(s => !s)} tabIndex={-1}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
        <EyeIcon visible={show} />
      </button>
    </div>
  );
};

// ── Account status (move to the secure login) ─────────────────────────────────

const STATUS: Record<AccountStatus, { text: string; cls: string }> = {
  legacy: { text: 'Non ancora entrato col nuovo accesso', cls: 'text-gray-500' },
  pending: { text: 'Entrato: da confermare', cls: 'text-amber-700 font-semibold' },
  active: { text: 'Accesso sicuro attivo ✓', cls: 'text-ok-700' },
};

const StatusBadge: React.FC<{ status: AccountStatus }> = ({ status }) => (
  <span className={`block text-[11px] ${STATUS[status].cls}`}>{STATUS[status].text}</span>
);

/** Overview: the rules can be published when every account is active */
const SecurityCard: React.FC = () => {
  const [list, setList] = useState<ManagedAccount[] | null>(null);
  useEffect(() => { listAccounts().then(setList).catch(() => setList([])); }, []);
  if (!list) return null;
  const active = list.filter(a => a.status === 'active').length;
  const done = list.length > 0 && active === list.length;
  return (
    <Card title="Accesso sicuro">
      <p className="text-sm text-gray-700">
        <strong>{active} su {list.length}</strong> account usano già il nuovo accesso.
      </p>
      <p className="text-xs text-gray-500 mt-1">
        {done
          ? 'Tutti pronti: si possono attivare le regole di protezione del database.'
          : 'Ogni utente passa al nuovo accesso da solo, al primo login con le sue credenziali di sempre. Poi lo confermi qui sotto con "Conferma".'}
      </p>
      <ul className="mt-2 space-y-1">
        {list.map(a => (
          <li key={a.id} className="flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate">{a.username} <span className="text-gray-400 text-xs">· {ROLE_LABELS[a.role]}</span></span>
            <StatusBadge status={a.status} />
          </li>
        ))}
      </ul>
    </Card>
  );
};

// ── Multi-account card for a given role ───────────────────────────────────────

type ManagedRole = 'coach' | 'viewer';

const MultiAccountCard: React.FC<{ role: ManagedRole }> = ({ role }) => {
  const roleLabel = ROLE_LABELS[role];
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  // formOpen: null = closed, 'new' = adding, string = editing by id
  const [formOpen, setFormOpen] = useState<null | 'new' | string>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const [inputUser, setInputUser] = useState('');
  const [inputPwd, setInputPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [formErr, setFormErr] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const refresh = useCallback(async () => {
    const accs = await getAccountsByRole(role);
    setAccounts(accs);
  }, [role]);

  useEffect(() => { refresh(); }, [refresh]);

  const openAdd = () => {
    setFormOpen('new');
    setInputUser(''); setInputPwd(''); setConfirmPwd(''); setFormErr(''); setSuccessMsg('');
    setDeleteConfirm(null);
  };

  const openEdit = (id: string, username: string) => {
    setFormOpen(id);
    setInputUser(username); setInputPwd(''); setConfirmPwd(''); setFormErr(''); setSuccessMsg('');
    setDeleteConfirm(null);
  };

  const closeForm = () => {
    setFormOpen(null);
    setFormErr('');
  };

  const isEditing = formOpen !== null && formOpen !== 'new';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');

    if (!inputUser.trim()) { setFormErr('Username obbligatorio.'); return; }
    if (!isEditing) {
      if (inputPwd.length < MIN_PASSWORD) { setFormErr(`Password di almeno ${MIN_PASSWORD} caratteri.`); return; }
      if (inputPwd !== confirmPwd) { setFormErr('Le password non coincidono.'); return; }
    } else if (inputPwd) {
      if (inputPwd.length < MIN_PASSWORD) { setFormErr(`Password di almeno ${MIN_PASSWORD} caratteri.`); return; }
      if (inputPwd !== confirmPwd) { setFormErr('Le password non coincidono.'); return; }
    }

    const editId = isEditing ? formOpen! : undefined;
    const res = await upsertAccount(role, inputUser.trim(), inputPwd, editId);
    if (!res.ok) { setFormErr(res.error); return; }
    await refresh();
    closeForm();
    setSuccessMsg(isEditing ? `Account "${inputUser.trim()}" aggiornato.` : `Account "${inputUser.trim()}" creato.`);
    setTimeout(() => setSuccessMsg(''), 3000);
  };

  const handleDelete = async (id: string) => {
    await removeAccount(id);
    await refresh();
    setDeleteConfirm(null);
    if (formOpen === id) closeForm();
  };

  return (
    <Card title={`${roleLabel} — ${accounts.length} account`}>
      <div className="space-y-2">

        {/* Success banner */}
        {successMsg && (
          <p className="text-xs bg-ok-50 border border-ok-200 text-ok-700 px-3 py-2 rounded-xl">
            ✓ {successMsg}
          </p>
        )}

        {/* Empty state */}
        {accounts.length === 0 && formOpen === null && (
          <p className="text-xs text-gray-400 py-1">Nessun account {roleLabel} configurato.</p>
        )}

        {/* Account list */}
        {accounts.map(acc => (
          <div key={acc.id} className="space-y-2">
            <div className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border transition-colors
              ${formOpen === acc.id ? 'border-brand-300 bg-brand-50' : 'border-gray-100 bg-gray-50'}`}>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-gray-800 truncate">{acc.username}</span>
                <StatusBadge status={acc.status} />
              </span>
              {acc.status === 'pending' && acc.uid && (
                <button type="button" onClick={async () => { await confirmAccount(acc.uid!); await refresh(); }}
                  className="text-xs font-bold text-white bg-brand-600 px-2.5 py-1.5 rounded-lg">Conferma</button>
              )}
              {acc.status === 'legacy' && (
                <button
                  type="button"
                  onClick={() => formOpen === acc.id ? closeForm() : openEdit(acc.id, acc.username)}
                  className="text-xs text-gray-500 hover:text-brand-600 font-medium px-2 py-1 rounded transition-colors"
                >
                  {formOpen === acc.id ? '×' : 'Modifica'}
                </button>
              )}
              {deleteConfirm === acc.id ? (
                <>
                  <button onClick={() => handleDelete(acc.id)} className="text-xs text-red-600 font-bold px-2 py-1 rounded">Elimina</button>
                  <button onClick={() => setDeleteConfirm(null)} className="text-xs text-gray-400 px-2 py-1 rounded">Ann.</button>
                </>
              ) : (
                <button onClick={() => { setDeleteConfirm(acc.id); closeForm(); }}
                  className="text-xs text-gray-300 hover:text-red-500 px-2 py-1 rounded transition-colors">🗑</button>
              )}
            </div>

            {/* Inline edit form */}
            {formOpen === acc.id && (
              <form onSubmit={handleSave} className="pl-3 border-l-2 border-brand-300 space-y-2 py-1">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Username</label>
                  <input type="text" value={inputUser} onChange={e => setInputUser(e.target.value)}
                    autoCorrect="off" autoCapitalize="off"
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Nuova password <span className="text-gray-400 font-normal">(lascia vuoto per non cambiare)</span>
                  </label>
                  <PwdInput value={inputPwd} onChange={setInputPwd} placeholder="Nuova password" />
                </div>
                {inputPwd && (
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Conferma password</label>
                    <PwdInput value={confirmPwd} onChange={setConfirmPwd} placeholder="Ripeti password" />
                  </div>
                )}
                {formErr && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-1.5">{formErr}</p>}
                <div className="flex gap-2">
                  <button type="submit" className="flex-1 bg-brand-700 text-white text-xs font-bold py-2 rounded-xl hover:bg-brand-800 transition-colors">Salva</button>
                  <button type="button" onClick={closeForm} className="px-3 text-xs text-gray-500 py-2 rounded-xl border border-gray-200 hover:bg-gray-50">Ann.</button>
                </div>
              </form>
            )}
          </div>
        ))}

        {/* Add new form */}
        {formOpen === 'new' && (
          <form onSubmit={handleSave} className="border border-brand-200 rounded-xl p-3 bg-brand-50 space-y-2">
            <p className="text-xs font-bold text-brand-700 mb-1">Nuovo account {roleLabel}</p>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Username</label>
              <input type="text" value={inputUser} onChange={e => setInputUser(e.target.value)}
                placeholder="Es. mario.rossi" autoFocus
                autoCorrect="off" autoCapitalize="off"
                className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Password</label>
              <PwdInput value={inputPwd} onChange={setInputPwd} placeholder="Password" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Conferma password</label>
              <PwdInput value={confirmPwd} onChange={setConfirmPwd} placeholder="Ripeti password" />
            </div>
            {formErr && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-1.5">{formErr}</p>}
            <div className="flex gap-2">
              <button type="submit" className="flex-1 bg-brand-700 text-white text-xs font-bold py-2.5 rounded-xl hover:bg-brand-800 transition-colors">Crea Account</button>
              <button type="button" onClick={closeForm} className="px-3 text-xs text-gray-500 py-2.5 rounded-xl border border-gray-200 hover:bg-gray-50">Ann.</button>
            </div>
          </form>
        )}

        {/* Add button */}
        {formOpen === null && (
          <button type="button" onClick={openAdd}
            className="w-full py-2.5 rounded-xl border-2 border-dashed border-gray-200 text-sm text-gray-400 hover:border-brand-400 hover:text-brand-600 transition-colors font-medium">
            + Aggiungi {roleLabel}
          </button>
        )}
      </div>
    </Card>
  );
};

// ── Main settings page ────────────────────────────────────────────────────────

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { settings, saveSettings } = useAppData();
  const [saved, setSaved] = useState(false);

  const currentUsername = getCredentials()?.username ?? '';
  const [currentPwd, setCurrentPwd] = useState('');
  const [newUsername, setNewUsername] = useState(currentUsername);
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [credMsg, setCredMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleChangeCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredMsg(null);
    if (!newUsername.trim()) { setCredMsg({ type: 'err', text: 'Username non può essere vuoto.' }); return; }
    if (newPwd.length < MIN_PASSWORD) { setCredMsg({ type: 'err', text: `La nuova password deve essere di almeno ${MIN_PASSWORD} caratteri.` }); return; }
    if (newPwd !== confirmPwd) { setCredMsg({ type: 'err', text: 'Le password non coincidono.' }); return; }
    const ok = await changeCredentials(currentPwd, newUsername, newPwd);
    if (!ok) {
      setCredMsg({ type: 'err', text: 'Password attuale errata.' });
    } else {
      setCredMsg({ type: 'ok', text: 'Credenziali aggiornate!' });
      setCurrentPwd(''); setNewPwd(''); setConfirmPwd('');
    }
  };

  const update = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    await saveSettings(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-10 shadow-sm flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-gray-500 hover:text-gray-700 text-xl">←</button>
        <h1 className="text-lg font-bold">Impostazioni</h1>
        {saved && <span className="ml-auto text-xs text-ok-600 font-medium">Salvato ✓</span>}
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">

        {/* Account management */}
        <div>
          <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">Gestione Account</h2>
          <div className="space-y-3">
            <SecurityCard />
            <MultiAccountCard role="coach" />
            <MultiAccountCard role="viewer" />
          </div>
        </div>

        {/* Change admin credentials */}
        <Card title="Credenziali Amministratore">
          <p className="text-xs text-gray-500 mb-3">
            Account attuale: <strong>{currentUsername}</strong>
          </p>
          <form onSubmit={handleChangeCredentials} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Password attuale</label>
              <PwdInput value={currentPwd} onChange={setCurrentPwd} placeholder="Password attuale" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nuovo username</label>
              <input type="text" value={newUsername} onChange={e => setNewUsername(e.target.value)}
                autoCorrect="off" autoCapitalize="off" disabled={isMigratedSession()}
                className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-gray-100 disabled:text-gray-500" />
              {isMigratedSession() && <p className="text-[11px] text-gray-500 mt-1">Con l'accesso sicuro il nome utente resta questo; puoi cambiare la password.</p>}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nuova password</label>
              <PwdInput value={newPwd} onChange={setNewPwd} placeholder="Nuova password" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Conferma nuova password</label>
              <PwdInput value={confirmPwd} onChange={setConfirmPwd} placeholder="Ripeti nuova password" />
            </div>
            {credMsg && (
              <p className={`text-xs px-3 py-2 rounded-xl border ${credMsg.type === 'ok' ? 'bg-ok-50 border-ok-200 text-ok-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
                {credMsg.text}
              </p>
            )}
            <button type="submit"
              className="w-full bg-brand-700 hover:bg-brand-800 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
              Aggiorna Credenziali
            </button>
          </form>
        </Card>

        {/* App settings */}
        <Card title="Deviazione Standard">
          <p className="text-xs text-gray-500 mb-3">Formula usata per il calcolo della deviazione nei risultati.</p>
          <div className="grid grid-cols-2 gap-3">
            {(['sample', 'population'] as const).map(mode => (
              <button key={mode} onClick={() => update({ stdDevMode: mode })}
                className={`py-3 rounded-xl border-2 text-sm font-semibold transition-all
                  ${settings.stdDevMode === mode
                    ? 'bg-brand-600 border-brand-600 text-white'
                    : 'bg-white border-gray-300 text-gray-700 hover:border-brand-400'}`}>
                {mode === 'sample' ? 'Campionaria (n−1)' : 'Popolazione (n)'}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Scala del % Ideale">
          <p className="text-xs text-gray-500 mb-3">Come si calcola il punteggio complessivo (e quindi stelle e classifica). Vale per tutti i test, anche parziali.</p>
          <div className="space-y-2">
            {([
              { v: 'radar', label: 'Area del radar', desc: 'Premia la completezza: tutti i colpi a 7/10 → 49%. Un colpo debole pesa di più.' },
              { v: 'linear', label: 'Media lineare', desc: 'Più intuitiva: tutti i colpi a 7/10 → 70%.' },
            ] as const).map(({ v, label, desc }) => (
              <button key={v} onClick={() => update({ scoreScale: v })}
                className={`w-full text-left py-3 px-4 rounded-xl border-2 transition-all
                  ${settings.scoreScale === v
                    ? 'bg-brand-50 border-brand-500'
                    : 'bg-white border-gray-200 hover:border-brand-300'}`}>
                <div className={`font-semibold text-sm ${settings.scoreScale === v ? 'text-brand-700' : 'text-gray-800'}`}>{label}</div>
                <div className="text-xs text-gray-500 mt-0.5">{desc}</div>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Strategia Precision–Time">
          <p className="text-xs text-gray-500 mb-3">Modalità di calcolo del grafico Precision–Time.</p>
          <div className="space-y-2">
            {([
              { v: 'A', label: 'Strategia A', desc: '10 punti: ogni punto è la media di una serie FH, una BH e una Combined' },
              { v: 'B', label: 'Strategia B', desc: '5 punti: ogni punto è la media di due serie consecutive di FH, BH e Combined (curva più regolare)' },
            ] as const).map(({ v, label, desc }) => (
              <button key={v} onClick={() => update({ precisionTimeStrategy: v })}
                className={`w-full text-left py-3 px-4 rounded-xl border-2 transition-all
                  ${settings.precisionTimeStrategy === v
                    ? 'bg-brand-50 border-brand-500'
                    : 'bg-white border-gray-200 hover:border-brand-300'}`}>
                <div className={`font-semibold text-sm ${settings.precisionTimeStrategy === v ? 'text-brand-700' : 'text-gray-800'}`}>{label}</div>
                <div className="text-xs text-gray-500 mt-0.5">{desc}</div>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Test Killer">
          <p className="text-xs text-gray-500 mb-3">Valori proposti all'inizio di ogni test Killer (si possono cambiare test per test).</p>
          <label className="block mb-3">
            <span className="text-xs font-medium text-gray-600">Palle consecutive da completare</span>
            <input type="number" inputMode="numeric" min={2} max={1000} defaultValue={settings.killerTarget}
              key={`kt-${settings.killerTarget}`}
              onBlur={e => {
                const v = Math.round(Number(e.target.value));
                if (Number.isFinite(v) && v >= 2 && v <= 1000 && v !== settings.killerTarget) update({ killerTarget: v });
                else e.target.value = String(settings.killerTarget);
              }}
              className="mt-1 w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </label>
          <div className="space-y-2">
            {(Object.keys(ZONE_LABELS) as KillerZone[]).map(z => (
              <button key={z} onClick={() => update({ killerZone: z })}
                className={`w-full text-left py-2.5 px-4 rounded-xl border-2 text-sm transition-all ${settings.killerZone === z ? 'bg-brand-50 border-brand-500 font-semibold' : 'bg-white border-gray-200'}`}>
                {ZONE_LABELS[z]}
              </button>
            ))}
            {(Object.keys(DEPTH_LABELS) as KillerDepth[]).map(d => (
              <button key={d} onClick={() => update({ killerDepth: d })}
                className={`w-full text-left py-2.5 px-4 rounded-xl border-2 text-sm transition-all ${settings.killerDepth === d ? 'bg-brand-50 border-brand-500 font-semibold' : 'bg-white border-gray-200'}`}>
                {DEPTH_LABELS[d]}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Match Test" subtitle="Il giocatore deve mettere N palle nella zona; ogni serie non perfetta è un punto per il campo.">
          <NumberSetting label="Palle che il giocatore deve mettere dentro" value={settings.matchPlayerTarget} min={10} max={1000}
            onSave={v => update({ matchPlayerTarget: v })} />
          <p className="text-xs font-medium text-gray-600 mt-4 mb-1">Il campo vince a… (handicap di partenza per categoria)</p>
          <div className="grid grid-cols-4 gap-2">
            {CATEGORY_OPTIONS.map(o => (
              <NumberSetting key={o.value} label={o.label} value={settings.matchCourtTargets[o.value]} min={1} max={100} compact
                onSave={v => update({ matchCourtTargets: { ...settings.matchCourtTargets, [o.value]: v } })} />
            ))}
          </div>
          <p className="text-xs font-medium text-gray-600 mt-4 mb-1">Match simulato sui test: la serie vale il punto da…</p>
          <div className="grid grid-cols-4 gap-2">
            {CATEGORY_OPTIONS.map(o => (
              <NumberSetting key={o.value} label={o.label} value={settings.matchGameThresholds[o.value]} min={1} max={10} compact suffix="/10"
                onSave={v => update({ matchGameThresholds: { ...settings.matchGameThresholds, [o.value]: v } })} />
            ))}
          </div>
        </Card>

        <Card title="Zone bersaglio predefinite" subtitle="Le zone da cui parte ogni test, per categoria. Nel test si possono cambiare giocatore per giocatore.">
          <ZoneDefaultsEditor settings={settings} onSave={update} />
        </Card>

        <Card title="Test con zone personalizzate">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={settings.includeCustomZones}
              onChange={e => update({ includeCustomZones: e.target.checked })} />
            <span className="text-sm text-gray-700">
              Contali anche in classifiche, obiettivi di categoria e confronto con il gruppo.
              <span className="block text-xs text-gray-500 mt-0.5">
                Spento: contano solo i test con le zone predefinite della categoria. La scheda del giocatore li mostra sempre, segnalati.
              </span>
            </span>
          </label>
        </Card>

        <Card title="Obiettivi di categoria">
          <p className="text-xs text-gray-500 mb-3">
            Media dei colpi (su 10) da raggiungere in una categoria per essere pronto alla successiva.
            In % viene convertita con la scala scelta sopra.
          </p>
          <div className="space-y-2">
            {CATEGORY_OPTIONS.map(o => {
              const v = settings.promotionTargets[o.value];
              return (
                <div key={o.value} className="flex items-center gap-3">
                  <span className="w-20 text-sm font-semibold">{o.label}</span>
                  <input type="number" step={0.1} min={1} max={10} defaultValue={v} key={`pt-${o.value}-${v}`}
                    onBlur={e => {
                      const n = Math.round(Number(e.target.value) * 10) / 10;
                      if (Number.isFinite(n) && n >= 1 && n <= 10 && n !== v) {
                        update({ promotionTargets: { ...settings.promotionTargets, [o.value]: n } });
                      } else e.target.value = String(v);
                    }}
                    className="w-20 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
                  <span className="text-xs text-gray-500">= {targetPercent(v, settings.scoreScale).toFixed(0)}%</span>
                </div>
              );
            })}
          </div>
          <label className="flex items-center gap-3 mt-4">
            <span className="text-sm text-gray-700 flex-1">Test consecutivi sopra l'obiettivo richiesti</span>
            <select value={settings.promotionConsecutive} onChange={e => update({ promotionConsecutive: Number(e.target.value) })}
              className="border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white">
              {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </Card>

        <Button variant="secondary" className="w-full justify-center" onClick={() => navigate('/')}>
          ← Torna alla Home
        </Button>
      </div>
    </div>
  );
};

/** Integer field saved on blur; invalid input snaps back to the stored value. */
const NumberSetting: React.FC<{
  label: string; value: number; min: number; max: number; onSave: (v: number) => void; compact?: boolean; suffix?: string;
}> = ({ label, value, min, max, onSave, compact, suffix }) => (
  <label className="block">
    <span className={`font-medium text-gray-600 ${compact ? 'text-[11px]' : 'text-xs'}`}>{label}{suffix ? ` (${suffix})` : ''}</span>
    <input type="number" inputMode="numeric" min={min} max={max} defaultValue={value} key={`${label}-${value}`}
      onBlur={e => {
        const v = Math.round(Number(e.target.value));
        if (Number.isFinite(v) && v >= min && v <= max && v !== value) onSave(v);
        else e.target.value = String(value);
      }}
      className="mt-1 w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
  </label>
);
