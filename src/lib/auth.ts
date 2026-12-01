/**
 * Login and accounts.
 *
 * Phase 0 (security): accounts move to Firebase Authentication, same username and password.
 *  - Each user is migrated on their first login after the update: the old password check
 *    (hash in `accounts`) is done once, then a Firebase account is created with the same
 *    password, a `roles/{uid}` document records the role, and the hash is deleted.
 *  - From then on the login goes through Firebase only.
 *  - When everybody is migrated and confirmed by the admin, the Firestore rules
 *    (firestore.rules) allow data only to confirmed users: the link alone is no longer enough.
 * While Email/Password sign-in is not enabled in the Firebase console, everything keeps
 * working the old way (nobody can be locked out by this code).
 */
import { collection, doc, setDoc, deleteDoc, getDocs, getDoc } from 'firebase/firestore';
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, signInAnonymously,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword, getAuth,
} from 'firebase/auth';
import { initializeApp, deleteApp } from 'firebase/app';
import { db, auth, firebaseConfig } from './firebase';

const SESSION_KEY = 'tpt_session';
const SESSION_USER_KEY = 'tpt_session_user';
const SALT = 'tpt_2024_precision';

// Legacy localStorage keys (for one-time migration)
const ACCOUNTS_KEY = 'tpt_accounts';
const LEGACY_ADMIN_KEY = 'tpt_credentials';
const LEGACY_COACH_KEY = 'tpt_cred_coach';
const LEGACY_VIEWER_KEY = 'tpt_cred_viewer';

/** Firebase passwords need at least 6 characters */
export const MIN_PASSWORD = 6;

export type UserRole = 'admin' | 'coach' | 'viewer';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Amministratore',
  coach: 'Maestro',
  viewer: 'Genitore / Allievo',
};

export interface Account {
  id: string;
  username: string;
  /** Old login only: removed once the user is migrated to Firebase */
  passwordHash?: string;
  role: UserRole;
  /** Firebase user id, once migrated */
  uid?: string;
  email?: string;
}

/** roles/{uid}: what the Firestore rules read */
export interface RoleDoc {
  username: string;
  role: UserRole;
  accountId: string;
  /** Set by the admin; only confirmed users get data once the rules are published */
  confirmed: boolean;
  migratedAt: string;
}

export type AccountStatus = 'legacy' | 'pending' | 'active';

/** @deprecated kept for backward compat */
export interface StoredCredentials {
  username: string;
  passwordHash: string;
}

// ── internal helpers ──────────────────────────────────────────────────────────

function genId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/** Login email of a username: real addresses are kept, other names get an internal address */
export function emailFor(username: string): string {
  const u = username.trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return u;
  const slug = u.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'utente';
  return `${slug}@utenti.gladiatorstraining.com`;
}

const errCode = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '');

/** Reads accounts from localStorage only — used for one-time migration. */
function loadLocalAccounts(): Account[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (raw) return JSON.parse(raw) as Account[];
  } catch { /* fall through */ }

  const migrated: Account[] = [];
  const legacyMap: [string, UserRole][] = [
    [LEGACY_ADMIN_KEY, 'admin'],
    [LEGACY_COACH_KEY, 'coach'],
    [LEGACY_VIEWER_KEY, 'viewer'],
  ];
  for (const [key, role] of legacyMap) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const creds = JSON.parse(raw) as StoredCredentials;
      migrated.push({ id: genId(), username: creds.username, passwordHash: creds.passwordHash, role });
    } catch { /* skip */ }
  }
  if (migrated.length > 0) {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(migrated));
    localStorage.removeItem(LEGACY_ADMIN_KEY);
    localStorage.removeItem(LEGACY_COACH_KEY);
    localStorage.removeItem(LEGACY_VIEWER_KEY);
  }
  return migrated;
}

