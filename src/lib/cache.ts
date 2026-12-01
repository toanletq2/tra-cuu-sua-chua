import { Category, PriceItem, StoreSettings } from '../types';

const CACHE_KEY = 'pricecheck_catalog_cache_v1';

interface SerializedCatalogCache {
  settings: (Omit<StoreSettings, 'updatedAt'> & { updatedAt: string | null }) | null;
  categories: Array<
    Omit<Category, 'createdAt' | 'updatedAt'> & {
      createdAt?: string | null;
      updatedAt?: string | null;
    }
  >;
  items: Array<
    Omit<PriceItem, 'createdAt' | 'updatedAt'> & {
      createdAt?: string | null;
      updatedAt?: string | null;
    }
  >;
  cachedAt: number;
}

export interface HydratedCatalogCache {
  settings: StoreSettings | null;
  categories: Category[];
  items: PriceItem[];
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
 * Synchronously read cached catalog from localStorage for instant Stale-While-Revalidate startup.
 */
export function loadCatalogCache(): HydratedCatalogCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedCatalogCache;
    if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.items)) {
      return null;
    }

    return {
      settings: parsed.settings
        ? {
            ...parsed.settings,
            updatedAt: reviveDate(parsed.settings.updatedAt),
          }
        : null,
      categories: parsed.categories.map((c) => ({
        ...c,
        createdAt: reviveDate(c.createdAt),
        updatedAt: reviveDate(c.updatedAt),
      })),
      items: parsed.items.map((it) => ({
        ...it,
        createdAt: reviveDate(it.createdAt),
        updatedAt: reviveDate(it.updatedAt),
      })),
      cachedAt: Number(parsed.cachedAt) || 0,
    };
  } catch {
    return null;
  }
}

/**
 * Persist latest Firestore catalog snapshot to localStorage in the background.
 */
export function saveCatalogCache(data: {
  settings: StoreSettings | null;
  categories: Category[];
  items: PriceItem[];
}): void {
  if (typeof window === 'undefined') return;
  try {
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
      items: data.items.map((it) => ({
        ...it,
        createdAt: serializeDate(it.createdAt),
        updatedAt: serializeDate(it.updatedAt),
      })),
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors safely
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
