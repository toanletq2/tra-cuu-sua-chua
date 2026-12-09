import {
  AccessSettingsConfig,
  Category,
  PriceItem,
  StaffAccount,
  StoreSettings,
  SubAdminAccount,
  WholesaleItem,
  WholesaleSupplier,
} from '../types';
import { parseRawPriceTable } from './parser';
import { parseWholesaleRawTable } from './wholesaleParser';

export const CATALOG_CACHE_KEY = 'pricecheck_catalog_cache_v1';
export const WHOLESALE_CACHE_KEY = 'pricecheck_wholesale_cache_v1';
export const ACCESS_CONFIG_CACHE_KEY = 'pricecheck_access_config_cache_v1';
const ADMIN_UID_CACHE_KEY = 'pricecheck_admin_uid_cache_v1';
const ADMIN_HINT_CACHE_KEY = 'pricecheck_admin_hint_v1';
const SYNC_CHANNEL_NAME = 'tq2_price_sync_v1';

export type CrossTabSyncTopic = 'retail' | 'wholesale' | 'access' | 'settings';

let sharedSyncChannel: BroadcastChannel | null = null;

function getSyncChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedSyncChannel) {
    try {
      sharedSyncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedSyncChannel;
}

/**
 * Broadcast instant 0ms cross-tab cache update notifications (0 Firestore reads).
 */
export function broadcastCacheSync(topic: CrossTabSyncTopic): void {
  const ch = getSyncChannel();
  if (!ch) return;
  try {
    ch.postMessage({ topic, at: Date.now() });
  } catch {
    // Ignore channel errors
  }
}

/**
 * Subscribe to instant 0ms cross-tab cache sync notifications.
 */
export function subscribeCacheSync(
  onTopic: (topic: CrossTabSyncTopic) => void
): () => void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    const handler = (event: MessageEvent<{ topic?: CrossTabSyncTopic }>) => {
      const topic = event.data?.topic;
      if (topic) onTopic(topic);
    };
    ch.addEventListener('message', handler);
    return () => {
      ch?.removeEventListener('message', handler);
      ch?.close();
    };
  } catch {
    return () => {};
  }
}

interface SerializedCatalogCache {
  settings: (Omit<StoreSettings, 'updatedAt'> & { updatedAt: string | null }) | null;
  categories: Array<
    Omit<Category, 'createdAt' | 'updatedAt'> & {
      createdAt?: string | null;
      updatedAt?: string | null;
    }
  >;
  // Optional in compact v2+ payloads (derived directly from categories[].rawText to save ~90% localStorage space)
  items?: Array<
    Omit<PriceItem, 'createdAt' | 'updatedAt'> & {
      createdAt?: string | null;
      updatedAt?: string | null;
    }
  >;
  syncedVersionMs?: number | null;
  cachedAt: number;
}

export interface HydratedCatalogCache {
  settings: StoreSettings | null;
  categories: Category[];
  items: PriceItem[];
  syncedVersionMs: number | null;
  cachedAt: number;
}

interface SerializedWholesaleCache {
  suppliers: Array<
    Omit<
      WholesaleSupplier,
      'screenUpdatedAt' | 'batteryUpdatedAt' | 'createdAt' | 'updatedAt'
    > & {
      screenUpdatedAt?: string | null;
      batteryUpdatedAt?: string | null;
      createdAt?: string | null;
      updatedAt?: string | null;
    }
  >;
  // Optional in compact v2+ payloads (derived directly from suppliers[].rawText & batteryRawText)
  items?: Array<
    Omit<WholesaleItem, 'createdAt' | 'updatedAt'> & {
      createdAt?: string | null;
      updatedAt?: string | null;
    }
  >;
  syncedVersionMs?: number | null;
  cachedAt: number;
}

export interface HydratedWholesaleCache {
  suppliers: WholesaleSupplier[];
  items: WholesaleItem[];
  syncedVersionMs: number | null;
  cachedAt: number;
}