/** Loads accounts from Firestore, migrating from localStorage on first run. Throws when not allowed. */
async function loadAccounts(): Promise<Account[]> {
  const snap = await getDocs(collection(db, 'accounts'));
  if (!snap.empty) {
    return snap.docs.map(d => d.data() as Account);
  }

  // Empty result from the offline cache says nothing about the server: don't migrate
  // (a write would just sit in the queue and could duplicate accounts later).
  if (snap.metadata.fromCache) return [];

  // Firestore empty — migrate from localStorage
  const local = loadLocalAccounts();
  if (local.length > 0) {
    await Promise.all(local.map(acc => setDoc(doc(db, 'accounts', acc.id), acc)));
  }
  return local;
}

function setAuthenticated(role: UserRole, username: string): void {
  sessionStorage.setItem(SESSION_KEY, role);
  sessionStorage.setItem(SESSION_USER_KEY, username);
}

const isRealUser = () => !!auth.currentUser && !auth.currentUser.isAnonymous;

/** Back to an anonymous session (login page, old accounts during the transition) */
async function resetToAnonymous() {
  try { await signOut(auth); } catch { /* ignore */ }
  try { await signInAnonymously(auth); } catch { /* offline or disabled: ignore */ }
}

/** Account doc without the password hash */
function withoutHash(a: Account, extra: Partial<Account>): Account {
  const { passwordHash: _drop, ...rest } = a;
  void _drop;
  return { ...rest, ...extra };
}

/** Creates the Firebase user of an old account, records its role and deletes the hash */
async function migrate(match: Account, password: string): Promise<'ok' | 'weak' | 'unavailable'> {
  try {
    const cred = await createUserWithEmailAndPassword(auth, emailFor(match.username), password);
    const uid = cred.user.uid;
    const role: RoleDoc = {
      username: match.username, role: match.role, accountId: match.id,
      // The admin confirms the others from Impostazioni; the admin account confirms itself
      confirmed: match.role === 'admin',
      migratedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'roles', uid), role);
    await setDoc(doc(db, 'accounts', match.id), withoutHash(match, { uid, email: emailFor(match.username) }));
    return 'ok';
  } catch (e) {
    const code = errCode(e);
    if (code === 'auth/weak-password') return 'weak';
    // operation-not-allowed (Email/Password not enabled yet), email-already-in-use, network…
    console.warn('Account migration skipped:', code || e);
    return 'unavailable';
  }
}

// ── exports ───────────────────────────────────────────────────────────────────

export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + SALT);
  const buffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getCurrentRole(): UserRole | null {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  if (raw === '1') return 'admin';
  if (raw === 'admin' || raw === 'coach' || raw === 'viewer') return raw as UserRole;
  return null;
}

export function isAuthenticated(): boolean {
  return getCurrentRole() !== null;
}

export function getCredentials(): StoredCredentials | null {
  const role = getCurrentRole();
  if (!role) return null;
  const username = sessionStorage.getItem(SESSION_USER_KEY);
  if (username) return { username, passwordHash: '' };
  return null;
}

export async function hasAccount(role: UserRole): Promise<boolean> {
  const accounts = await loadAccounts();
  return accounts.some(a => a.role === role);
}

/** True only when the server says there is no admin yet (never when reading is not allowed) */
export async function isFirstRun(): Promise<boolean> {
  try {
    return !(await hasAccount('admin'));
  } catch {
    return false;
  }
}

export function logout(): void {
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_USER_KEY);
  // Closes the Firebase session too, so the device keeps no access after "Esci"
  if (isRealUser()) void resetToAnonymous();
}

export function can(action: 'createTest' | 'editPlayers' | 'manageAccounts'): boolean {
  const role = getCurrentRole();
  if (!role) return false;
  if (role === 'admin') return true;
  if (role === 'coach') return action === 'createTest' || action === 'editPlayers';
  return false;
}

export type LoginResult =
  | { ok: true; role: UserRole }
  | { ok: false; reason: 'wrong' }
  /** Old password accepted but shorter than 6 characters: a new one is needed to move to Firebase */
  | { ok: false; reason: 'needs_new_password' };

