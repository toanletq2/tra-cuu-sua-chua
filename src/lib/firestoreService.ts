import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Category,
  CategoryColor,
  PriceItem,
  StoreSettings,
  VALIDATION_LIMITS,
} from '../types';
import { DEFAULT_CATEGORY_SEEDS, DEFAULT_STORE_SETTINGS } from './defaultData';
import { requireWriteActorId } from './accessService';
import {
  derivePriceItemsFromCategories,
  loadAdminUidCache,
  saveAdminUidCache,
} from './cache';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  isFirestoreQuotaError,
  OperationType,
} from './firebase';
import {
  createSafeSlugId,
  normalizePricePortion,
  parseRawPriceTable,
  sanitizeUniformText,
  splitPriceTiers,
  syncRawTextOnItemDelete,
  syncRawTextOnItemUpdate,
} from './parser';

// Cached existence flag for /settings/store (avoids redundant getDoc reads before every write)
let knownStoreSettingsExists: boolean | null = null;

export function isKnownStoreSettingsExists(): boolean | null {
  return knownStoreSettingsExists;
}

export function markStoreSettingsExists(exists: boolean): void {
  knownStoreSettingsExists = exists;
}

function toDateOrNull(value: unknown): Date | null {
  if (value instanceof Timestamp) {
    return value.toDate();
  }
  if (value instanceof Date) {
    return value;
  }
  return null;
}

/**
 * Check if the currently signed-in Firebase user is an authorized Admin.
 * Falls back to cached admin verification when Firestore is offline or quota-exhausted.
 */
export async function checkIsAdminUser(
  uid: string,
  email: string | null,
  emailVerified: boolean
): Promise<boolean> {
  if (!emailVerified) return false;
  if (email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const adminPath = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    const isAdmin = snap.exists() && snap.data()?.role === 'admin';
    saveAdminUidCache(uid, isAdmin);
    return isAdmin;
  } catch (error) {
    // Permission denied means user is not an admin
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      saveAdminUidCache(uid, false);
      return false;
    }
    // During quota exhaustion or offline mode, trust last verified admin cache instead of locking out
    if (isFirestoreQuotaError(error) || isFirestoreOfflineError(error)) {
      return loadAdminUidCache(uid) ?? false;
    }
    handleFirestoreError(error, OperationType.GET, adminPath);
  }
}

/**
 * Subscribe to public StoreSettings at /settings/store (1 lightweight version beacon document).
 */
