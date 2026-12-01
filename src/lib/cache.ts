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
