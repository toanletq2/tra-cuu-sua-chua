import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  ACCESS_LIMITS,
  AccessSettingsConfig,
  StaffAccount,
  StaffPermissions,
  StoredPasswordSession,
  SubAdminAccount,
} from '../types';
import { saveAccessSettingsCache } from './cache';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export const DEFAULT_STAFF_PASSWORD = '123456';
const ACCESS_SESSION_STORAGE_KEY = 'pricecheck_access_session_v1';
const ACCESS_CONFIG_COLLECTION = 'access_settings';
const ACCESS_CONFIG_DOC_ID = 'config';

let knownAccessDocExists: boolean | null = null;

export const DEFAULT_SHARED_STAFF_PERMISSIONS: StaffPermissions = {
  canViewIphone: true,
  canViewAndroid: true,
  canViewWholesaleCost: false,
  canViewSupplierName: false,
};

export const FULL_ADMIN_PERMISSIONS: StaffPermissions = {
  canViewIphone: true,
  canViewAndroid: true,
  canViewWholesaleCost: true,
  canViewSupplierName: true,
};

export const DEFAULT_ACCESS_SETTINGS: AccessSettingsConfig = {
  staff_password: DEFAULT_STAFF_PASSWORD,
  sub_admins: [],
  sub_admin_keys: [],
  staff_accounts: [],
  updatedAt: null,
  existsInDb: false,
};

export function normalizeStaffPermissions(
  raw: Partial<StaffPermissions> | Record<string, unknown> | null | undefined
): StaffPermissions {
  const canViewIphone = Boolean(raw && 'canViewIphone' in raw ? raw.canViewIphone : true);
  const canViewAndroid = Boolean(raw && 'canViewAndroid' in raw ? raw.canViewAndroid : true);
  const canViewWholesaleCost =
    canViewAndroid && Boolean(raw && 'canViewWholesaleCost' in raw ? raw.canViewWholesaleCost : false);
  const canViewSupplierName =
    canViewAndroid && Boolean(raw && 'canViewSupplierName' in raw ? raw.canViewSupplierName : false);
  return {
    canViewIphone,
    canViewAndroid,
    canViewWholesaleCost,
    canViewSupplierName,
  };
}

// Module-level active Sub-Admin write key (kept in memory; cleared immediately on sign-out or revocation)
let activeSubAdminWriteKey: string | null = null;

export function setActiveSubAdminWriteKey(key: string | null): void {
  activeSubAdminWriteKey = key;
}

export function isUsingSubAdminWriteKey(): boolean {
  return !auth.currentUser?.uid && Boolean(activeSubAdminWriteKey);
}

/**
 * Returns the authorized writer actor ID for Firestore mutations:
 * - Primary Admin (Google Auth): Firebase Auth UID
 * - Sub-Admin (password session): SHA-256 derived sub-admin key verified against access_settings/config.sub_admin_keys
 */
export function requireWriteActorId(): string {
  const firebaseUid = auth.currentUser?.uid;
  if (firebaseUid) {
    return firebaseUid;
  }
  if (activeSubAdminWriteKey) {
    return activeSubAdminWriteKey;
  }
  throw new Error('Bạn cần đăng nhập quyền Quản trị hoặc Admin phụ để thực hiện thao tác này.');
}