interface SerializedAccessConfigCache {
  staff_password: string;
  sub_admins: SubAdminAccount[];
  sub_admin_keys: string[];
  staff_accounts?: StaffAccount[];
  updatedAt: string | null;
  updatedBy?: string;
  existsInDb: boolean;
  cachedAt: number;
}

function reviveDate(val: string | null | undefined): Date | null {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function serializeDate(val: Date | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date && !Number.isNaN(val.getTime())
    ? val.toISOString()
    : null;
}

/**
 * Pure client-side derivation of all retail PriceItems from Category documents' rawText.
 * Eliminates hundreds/thousands of Firestore priceItems reads while staying 100% identical to parsed data.
 */
export function derivePriceItemsFromCategories(categories: Category[]): PriceItem[] {
  const result: PriceItem[] = [];
  for (const cat of categories) {
    if (!cat.rawText || !cat.rawText.trim()) continue;
    const parsed = parseRawPriceTable(cat.rawText);
    parsed.items.forEach((line, idx) => {
      result.push({
        id: `${cat.id}_row_${idx}`,
        categoryId: cat.id,
        groupName: line.groupName,
        modelName: line.modelName,
        priceRaw: line.priceRaw,
        prices: line.prices,
        sortOrder: idx,
        isPublic: cat.isPublic,
        createdAt: cat.createdAt ?? null,
        updatedAt: cat.updatedAt ?? null,
        updatedBy: cat.updatedBy,
      });
    });
  }
  return result;
}

/**
 * Pure client-side derivation of all WholesaleItems from WholesaleSupplier documents' screen rawText.
 * Skips unused batteryRawText to cut startup & sync CPU in half.
 */
export function deriveWholesaleItemsFromSuppliers(
  suppliers: WholesaleSupplier[]
): WholesaleItem[] {
  const result: WholesaleItem[] = [];
  for (const sup of suppliers) {
    if (sup.rawText && sup.rawText.trim()) {
      const parsedScreens = parseWholesaleRawTable(sup.rawText, 'screen');
      parsedScreens.items.forEach((line, idx) => {
        result.push({
          id: `${sup.id}_scr_${idx}`,
          supplierId: sup.id,
          partType: 'screen',
          brand: line.brand,
          brands: line.brands,
          primaryModel: line.primaryModel,
          displayModel: line.displayModel,
          sharedModels: line.sharedModels,
          groupName: line.groupName,
          priceRaw: line.priceRaw,
          entries: line.entries,
          sortOrder: idx,
          createdAt: sup.createdAt ?? null,
          updatedAt: sup.screenUpdatedAt ?? sup.updatedAt ?? null,
          updatedBy: sup.updatedBy,
        });
      });
    }
  }
  return result;
}

/**
 * Returns true when local cache is already synced at or ahead of the reported server version timestamp.
 * Any Admin/Sub-Admin price update bumps settings/store.updatedAt forward, immediately invalidating stale caches.
 */
export function isCacheVersionFresh(
  syncedVersionMs: number | null,
  serverVersionMs: number | null
): boolean {
  return (
    typeof syncedVersionMs === 'number' &&
    typeof serverVersionMs === 'number' &&
    syncedVersionMs > 0 &&
    syncedVersionMs >= serverVersionMs
  );
}

/**
 * Synchronously read cached retail catalog from localStorage for instant zero-read startup.
 */
export function loadCatalogCache(): HydratedCatalogCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedCatalogCache;
    if (!parsed || !Array.isArray(parsed.categories)) {
      return null;
    }

    const syncedVersionMs =
      typeof parsed.syncedVersionMs === 'number' && Number.isFinite(parsed.syncedVersionMs)
        ? parsed.syncedVersionMs
        : null;

    const categories: Category[] = parsed.categories.map((c) => ({
      ...c,
      createdAt: reviveDate(c.createdAt),
      updatedAt: reviveDate(c.updatedAt),
    }));

    const hasLegacyItems = Array.isArray(parsed.items) && parsed.items.length > 0;
    const derivedItems = derivePriceItemsFromCategories(categories);
    const items: PriceItem[] =
      derivedItems.length > 0
        ? derivedItems
        : hasLegacyItems
          ? parsed.items!.map((it) => ({
              ...it,
              createdAt: reviveDate(it.createdAt),
              updatedAt: reviveDate(it.updatedAt),
            }))
          : [];

    return {
      settings: parsed.settings
        ? {
            ...parsed.settings,
            updatedAt: reviveDate(parsed.settings.updatedAt),
          }
        : null,
      categories,
      items,
      syncedVersionMs,
      cachedAt: Number(parsed.cachedAt) || 0,
    };
  } catch {
    return null;
  }
}