export async function loginDetailed(username: string, password: string): Promise<LoginResult> {
  // 1. Firebase (migrated users)
  try {
    const cred = await signInWithEmailAndPassword(auth, emailFor(username), password);
    const snap = await getDoc(doc(db, 'roles', cred.user.uid));
    if (snap.exists()) {
      const r = snap.data() as RoleDoc;
      setAuthenticated(r.role, r.username);
      return { ok: true, role: r.role };
    }
    // Signed in but no role recorded (should not happen): not allowed in
    await resetToAnonymous();
    return { ok: false, reason: 'wrong' };
  } catch {
    /* not migrated yet, wrong password, or Firebase login not enabled: try the old way */
  }

  // 2. Old accounts (only those not migrated yet)
  let accounts: Account[] = [];
  try { accounts = await loadAccounts(); } catch { return { ok: false, reason: 'wrong' }; }
  const hash = await hashPassword(password);
  const match = accounts.find(
    a => !a.uid && a.passwordHash && a.username.toLowerCase() === username.trim().toLowerCase() && a.passwordHash === hash,
  );
  if (!match) return { ok: false, reason: 'wrong' };

  const res = await migrate(match, password);
  if (res === 'weak') return { ok: false, reason: 'needs_new_password' };
  setAuthenticated(match.role, match.username);
  return { ok: true, role: match.role };
}

/** Old account with a short password: checks the old one again and moves to Firebase with the new one */
export async function migrateWithNewPassword(username: string, oldPassword: string, newPassword: string): Promise<LoginResult> {
  if (newPassword.length < MIN_PASSWORD) return { ok: false, reason: 'needs_new_password' };
  const accounts = await loadAccounts();
  const hash = await hashPassword(oldPassword);
  const match = accounts.find(a => !a.uid && a.username.toLowerCase() === username.trim().toLowerCase() && a.passwordHash === hash);
  if (!match) return { ok: false, reason: 'wrong' };
  const res = await migrate(match, newPassword);
  if (res === 'unavailable') {
    // Firebase not ready: keep the old login, with the new password
    await setDoc(doc(db, 'accounts', match.id), { ...match, passwordHash: await hashPassword(newPassword) });
  }
  setAuthenticated(match.role, match.username);
  return { ok: true, role: match.role };
}

/** @deprecated use loginDetailed */
export async function login(username: string, password: string): Promise<UserRole | null> {
  const r = await loginDetailed(username, password);
  return r.ok ? r.role : null;
}

export async function setupAccount(username: string, password: string): Promise<void> {
  const id = genId();
  const acc: Account = { id, username: username.trim(), passwordHash: await hashPassword(password), role: 'admin' };
  await setDoc(doc(db, 'accounts', id), acc);
  await migrate(acc, password);
  setAuthenticated('admin', username.trim());
}

/**
 * Own password change. Migrated users change it in Firebase (username stays the same,
 * since it is the login). Old accounts keep the previous behaviour.
 */
export async function changeCredentials(
  currentPassword: string,
  newUsername: string,
  newPassword: string,
): Promise<boolean> {
  try {
    const sessionUser = sessionStorage.getItem(SESSION_USER_KEY) ?? '';
    if (isRealUser() && auth.currentUser?.email) {
      await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, currentPassword));
      await updatePassword(auth.currentUser, newPassword);
      return true;
    }
    const hash = await hashPassword(currentPassword);
    const accounts = await loadAccounts();
    const target = accounts.find(
      a => a.username.toLowerCase() === sessionUser.toLowerCase() && a.passwordHash === hash,
    );
    if (!target) return false;
    const updated: Account = { ...target, username: newUsername.trim(), passwordHash: await hashPassword(newPassword) };
    await setDoc(doc(db, 'accounts', target.id), updated);
    sessionStorage.setItem(SESSION_USER_KEY, newUsername.trim());
    return true;
  } catch {
    return false;
  }
}

/** True when the current user logs in through Firebase (username can no longer be changed) */
export const isMigratedSession = () => isRealUser();

// ── Account management (admin) ───────────────────────────────────────────────