export function subscribeStoreSettings(
  onData: (settings: StoreSettings | null, meta?: { fromCache: boolean }) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'settings/store';
  return onSnapshot(
    doc(db, 'settings', 'store'),
    (snap) => {
      if (!snap.exists()) {
        if (!snap.metadata.fromCache) {
          knownStoreSettingsExists = false;
        }
        onData(null, { fromCache: snap.metadata.fromCache });
        return;
      }
      knownStoreSettingsExists = true;
      const d = snap.data();
      // Ignore transient local optimistic snapshot while serverTimestamp() is pending
      if (snap.metadata.hasPendingWrites && !d.updatedAt) {
        return;
      }
      onData(
        {
          shopName: String(d.shopName || DEFAULT_STORE_SETTINGS.shopName),
          hotline: String(d.hotline || ''),
          zaloFooter: String(d.zaloFooter || ''),
          isPublic: Boolean(d.isPublic),
          updatedAt: toDateOrNull(d.updatedAt),
          updatedBy: d.updatedBy ? String(d.updatedBy) : undefined,
        },
        { fromCache: snap.metadata.fromCache }
      );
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
 * Subscribe to all public categories (/categories where isPublic == true).
 */
export function subscribeCategories(
  onData: (categories: Category[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'categories';
  const q = query(collection(db, 'categories'), where('isPublic', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Category[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          color: (data.color || 'blue') as CategoryColor,
          sortOrder: Number(data.sortOrder ?? 0),
          rawText: String(data.rawText || ''),
          itemCount: Number(data.itemCount ?? 0),
          isPublic: Boolean(data.isPublic),
          createdAt: toDateOrNull(data.createdAt),
          updatedAt: toDateOrNull(data.updatedAt),
          updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
        };
      });
      list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Subscribe to all public price items (/priceItems where isPublic == true).
 */
export function subscribePriceItems(
  onData: (items: PriceItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'priceItems';
  const q = query(collection(db, 'priceItems'), where('isPublic', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PriceItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          categoryId: String(data.categoryId || ''),
          groupName: String(data.groupName || ''),
          modelName: String(data.modelName || ''),
          priceRaw: String(data.priceRaw || ''),
          prices: Array.isArray(data.prices) ? data.prices.map(String) : [],
          sortOrder: Number(data.sortOrder ?? 0),
          isPublic: Boolean(data.isPublic),
          createdAt: toDateOrNull(data.createdAt),
          updatedAt: toDateOrNull(data.updatedAt),
          updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
        };
      });
      list.sort((a, b) => a.sortOrder - b.sortOrder);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

/**
 * Lightweight 1-doc server beacon check for settings/store.
 * Used when returning from mobile background so iOS Safari/PWA WebSocket hiccups never miss an update.
 */
export async function fetchStoreSettingsFromServer(): Promise<StoreSettings | null> {
  const ref = doc(db, 'settings', 'store');
  const snap = await getDocFromServer(ref);
  if (!snap.exists()) {
    knownStoreSettingsExists = false;
    return null;
  }
  knownStoreSettingsExists = true;
  const d = snap.data();
  return {
    shopName: String(d.shopName || DEFAULT_STORE_SETTINGS.shopName),
    hotline: String(d.hotline || ''),
    zaloFooter: String(d.zaloFooter || ''),
    isPublic: Boolean(d.isPublic),
    updatedAt: toDateOrNull(d.updatedAt),
    updatedBy: d.updatedBy ? String(d.updatedBy) : undefined,
  };
}

/**
 * One-shot fetch of all public categories.
 * Always prefers server snapshot (getDocsFromServer) so realtime version bumps never read stale IndexedDB cache;
 * falls back to local IndexedDB cache only when the device is offline.
 */
export async function fetchCategoriesOnce(): Promise<Category[]> {
  const path = 'categories';
  try {
    const q = query(collection(db, path), where('isPublic', '==', true));
    let snapshot;
    try {
      snapshot = await getDocsFromServer(q);
    } catch (serverErr) {
      if (isFirestoreOfflineError(serverErr)) {
        snapshot = await getDocs(q);
      } else {
        throw serverErr;
      }
    }
    const list: Category[] = snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        color: (data.color || 'blue') as CategoryColor,
        sortOrder: Number(data.sortOrder ?? 0),
        rawText: String(data.rawText || ''),
        itemCount: Number(data.itemCount ?? 0),
        isPublic: Boolean(data.isPublic),
        createdAt: toDateOrNull(data.createdAt),
        updatedAt: toDateOrNull(data.updatedAt),
        updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
      };
    });
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * One-shot fetch of all public priceItems (legacy fallback only).
 */
export async function fetchPriceItemsOnce(): Promise<PriceItem[]> {
  const path = 'priceItems';
  try {
    const q = query(collection(db, path), where('isPublic', '==', true));
    let snapshot;
    try {
      snapshot = await getDocsFromServer(q);
    } catch (serverErr) {
      if (isFirestoreOfflineError(serverErr)) {
        snapshot = await getDocs(q);
      } else {
        throw serverErr;
      }
    }
    const list: PriceItem[] = snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        categoryId: String(data.categoryId || ''),
        groupName: String(data.groupName || ''),
        modelName: String(data.modelName || ''),
        priceRaw: String(data.priceRaw || ''),
        prices: Array.isArray(data.prices) ? data.prices.map(String) : [],
        sortOrder: Number(data.sortOrder ?? 0),
        isPublic: Boolean(data.isPublic),
        createdAt: toDateOrNull(data.createdAt),
        updatedAt: toDateOrNull(data.updatedAt),
        updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
      };
    });
    list.sort((a, b) => a.sortOrder - b.sortOrder);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * One-shot fetch of the complete retail catalog:
 * Reads ONLY the lightweight `categories` collection (~6-15 docs) and derives all `priceItems`
 * locally from `category.rawText` (0 Firestore reads on `priceItems`, ~99% read reduction).
 * Automatically falls back to `fetchPriceItemsOnce()` ONLY if a legacy category has `itemCount > 0` with empty `rawText`.
 */
export async function fetchRetailCatalogOnce(): Promise<{
  categories: Category[];
  items: PriceItem[];
}> {
  const categories = await fetchCategoriesOnce();
  const hasMissingRawText = categories.some(
    (c) => c.itemCount > 0 && (!c.rawText || !c.rawText.trim())
  );
  const items = hasMissingRawText
    ? await fetchPriceItemsOnce()
    : derivePriceItemsFromCategories(categories);
  return { categories, items };
}

function requireAdminUid(): string {
  return requireWriteActorId();
}

async function checkStoreSettingsExists(): Promise<boolean> {
  if (knownStoreSettingsExists !== null) {
    return knownStoreSettingsExists;
  }
  const snap = await getDoc(doc(db, 'settings', 'store'));
  knownStoreSettingsExists = snap.exists();
  return knownStoreSettingsExists;
}

function appendStoreTouchToBatch(
  batch: ReturnType<typeof writeBatch>,
  actorId: string,
  storeExists: boolean,
  currentSettings?: StoreSettings | null
): void {
  const ref = doc(db, 'settings', 'store');
  if (storeExists) {
    batch.update(ref, {
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  } else {
    const base = currentSettings ?? DEFAULT_STORE_SETTINGS;
    batch.set(ref, {
      shopName: base.shopName.slice(0, VALIDATION_LIMITS.SHOP_NAME_MAX),
      hotline: base.hotline.slice(0, VALIDATION_LIMITS.HOTLINE_MAX),
      zaloFooter: base.zaloFooter.slice(0, VALIDATION_LIMITS.ZALO_FOOTER_MAX),
      isPublic: true,
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  }
}

/**
 * Save or update /settings/store with strict volumetric clamping.
 */
export async function saveStoreSettings(input: {
  shopName: string;
  hotline: string;
  zaloFooter: string;
}): Promise<void> {
  const uid = requireAdminUid();
  const path = 'settings/store';
  const shopName = input.shopName.trim().slice(0, VALIDATION_LIMITS.SHOP_NAME_MAX);
  if (!shopName) {
    throw new Error('Tên cửa hàng không được để trống.');
  }
  const payload = {
    shopName,
    hotline: input.hotline.trim().slice(0, VALIDATION_LIMITS.HOTLINE_MAX),
    zaloFooter: input.zaloFooter.trim().slice(0, VALIDATION_LIMITS.ZALO_FOOTER_MAX),
    isPublic: true,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    const ref = doc(db, 'settings', 'store');
    const exists = await checkStoreSettingsExists();
    if (exists) {
      await updateDoc(ref, {
        shopName: payload.shopName,
        hotline: payload.hotline,
        zaloFooter: payload.zaloFooter,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      await setDoc(ref, payload);
      knownStoreSettingsExists = true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Create a new category document and atomically bump settings/store.updatedAt (0 reads, 2 writes).
 */
export async function createCategory(input: {
  name: string;
  color: CategoryColor;
  sortOrder: number;
}): Promise<string> {
  const uid = requireAdminUid();
  const cleanName = input.name.trim().slice(0, VALIDATION_LIMITS.CATEGORY_NAME_MAX);
  if (!cleanName) {
    throw new Error('Tên danh mục không được để trống.');
  }
  const id = createSafeSlugId(cleanName);
  const path = `categories/${id}`;
  const sortOrder = Math.max(0, Math.min(999, Math.floor(input.sortOrder)));

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.set(doc(db, 'categories', id), {
      name: cleanName,
      color: input.color,
      sortOrder,
      rawText: '',
      itemCount: 0,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists, null);
    await batch.commit();
    knownStoreSettingsExists = true;
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Update category metadata (name, color, sortOrder) and atomically bump settings/store.updatedAt (0 reads, 2 writes).
 */
export async function updateCategoryMeta(
  categoryId: string,
  input: {
    name: string;
    color: CategoryColor;
    sortOrder: number;
  }
): Promise<void> {
  const uid = requireAdminUid();
  const cleanName = input.name.trim().slice(0, VALIDATION_LIMITS.CATEGORY_NAME_MAX);
  if (!cleanName) {
    throw new Error('Tên danh mục không được để trống.');
  }
  const sortOrder = Math.max(0, Math.min(999, Math.floor(input.sortOrder)));
  const path = `categories/${categoryId}`;

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.update(doc(db, 'categories', categoryId), {
      name: cleanName,
      color: input.color,
      sortOrder,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists, null);
    await batch.commit();
    knownStoreSettingsExists = true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Delete a category and atomically bump settings/store.updatedAt (0 reads, 2 writes).
 * Because clients derive price items from categories.rawText, no expensive full-collection priceItems scan/delete is needed.
 */
export async function deleteCategoryAndItems(
  categoryId: string,
  currentSettings: StoreSettings | null
): Promise<void> {
  const uid = requireAdminUid();
  const path = `categories/${categoryId}`;

  try {
    const storeExists = await checkStoreSettingsExists();
    const catBatch = writeBatch(db);
    catBatch.delete(doc(db, 'categories', categoryId));
    appendStoreTouchToBatch(catBatch, uid, storeExists, currentSettings);
    await catBatch.commit();
    knownStoreSettingsExists = true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Save raw text for a category and atomically bump settings/store.updatedAt (0 reads, 2 writes).
 * All connected devices receive the settings/store version push in real time and refresh only the lightweight categories collection.
 */
export async function saveCategoryPriceTable(
  categoryId: string,
  rawText: string,
  currentSettings: StoreSettings | null
): Promise<{ savedCount: number; rawText: string }> {
  const uid = requireAdminUid();
  const clampedRawText = rawText.slice(0, VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX);
  const parsed = parseRawPriceTable(clampedRawText);
  const path = `categories/${categoryId}`;

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.update(doc(db, 'categories', categoryId), {
      rawText: clampedRawText,
      itemCount: Math.min(parsed.items.length, VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists, currentSettings);
    await batch.commit();
    knownStoreSettingsExists = true;

    return { savedCount: parsed.items.length, rawText: clampedRawText };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * One-click seed of the realistic Vietnamese default catalog into Firestore for a new Admin.
 * Writes only the 6 category documents + /settings/store in 1 atomic batch (0 redundant priceItems docs).
 */
export async function seedDefaultCatalogToFirestore(): Promise<void> {
  const uid = requireAdminUid();

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);

    for (const seed of DEFAULT_CATEGORY_SEEDS) {
      const parsed = parseRawPriceTable(seed.rawText);
      batch.set(doc(db, 'categories', seed.id), {
        name: seed.name,
        color: seed.color,
        sortOrder: seed.sortOrder,
        rawText: seed.rawText,
        itemCount: Math.min(parsed.items.length, VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX),
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    appendStoreTouchToBatch(batch, uid, storeExists, null);
    await batch.commit();
    knownStoreSettingsExists = true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

/**
 * Quick Inline Edit (Admin):
 * Atomically updates categories/{categoryId}.rawText + itemCount and touches settings/store.updatedAt (0 reads, 2 writes).
 */
export async function quickUpdatePriceItem(params: {
  item: PriceItem;
  category: Category;
  allCategoryItems: PriceItem[];
  newModelName: string;
  newPriceRaw: string;
  currentSettings: StoreSettings | null;
}): Promise<void> {
  const uid = requireAdminUid();
  const { item, category, allCategoryItems, currentSettings } = params;

  const cleanModel = sanitizeUniformText(params.newModelName)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, VALIDATION_LIMITS.MODEL_NAME_MAX);
  const cleanPriceRaw = normalizePricePortion(params.newPriceRaw).slice(
    0,
    VALIDATION_LIMITS.PRICE_RAW_MAX
  );
  const cleanPrices = splitPriceTiers(cleanPriceRaw);

  if (!cleanModel) {
    throw new Error('Tên model không được để trống.');
  }
  if (!cleanPriceRaw || cleanPrices.length === 0) {
    throw new Error('Mức giá không được để trống.');
  }

  const updatedCategoryItems = allCategoryItems.map((it) =>
    it.id === item.id
      ? { ...it, modelName: cleanModel, priceRaw: cleanPriceRaw, prices: cleanPrices }
      : it
  );

  const nextRawText = syncRawTextOnItemUpdate(
    category.rawText,
    item,
    cleanModel,
    cleanPriceRaw,
    updatedCategoryItems
  );
  const nextCount = Math.min(
    parseRawPriceTable(nextRawText).items.length,
    VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX
  );

  const path = `categories/${category.id}`;
  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.update(doc(db, 'categories', category.id), {
      rawText: nextRawText,
      itemCount: nextCount,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists, currentSettings);
    await batch.commit();
    knownStoreSettingsExists = true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Quick Inline Delete (Admin):
 * Atomically removes the line from categories/{categoryId}.rawText, updates itemCount, and touches settings/store.updatedAt (0 reads, 2 writes).
 */
export async function quickDeletePriceItem(params: {
  item: PriceItem;
  category: Category;
  allCategoryItems: PriceItem[];
  currentSettings: StoreSettings | null;
}): Promise<void> {
  const uid = requireAdminUid();
  const { item, category, allCategoryItems, currentSettings } = params;

  const remainingItems = allCategoryItems.filter((it) => it.id !== item.id);
  const nextRawText = syncRawTextOnItemDelete(
    category.rawText,
    item,
    remainingItems
  );
  const nextCount = Math.min(
    parseRawPriceTable(nextRawText).items.length,
    VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX
  );

  const path = `categories/${category.id}`;
  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.update(doc(db, 'categories', category.id), {
      rawText: nextRawText,
      itemCount: nextCount,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists, currentSettings);
    await batch.commit();
    knownStoreSettingsExists = true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