/**
 * Persist latest Firestore retail catalog snapshot + server version timestamp to localStorage.
 * Stores compact categories (with rawText) without duplicating derived items to avoid localStorage 5MB quota limits.
 */
export function saveCatalogCache(data: {
  settings: StoreSettings | null;
  categories: Category[];
  items?: PriceItem[];
  syncedVersionMs?: number | null;
}): void {
  if (typeof window === 'undefined') return;
  try {
    // Only persist legacy items array if categories somehow have empty rawText while items are non-empty
    const derivedCount = data.categories.some((c) => c.rawText && c.rawText.trim().length > 0);
    const shouldPersistLegacyItems =
      !derivedCount && Array.isArray(data.items) && data.items.length > 0;

    const payload: SerializedCatalogCache = {
      settings: data.settings
        ? {
            ...data.settings,
            updatedAt: serializeDate(data.settings.updatedAt),
          }
        : null,
      categories: data.categories.map((c) => ({
        ...c,
        createdAt: serializeDate(c.createdAt),
        updatedAt: serializeDate(c.updatedAt),
      })),
      ...(shouldPersistLegacyItems
        ? {
            items: data.items!.map((it) => ({
              ...it,
              createdAt: serializeDate(it.createdAt),
              updatedAt: serializeDate(it.updatedAt),
            })),
          }
        : {}),
      syncedVersionMs:
        typeof data.syncedVersionMs === 'number' && Number.isFinite(data.syncedVersionMs)
          ? data.syncedVersionMs
          : null,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(payload));
    broadcastCacheSync('retail');
  } catch {
    // Ignore storage quota or private-mode errors safely
  }
}

/**
 * Persist updated StoreSettings into existing retail cache without altering categories or syncedVersionMs.
 */
export function updateCachedStoreSettings(settings: StoreSettings | null): void {
  if (typeof window === 'undefined' || !settings) return;
  try {
    const raw = window.localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as SerializedCatalogCache;
    if (!parsed || !Array.isArray(parsed.categories)) return;
    parsed.settings = {
      ...settings,
      updatedAt: serializeDate(settings.updatedAt),
    };
    window.localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors safely
  }
}

/**
 * Synchronously read cached wholesale (ANDROID) suppliers & derived items from localStorage.
 */
export function loadWholesaleCache(): HydratedWholesaleCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WHOLESALE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedWholesaleCache;
    if (!parsed || !Array.isArray(parsed.suppliers)) {
      return null;
    }

    const syncedVersionMs =
      typeof parsed.syncedVersionMs === 'number' && Number.isFinite(parsed.syncedVersionMs)
        ? parsed.syncedVersionMs
        : null;

    const suppliers: WholesaleSupplier[] = parsed.suppliers.map((s) => ({
      ...s,
      screenUpdatedAt: reviveDate(s.screenUpdatedAt),
      batteryUpdatedAt: reviveDate(s.batteryUpdatedAt),
      createdAt: reviveDate(s.createdAt),
      updatedAt: reviveDate(s.updatedAt),
    }));

    const hasLegacyItems = Array.isArray(parsed.items) && parsed.items.length > 0;
    const derivedItems = deriveWholesaleItemsFromSuppliers(suppliers);
    const items: WholesaleItem[] =
      derivedItems.length > 0
        ? derivedItems
        : hasLegacyItems
          ? parsed.items!.map((it) => ({
              ...it,
              createdAt: reviveDate(it.createdAt),
              updatedAt: reviveDate(it.updatedAt),
            }))
          : [];

    return {
      suppliers,
      items,
      syncedVersionMs,
      cachedAt: Number(parsed.cachedAt) || 0,
    };
  } catch {
    return null;
  }
}

