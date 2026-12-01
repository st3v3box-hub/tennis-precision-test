import { CourtLines } from '../components/brand/CourtLines';
import React, { useState, useEffect } from 'react';
import { isFirstRun, loginDetailed, migrateWithNewPassword, setupAccount, MIN_PASSWORD } from '../lib/auth';

interface Props {
  onSuccess: () => void;
}

const EyeIcon: React.FC<{ visible: boolean }> = ({ visible }) =>
  visible ? (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
    </svg>
  ) : (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
    </svg>
  );

const PasswordInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  id?: string;
}> = ({ value, onChange, placeholder = 'Password', id }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="current-password"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className="w-full border border-gray-300 rounded-xl px-4 py-3 pr-12 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
      <button
        type="button"
        onClick={() => setShow(s => !s)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
        tabIndex={-1}
        aria-label={show ? 'Nascondi password' : 'Mostra password'}
      >
        <EyeIcon visible={show} />
      </button>
    </div>
  );
};

export const LoginPage: React.FC<Props> = ({ onSuccess }) => {
  const [firstRun, setFirstRun] = useState(false);

  useEffect(() => {
    isFirstRun().then(setFirstRun).catch(() => setFirstRun(false));
  }, []);

  const isSecure =
    typeof window !== 'undefined' &&
    (window.isSecureContext ||
      window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  /** Old password shorter than 6 characters: ask for a new one once */
  const [needNew, setNeedNew] = useState(false);
  const [newPwd, setNewPwd] = useState('');
  const [newPwd2, setNewPwd2] = useState('');

  const handleNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPwd.length < MIN_PASSWORD) { setError(`La nuova password deve avere almeno ${MIN_PASSWORD} caratteri.`); return; }
    if (newPwd !== newPwd2) { setError('Le due password non coincidono.'); return; }
    try {
      setLoading(true);
      const r = await migrateWithNewPassword(username, password, newPwd);
      setLoading(false);
      if (r.ok) { onSuccess(); return; }
      setError('Non è stato possibile aggiornare la password. Riprova.');
    } catch {
      setLoading(false);
      setError('Errore di connessione. Riprova.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password) {
      setError('Inserisci username e password.');
      return;
    }
    if (!isSecure) {
      setError('Connessione non sicura. Apri l\'app tramite HTTPS.');
      return;
    }

    try {
      setLoading(true);

      // 1. Try login first
      const res = await loginDetailed(username, password);
      setLoading(false);

      if (res.ok) {
        onSuccess();
        return;
      }
      if (res.reason === 'needs_new_password') {
        setNeedNew(true);
        return;
      }

      // 2. If no account exists → auto-create admin
      const first = await isFirstRun();
      if (first) {
        if (password.length < MIN_PASSWORD) {
          setError(`La password deve essere di almeno ${MIN_PASSWORD} caratteri.`);
          return;
        }
        setLoading(true);
        await setupAccount(username.trim(), password);
        setLoading(false);
        onSuccess();
        return;
      }

      // 3. Wrong credentials
      setError('Username o password errati.');
    } catch (err) {
      setLoading(false);
      console.error('Auth error:', err);
      if (!window.isSecureContext) {
        setError('Connessione non sicura. Apri l\'app tramite HTTPS.');
      } else {
        setError('Errore durante l\'accesso. Riprova.');
      }
    }
  };

  return (
    <div className="min-h-screen court-surface flex flex-col items-center justify-center px-4 relative overflow-hidden">
      <CourtLines className="absolute inset-0 w-full h-full opacity-[0.12] pointer-events-none" />
      <div className="w-full max-w-sm relative">
        {/* Logo + title */}
        <div className="flex flex-col items-center mb-8">
          <img src="./logo.png" alt="Gladiators Training" className="w-32 h-32 mb-5 drop-shadow-[0_10px_30px_rgba(0,0,0,0.45)]" />
          <p className="text-chalk/70 text-sm">Gladiators Training</p>
          <h1 className="text-[2.1rem] leading-none font-display font-extrabold text-white mt-1">Tennis Precision Test</h1>
          <p className="text-chalk/80 text-sm mt-1">
            {firstRun ? 'Primo accesso — configura le credenziali' : 'Accedi per continuare'}
          </p>
        </div>

        {/* Non-secure context warning */}
        {!isSecure && (
          <div className="mb-4 bg-red-500 text-white text-xs font-medium px-4 py-3 rounded-2xl">
            Connessione non sicura (HTTP). L'app richiede HTTPS per funzionare correttamente.
          </div>
        )}

        {/* First-run info */}
        {firstRun && isSecure && (
          <div className="mb-4 bg-white/10 text-chalk text-xs px-4 py-3 rounded-2xl border border-brand-400">
            Inserisci le credenziali che vuoi usare su questo dispositivo. Se hai già un account su un altro dispositivo, usa le stesse credenziali.
          </div>
        )}

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-xl p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-5">{needNew ? 'Nuova password' : 'Accesso'}</h2>

          {needNew ? (
            <form onSubmit={handleNewPassword} className="space-y-4">
              <p className="text-sm text-gray-600">
                Abbiamo reso l'accesso più sicuro: la password ora deve avere almeno {MIN_PASSWORD} caratteri.
                Scegline una nuova, la userai da ora in poi.
              </p>
              <PasswordInput value={newPwd} onChange={setNewPwd} placeholder="Nuova password" id="newpwd" />
              <PasswordInput value={newPwd2} onChange={setNewPwd2} placeholder="Ripeti la nuova password" id="newpwd2" />
              {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
              <button type="submit" disabled={loading}
                className="w-full bg-brand-700 hover:bg-brand-800 disabled:opacity-60 text-white font-bold py-3 rounded-xl transition-colors text-sm">
                {loading ? '...' : 'Salva ed entra'}
              </button>
              <button type="button" onClick={() => { setNeedNew(false); setError(''); setNewPwd(''); setNewPwd2(''); }}
                className="w-full text-sm text-gray-500 underline">Indietro</button>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Username</label>
              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="Es. info@gladiatorstraining.com"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
              <PasswordInput
                value={password}
                onChange={setPassword}
                placeholder="Password"
                id="password"
              />
            </div>

            {error && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !isSecure}
              className="w-full bg-brand-700 hover:bg-brand-800 disabled:opacity-60 text-white font-bold py-3 rounded-xl transition-colors text-sm"
            >
              {loading ? '...' : 'Accedi'}
            </button>
          </form>
          )}
        </div>

        {firstRun && isSecure && (
          <p className="text-center text-chalk/60 text-xs mt-4">
            I dati vengono sincronizzati nel cloud su tutti i dispositivi.
          </p>
        )}
      </div>
    </div>
  );
};