export interface ManagedAccount {
  id: string;
  username: string;
  role: UserRole;
  status: AccountStatus;
  uid?: string;
}

/** Accounts with their migration status */
export async function listAccounts(): Promise<ManagedAccount[]> {
  const accounts = await loadAccounts();
  let roles = new Map<string, RoleDoc>();
  try {
    const snap = await getDocs(collection(db, 'roles'));
    roles = new Map(snap.docs.map(d => [d.id, d.data() as RoleDoc]));
  } catch { /* not readable: statuses from accounts only */ }
  return accounts.map(a => ({
    id: a.id, username: a.username, role: a.role, uid: a.uid,
    status: !a.uid ? 'legacy' : roles.get(a.uid)?.confirmed ? 'active' : 'pending',
  }));
}

export async function getAccountsByRole(role: UserRole): Promise<ManagedAccount[]> {
  return (await listAccounts()).filter(a => a.role === role);
}

export async function confirmAccount(uid: string): Promise<void> {
  const snap = await getDoc(doc(db, 'roles', uid));
  if (snap.exists()) await setDoc(doc(db, 'roles', uid), { ...(snap.data() as RoleDoc), confirmed: true });
}

/** Creates a Firebase user without logging the admin out (separate app instance) */
async function createFirebaseUser(email: string, password: string): Promise<string> {
  const second = initializeApp(firebaseConfig, `create-${Date.now()}`);
  try {
    const cred = await createUserWithEmailAndPassword(getAuth(second), email, password);
    return cred.user.uid;
  } finally {
    await deleteApp(second).catch(() => undefined);
  }
}

export type UpsertResult = { ok: true } | { ok: false; error: string };

export async function upsertAccount(
  role: 'coach' | 'viewer',
  username: string,
  password: string,
  id?: string,
): Promise<UpsertResult> {
  const accounts = await loadAccounts();
  const name = username.trim();

  if (id) {
    const existing = accounts.find(a => a.id === id);
    if (!existing) return { ok: false, error: 'Account non trovato.' };
    if (existing.uid) return { ok: false, error: 'Questo account usa già il nuovo accesso: nome e password li cambia l\'utente dalle sue Impostazioni.' };
    const updated: Account = { ...existing, username: name, ...(password ? { passwordHash: await hashPassword(password) } : {}) };
    await setDoc(doc(db, 'accounts', id), updated);
    return { ok: true };
  }

  if (accounts.some(a => a.username.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'Esiste già un account con questo nome.' };
  if (password.length < MIN_PASSWORD) return { ok: false, error: `La password deve avere almeno ${MIN_PASSWORD} caratteri.` };

  const newId = genId();
  try {
    const uid = await createFirebaseUser(emailFor(name), password);
    const roleDoc: RoleDoc = { username: name, role, accountId: newId, confirmed: true, migratedAt: new Date().toISOString() };
    await setDoc(doc(db, 'roles', uid), roleDoc);
    await setDoc(doc(db, 'accounts', newId), { id: newId, username: name, role, uid, email: emailFor(name) } satisfies Account);
    return { ok: true };
  } catch (e) {
    const code = errCode(e);
    if (code === 'auth/email-already-in-use') return { ok: false, error: 'Questo nome è già stato usato in passato: scegline un altro (per esempio con il cognome).' };
    if (code !== 'auth/operation-not-allowed') return { ok: false, error: 'Creazione non riuscita: controlla la connessione e riprova.' };
    // Firebase login not enabled yet: old-style account, migrated at its first login
    await setDoc(doc(db, 'accounts', newId), { id: newId, username: name, passwordHash: await hashPassword(password), role } satisfies Account);
    return { ok: true };
  }
}

/** Removes the account and its role: without a role the Firebase user has no access */
export async function removeAccount(id: string): Promise<void> {
  const accounts = await loadAccounts();
  const target = accounts.find(a => a.id === id);
  if (!target || target.role === 'admin') return;
  if (target.uid) await deleteDoc(doc(db, 'roles', target.uid)).catch(() => undefined);
  await deleteDoc(doc(db, 'accounts', id));
}