/**
 * Persist latest Firestore wholesale snapshot + server version timestamp to localStorage.
 * Stores compact suppliers (with rawText + batteryRawText) without duplicating derived items.
 */
export function saveWholesaleCache(data: {
  suppliers: WholesaleSupplier[];
  items?: WholesaleItem[];
  syncedVersionMs?: number | null;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const hasRawText = data.suppliers.some(
      (s) =>
        (s.rawText && s.rawText.trim().length > 0) ||
        (s.batteryRawText && s.batteryRawText.trim().length > 0)
    );
    const shouldPersistLegacyItems =
      !hasRawText && Array.isArray(data.items) && data.items.length > 0;

    const payload: SerializedWholesaleCache = {
      suppliers: data.suppliers.map((s) => ({
        ...s,
        screenUpdatedAt: serializeDate(s.screenUpdatedAt),
        batteryUpdatedAt: serializeDate(s.batteryUpdatedAt),
        createdAt: serializeDate(s.createdAt),
        updatedAt: serializeDate(s.updatedAt),
      })),
      ...(shouldPersistLegacyItems
        ? {
            items: data.items!.map((it) => ({
              ...it,
              createdAt: serializeDate(it.createdAt),
              updatedAt: serializeDate(it.updatedAt),
            })),
          }
        : {}),
      syncedVersionMs:
        typeof data.syncedVersionMs === 'number' && Number.isFinite(data.syncedVersionMs)
          ? data.syncedVersionMs
          : null,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(WHOLESALE_CACHE_KEY, JSON.stringify(payload));
    broadcastCacheSync('wholesale');
  } catch {
    // Ignore storage quota or private-mode errors safely
  }
}

/**
 * Load cached access_settings/config so Staff/Sub-Admin sessions and lock screen
 * remain fully functional even when offline or Firestore daily read quota is exhausted.
 */
export function loadAccessSettingsCache(): AccessSettingsConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACCESS_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SerializedAccessConfigCache>;
    if (!parsed || typeof parsed.staff_password !== 'string' || !parsed.staff_password) {
      return null;
    }
    return {
      staff_password: parsed.staff_password,
      sub_admins: Array.isArray(parsed.sub_admins) ? parsed.sub_admins : [],
      sub_admin_keys: Array.isArray(parsed.sub_admin_keys) ? parsed.sub_admin_keys : [],
      staff_accounts: Array.isArray(parsed.staff_accounts) ? parsed.staff_accounts : [],
      updatedAt: reviveDate(parsed.updatedAt),
      updatedBy: parsed.updatedBy,
      existsInDb: Boolean(parsed.existsInDb),
    };
  } catch {
    return null;
  }
}