function toDateOrNull(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

/**
 * Pure-TS SHA-256 fallback in case Web Crypto SubtleCrypto is unavailable in non-HTTPS preview contexts.
 */
function sha256FallbackHex(input: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Deterministically derives a Firestore-safe sub-admin write key (`sa_<32-hex>`) from { id, password }.
 */
export async function computeSubAdminKey(id: string, password: string): Promise<string> {
  const material = `pcpro-subadmin-v1:${id}:${password}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(material)
      );
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `sa_${hex.slice(0, 32)}`;
    }
  } catch {
    // Fallback below
  }
  return `sa_${sha256FallbackHex(material).slice(0, 32)}`;
}

/**
 * Generate a safe Firestore-compliant ID (`^[a-zA-Z0-9_-]+$`) for a new Sub-Admin account.
 */
export function createSubAdminId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `sub_${Date.now().toString(36)}_${rand}`;
}

/**
 * Generate a safe Firestore-compliant ID (`^[a-zA-Z0-9_-]+$`) for a new Staff account.
 */
export function createStaffAccountId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `stf_${Date.now().toString(36)}_${rand}`;
}

/**
 * Subscribe to singleton /access_settings/config in real time.
 * Falls back to DEFAULT_ACCESS_SETTINGS (staff_password = '123456') when doc has not yet been created.
 * Automatically persists latest config to localStorage so offline / quota-exhausted sessions keep working.
 */
export function subscribeAccessSettings(
  onData: (config: AccessSettingsConfig, meta?: { fromCache: boolean }) => void,
  onError?: (err: Error) => void
): () => void {
  const path = `${ACCESS_CONFIG_COLLECTION}/${ACCESS_CONFIG_DOC_ID}`;
  const ref = doc(db, ACCESS_CONFIG_COLLECTION, ACCESS_CONFIG_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        if (!snap.metadata.fromCache) {
          knownAccessDocExists = false;
        }
        const fallback = { ...DEFAULT_ACCESS_SETTINGS };
        saveAccessSettingsCache(fallback);
        onData(fallback, { fromCache: snap.metadata.fromCache });
        return;
      }
      knownAccessDocExists = true;
      const data = snap.data();
      const rawSubs = Array.isArray(data.sub_admins) ? data.sub_admins : [];
      const subAdmins: SubAdminAccount[] = rawSubs
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          id: String(item.id || '').trim(),
          name: String(item.name || '').trim(),
          password: String(item.password || ''),
        }))
        .filter((item) => item.id.length > 0 && item.name.length > 0 && item.password.length > 0);

      const subAdminKeys: string[] = Array.isArray(data.sub_admin_keys)
        ? data.sub_admin_keys.map(String)
        : [];

      const rawStaffAccounts = Array.isArray(data.staff_accounts) ? data.staff_accounts : [];
      const staffAccounts: StaffAccount[] = rawStaffAccounts
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          id: String(item.id || '').trim(),
          name: String(item.name || '').trim(),
          password: String(item.password || ''),
          permissions: normalizeStaffPermissions(
            item.permissions && typeof item.permissions === 'object'
              ? (item.permissions as Record<string, unknown>)
              : undefined
          ),
        }))
        .filter((item) => item.id.length > 0 && item.name.length > 0 && item.password.length > 0);

      const nextConfig: AccessSettingsConfig = {
        staff_password:
          typeof data.staff_password === 'string' && data.staff_password.length > 0
            ? data.staff_password
            : DEFAULT_STAFF_PASSWORD,
        sub_admins: subAdmins,
        sub_admin_keys: subAdminKeys,
        staff_accounts: staffAccounts,
        updatedAt: toDateOrNull(data.updatedAt),
        updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
        existsInDb: true,
      };
      saveAccessSettingsCache(nextConfig);
      onData(nextConfig, { fromCache: snap.metadata.fromCache });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Primary Admin ONLY: Save updated staff_password and sub_admins to /access_settings/config.
 * Enforces strict validation, uniqueness across all passwords, and computes sub_admin_keys atomically.
 */
export async function saveAccessSettings(input: {
  staff_password: string;
  sub_admins: SubAdminAccount[];
  staff_accounts?: StaffAccount[];
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Chỉ tài khoản Admin chính (Gmail) mới có quyền thay đổi mật khẩu.');
  }

  const cleanStaffPassword = input.staff_password.trim();
  if (
    cleanStaffPassword.length < ACCESS_LIMITS.PASSWORD_MIN ||
    cleanStaffPassword.length > ACCESS_LIMITS.PASSWORD_MAX
  ) {
    throw new Error(
      `Mật khẩu Nhân viên phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
    );
  }

  if (input.sub_admins.length > ACCESS_LIMITS.SUB_ADMINS_MAX) {
    throw new Error(`Tối đa ${ACCESS_LIMITS.SUB_ADMINS_MAX} tài khoản Admin phụ.`);
  }

  const rawStaffList = input.staff_accounts ?? [];
  if (rawStaffList.length > ACCESS_LIMITS.STAFF_ACCOUNTS_MAX) {
    throw new Error(`Tối đa ${ACCESS_LIMITS.STAFF_ACCOUNTS_MAX} tài khoản Nhân viên.`);
  }

  const seenPasswords = new Set<string>([cleanStaffPassword]);
  const cleanSubAdmins: SubAdminAccount[] = [];
  for (const sub of input.sub_admins) {
    const id = sub.id.trim();
    const name = sub.name.trim().slice(0, ACCESS_LIMITS.SUB_ADMIN_NAME_MAX);
    const password = sub.password.trim();

    if (!id || !name) {
      throw new Error('Tên gợi nhớ của Admin phụ không được để trống.');
    }
    if (
      password.length < ACCESS_LIMITS.PASSWORD_MIN ||
      password.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      throw new Error(
        `Mật khẩu Admin phụ "${name}" phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
    }
    if (seenPasswords.has(password)) {
      throw new Error(
        `Mật khẩu của "${name}" bị trùng với mật khẩu khác trong hệ thống.`
      );
    }
    seenPasswords.add(password);
    cleanSubAdmins.push({ id, name, password });
  }

  const cleanStaffAccounts: StaffAccount[] = [];
  for (const stf of rawStaffList) {
    const id = stf.id.trim();
    const name = stf.name.trim().slice(0, ACCESS_LIMITS.STAFF_NAME_MAX);
    const password = stf.password.trim();

    if (!id || !name) {
      throw new Error('Tên nhân viên không được để trống.');
    }
    if (
      password.length < ACCESS_LIMITS.PASSWORD_MIN ||
      password.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      throw new Error(
        `Mật khẩu Nhân viên "${name}" phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
    }
    if (seenPasswords.has(password)) {
      throw new Error(
        `Mật khẩu của nhân viên "${name}" bị trùng với mật khẩu khác trong hệ thống.`
      );
    }
    seenPasswords.add(password);
    cleanStaffAccounts.push({
      id,
      name,
      password,
      permissions: normalizeStaffPermissions(stf.permissions),
    });
  }

  const subAdminKeys = await Promise.all(
    cleanSubAdmins.map((sub) => computeSubAdminKey(sub.id, sub.password))
  );

  const path = `${ACCESS_CONFIG_COLLECTION}/${ACCESS_CONFIG_DOC_ID}`;
  const ref = doc(db, ACCESS_CONFIG_COLLECTION, ACCESS_CONFIG_DOC_ID);

  try {
    const exists =
      knownAccessDocExists !== null
        ? knownAccessDocExists
        : (await getDoc(ref)).exists();
    const payload = {
      staff_password: cleanStaffPassword,
      sub_admins: cleanSubAdmins,
      sub_admin_keys: subAdminKeys,
      staff_accounts: cleanStaffAccounts,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };

    if (exists) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
      knownAccessDocExists = true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Verify a password typed on the lock screen against current AccessSettingsConfig.
 */
export function verifyPasswordAgainstConfig(
  enteredPassword: string,
  config: AccessSettingsConfig
):
  | { role: 'staff'; password: string; staffAccount?: StaffAccount }
  | { role: 'sub_admin'; subAdmin: SubAdminAccount }
  | null {
  const trimmed = enteredPassword.trim();
  if (!trimmed) return null;

  if (trimmed === config.staff_password) {
    return { role: 'staff', password: trimmed };
  }

  const matchedStaff = config.staff_accounts.find((stf) => stf.password === trimmed);
  if (matchedStaff) {
    return { role: 'staff', password: trimmed, staffAccount: matchedStaff };
  }

  const matchedSub = config.sub_admins.find((sub) => sub.password === trimmed);
  if (matchedSub) {
    return { role: 'sub_admin', subAdmin: matchedSub };
  }

  return null;
}

/**
 * Validate whether a previously saved localStorage password session is still active on Firestore.
 */
export function validateStoredSessionAgainstConfig(
  session: StoredPasswordSession | null,
  config: AccessSettingsConfig
):
  | { valid: true; subAdmin?: SubAdminAccount; staffAccount?: StaffAccount }
  | { valid: false; reason: string } {
  if (!session) {
    return { valid: false, reason: '' };
  }

  if (session.role === 'staff') {
    if (session.staffAccountId) {
      const matchedStaff = config.staff_accounts.find(
        (stf) => stf.id === session.staffAccountId && stf.password === session.password
      );
      if (matchedStaff) {
        return { valid: true, staffAccount: matchedStaff };
      }
      return {
        valid: false,
        reason: 'Tài khoản nhân viên đã bị đổi mật khẩu hoặc thu hồi. Vui lòng đăng nhập lại.',
      };
    }

    if (session.password === config.staff_password) {
      return { valid: true };
    }
    return {
      valid: false,
      reason: 'Mật khẩu nhân viên đã được Admin chính thay đổi. Vui lòng nhập mật khẩu mới.',
    };
  }

  const matchedSub = config.sub_admins.find(
    (sub) => sub.id === session.subAdminId && sub.password === session.password
  );
  if (matchedSub) {
    return { valid: true, subAdmin: matchedSub };
  }
  return {
    valid: false,
    reason: 'Tài khoản Admin phụ đã bị đổi mật khẩu hoặc thu hồi. Vui lòng đăng nhập lại.',
  };
}

export function loadStoredPasswordSession(): StoredPasswordSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACCESS_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPasswordSession>;
    if (parsed?.role === 'staff' && typeof parsed.password === 'string' && parsed.password) {
      return {
        role: 'staff',
        password: parsed.password,
        ...(typeof parsed.staffAccountId === 'string' && parsed.staffAccountId
          ? {
              staffAccountId: parsed.staffAccountId,
              staffAccountName:
                typeof parsed.staffAccountName === 'string'
                  ? parsed.staffAccountName
                  : 'Nhân viên',
            }
          : {}),
      };
    }
    if (
      parsed?.role === 'sub_admin' &&
      typeof parsed.subAdminId === 'string' &&
      parsed.subAdminId &&
      typeof parsed.password === 'string' &&
      parsed.password
    ) {
      return {
        role: 'sub_admin',
        subAdminId: parsed.subAdminId,
        subAdminName: typeof parsed.subAdminName === 'string' ? parsed.subAdminName : 'Admin phụ',
        password: parsed.password,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredPasswordSession(session: StoredPasswordSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACCESS_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearStoredPasswordSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACCESS_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