export function saveAccessSettingsCache(config: AccessSettingsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: SerializedAccessConfigCache = {
      staff_password: config.staff_password,
      sub_admins: config.sub_admins,
      sub_admin_keys: config.sub_admin_keys,
      staff_accounts: config.staff_accounts,
      updatedAt: serializeDate(config.updatedAt),
      updatedBy: config.updatedBy,
      existsInDb: config.existsInDb,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(ACCESS_CONFIG_CACHE_KEY, JSON.stringify(payload));
    broadcastCacheSync('access');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Cache non-bootstrap Admin UID verification so Primary Admins stay unlocked during quota/offline outages.
 */
export function loadAdminUidCache(uid: string): boolean | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(ADMIN_UID_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; isAdmin?: boolean };
    if (parsed?.uid === uid && typeof parsed.isAdmin === 'boolean') {
      return parsed.isAdmin;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAdminUidCache(uid: string, isAdmin: boolean): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(
      ADMIN_UID_CACHE_KEY,
      JSON.stringify({ uid, isAdmin, cachedAt: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearAdminUidCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ADMIN_UID_CACHE_KEY);
    window.localStorage.removeItem(ADMIN_HINT_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Lightweight hint indicating this browser had a verified Primary Admin Google session.
 * Enables 0ms instant boot into lookup view while Firebase Auth verifies silently in background.
 */
export function loadPrimaryAdminHint(): { email: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ADMIN_HINT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { email?: string; ok?: boolean };
    if (parsed?.ok && typeof parsed.email === 'string') {
      return { email: parsed.email };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePrimaryAdminHint(email: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!email) {
      window.localStorage.removeItem(ADMIN_HINT_CACHE_KEY);
      return;
    }
    window.localStorage.setItem(
      ADMIN_HINT_CACHE_KEY,
      JSON.stringify({ ok: true, email, cachedAt: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

const RECENT_SEARCHES_KEY = 'pricecheck_recent_searches_v1';
export const MAX_RECENT_SEARCHES = 10;

export const DEFAULT_RECENT_MODELS: string[] = [
  'iPhone 11',
  'iPhone 12 Pro Max',
  'iPhone 13 Pro Max',
  'iPhone 14 Pro Max',
  'iPhone 15 Pro Max',
  'iPhone XS Max',
  'iPhone XR',
  'iPhone 12',
  'iPhone 7 Plus',
  'iPhone 8 Plus',
];

function normalizeForDedup(value: string): string {
  return value
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Load recent searches from localStorage.
 * On very first visit (key absent), returns the 10 default popular models.
 * If user explicitly cleared history, returns an empty array.
 */
export function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [...DEFAULT_RECENT_MODELS];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (raw === null) {
      return [...DEFAULT_RECENT_MODELS];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_RECENT_MODELS];
    }
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [...DEFAULT_RECENT_MODELS];
  }
}

/**
 * Add or promote a search term/model name to position #1, deduplicate, cap at 10, and persist.
 */
export function saveRecentSearchTerm(currentList: string[], rawTerm: string): string[] {
  const cleanTerm = rawTerm.normalize('NFKC').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!cleanTerm) return currentList;

  const targetNorm = normalizeForDedup(cleanTerm);
  const filtered = currentList.filter((entry) => normalizeForDedup(entry) !== targetNorm);
  const nextList = [cleanTerm, ...filtered].slice(0, MAX_RECENT_SEARCHES);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore storage errors
    }
  }
  return nextList;
}

/**
 * Clear saved recent searches in localStorage.
 */
export function clearRecentSearches(): string[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify([]));
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}

const WHOLESALE_RECENT_SEARCHES_KEY = 'pricecheck_wholesale_recent_searches_v1';

/**
 * Load wholesale recent searches from localStorage (separate key from Retail).
 * Returns an empty array when no history exists (no hardcoded defaults).
 */
export function loadWholesaleRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WHOLESALE_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

/**
 * Add or promote a wholesale model/query to position #1, deduplicate, cap at 10, and persist.
 */
export function saveWholesaleRecentSearchTerm(
  currentList: string[],
  rawTerm: string
): string[] {
  const cleanTerm = rawTerm.normalize('NFKC').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!cleanTerm) return currentList;

  const targetNorm = normalizeForDedup(cleanTerm);
  const filtered = currentList.filter((entry) => normalizeForDedup(entry) !== targetNorm);
  const nextList = [cleanTerm, ...filtered].slice(0, MAX_RECENT_SEARCHES);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        WHOLESALE_RECENT_SEARCHES_KEY,
        JSON.stringify(nextList)
      );
    } catch {
      // Ignore storage errors
    }
  }
  return nextList;
}

/**
 * Clear saved wholesale recent searches in localStorage.
 */
export function clearWholesaleRecentSearches(): string[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(WHOLESALE_RECENT_SEARCHES_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}
