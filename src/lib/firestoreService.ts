import {
  collection,
  doc,
  getDoc,
  getDocs,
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
import {
  isUsingSubAdminWriteKey,
  requireWriteActorId,
} from './accessService';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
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
    return snap.exists() && snap.data()?.role === 'admin';
  } catch (error) {
    // Permission denied means user is not an admin
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return false;
    }
    handleFirestoreError(error, OperationType.GET, adminPath);
  }
}

/**
 * Subscribe to public StoreSettings at /settings/store.
 */
export function subscribeStoreSettings(
  onData: (settings: StoreSettings | null) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'settings/store';
  return onSnapshot(
    doc(db, 'settings', 'store'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      // Ignore transient local optimistic snapshot while serverTimestamp() is pending
      if (snap.metadata.hasPendingWrites && !d.updatedAt) {
        return;
      }
      onData({
        shopName: String(d.shopName || DEFAULT_STORE_SETTINGS.shopName),
        hotline: String(d.hotline || ''),
        zaloFooter: String(d.zaloFooter || ''),
        isPublic: Boolean(d.isPublic),
        updatedAt: toDateOrNull(d.updatedAt),
        updatedBy: d.updatedBy ? String(d.updatedBy) : undefined,
      });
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
 * One-shot fetch of all public categories (uses getDocs instead of continuous onSnapshot).
 */
export async function fetchCategoriesOnce(): Promise<Category[]> {
  const path = 'categories';
  try {
    const q = query(collection(db, path), where('isPublic', '==', true));
    const snapshot = await getDocs(q);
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
 * One-shot fetch of all public priceItems (uses getDocs instead of continuous onSnapshot).
 */
export async function fetchPriceItemsOnce(): Promise<PriceItem[]> {
  const path = 'priceItems';
  try {
    const q = query(collection(db, path), where('isPublic', '==', true));
    const snapshot = await getDocs(q);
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
 * One-shot fetch of the complete retail catalog (categories + priceItems) in parallel.
 */
export async function fetchRetailCatalogOnce(): Promise<{
  categories: Category[];
  items: PriceItem[];
}> {
  const [categories, items] = await Promise.all([
    fetchCategoriesOnce(),
    fetchPriceItemsOnce(),
  ]);
  return { categories, items };
}

function requireAdminUid(): string {
  return requireWriteActorId();
}

async function checkStoreSettingsExists(): Promise<boolean> {
  const snap = await getDoc(doc(db, 'settings', 'store'));
  return snap.exists();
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
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        shopName: payload.shopName,
        hotline: payload.hotline,
        zaloFooter: payload.zaloFooter,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Touch /settings/store.updatedAt whenever prices are updated so footer timestamp stays accurate.
 */
async function touchStoreLastUpdated(
  uid: string,
  currentSettings: StoreSettings | null
): Promise<void> {
  const ref = doc(db, 'settings', 'store');
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await updateDoc(ref, {
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } else {
    const base = currentSettings ?? DEFAULT_STORE_SETTINGS;
    await setDoc(ref, {
      shopName: base.shopName.slice(0, VALIDATION_LIMITS.SHOP_NAME_MAX),
      hotline: base.hotline.slice(0, VALIDATION_LIMITS.HOTLINE_MAX),
      zaloFooter: base.zaloFooter.slice(0, VALIDATION_LIMITS.ZALO_FOOTER_MAX),
      isPublic: true,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  }
}

/**
 * Create a new category document.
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
    await setDoc(doc(db, 'categories', id), {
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
    await touchStoreLastUpdated(uid, null);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Update category metadata (name, color, sortOrder).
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
    await updateDoc(doc(db, 'categories', categoryId), {
      name: cleanName,
      color: input.color,
      sortOrder,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await touchStoreLastUpdated(uid, null);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Delete a category and all of its child priceItems in chunked batches.
 */
export async function deleteCategoryAndItems(
  categoryId: string,
  currentSettings: StoreSettings | null
): Promise<void> {
  const uid = requireAdminUid();
  const path = `categories/${categoryId}`;

  try {
    const existingQuery = query(
      collection(db, 'priceItems'),
      where('isPublic', '==', true)
    );
    const snap = await getDocs(existingQuery);
    const docsToDelete = snap.docs.filter((d) => d.data().categoryId === categoryId);

    const needsSubAdminBatchTouch = isUsingSubAdminWriteKey();
    let storeExists = needsSubAdminBatchTouch ? await checkStoreSettingsExists() : true;

    // Delete price items in chunks of 390 (leaves room for atomic settings/store touch)
    for (let i = 0; i < docsToDelete.length; i += 390) {
      const batch = writeBatch(db);
      for (const itemDoc of docsToDelete.slice(i, i + 390)) {
        batch.delete(itemDoc.ref);
      }
      if (needsSubAdminBatchTouch) {
        appendStoreTouchToBatch(batch, uid, storeExists, currentSettings);
      }
      await batch.commit();
      storeExists = true;
    }

    const catBatch = writeBatch(db);
    catBatch.delete(doc(db, 'categories', categoryId));
    if (needsSubAdminBatchTouch) {
      appendStoreTouchToBatch(catBatch, uid, storeExists, currentSettings);
    }
    await catBatch.commit();

    if (!needsSubAdminBatchTouch) {
      await touchStoreLastUpdated(uid, currentSettings);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Save raw text for a category AND atomically replace all parsed priceItems for that category.
 */
export async function saveCategoryPriceTable(
  categoryId: string,
  rawText: string,
  currentSettings: StoreSettings | null
): Promise<{ savedCount: number }> {
  const uid = requireAdminUid();
  const clampedRawText = rawText.slice(0, VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX);
  const parsed = parseRawPriceTable(clampedRawText);
  const path = `categories/${categoryId}`;

  try {
    // 1. Fetch existing items belonging to this category (single-field index safe)
    const existingQuery = query(
      collection(db, 'priceItems'),
      where('isPublic', '==', true)
    );
    const existingSnap = await getDocs(existingQuery);
    const categoryOldDocs = existingSnap.docs.filter(
      (d) => d.data().categoryId === categoryId
    );

    // 2. Delete old items in safe chunks of 390 (with atomic store touch when Sub-Admin)
    const needsSubAdminBatchTouch = isUsingSubAdminWriteKey();
    let storeExists =
      needsSubAdminBatchTouch && categoryOldDocs.length > 0
        ? await checkStoreSettingsExists()
        : true;
    for (let i = 0; i < categoryOldDocs.length; i += 390) {
      const delBatch = writeBatch(db);
      for (const d of categoryOldDocs.slice(i, i + 390)) {
        delBatch.delete(d.ref);
      }
      if (needsSubAdminBatchTouch) {
        appendStoreTouchToBatch(delBatch, uid, storeExists, currentSettings);
      }
      await delBatch.commit();
      storeExists = true;
    }

    // 3. Update category document with rawText & itemCount
    await updateDoc(doc(db, 'categories', categoryId), {
      rawText: clampedRawText,
      itemCount: parsed.items.length,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });

    // 4. Write new parsed items in chunks of 400
    const batchStamp = Date.now().toString(36);
    for (let i = 0; i < parsed.items.length; i += 400) {
      const createBatch = writeBatch(db);
      const slice = parsed.items.slice(i, i + 400);
      slice.forEach((line, offset) => {
        const idx = i + offset;
        const itemId = `${categoryId}_${batchStamp}_${idx}`;
        createBatch.set(doc(db, 'priceItems', itemId), {
          categoryId,
          groupName: line.groupName.slice(0, VALIDATION_LIMITS.GROUP_NAME_MAX),
          modelName: line.modelName.slice(0, VALIDATION_LIMITS.MODEL_NAME_MAX),
          priceRaw: line.priceRaw.slice(0, VALIDATION_LIMITS.PRICE_RAW_MAX),
          prices: line.prices.slice(0, VALIDATION_LIMITS.PRICE_TIERS_MAX_COUNT),
          sortOrder: Math.min(idx, VALIDATION_LIMITS.SORT_ORDER_MAX),
          isPublic: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      });
      await createBatch.commit();
    }

    // 5. Update global store lastUpdated timestamp
    await touchStoreLastUpdated(uid, currentSettings);

    return { savedCount: parsed.items.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * One-click seed of the realistic Vietnamese default catalog into Firestore for a new Admin.
 */
export async function seedDefaultCatalogToFirestore(): Promise<void> {
  const uid = requireAdminUid();

  try {
    // 1. Ensure /settings/store exists
    const settingsRef = doc(db, 'settings', 'store');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      await setDoc(settingsRef, {
        shopName: DEFAULT_STORE_SETTINGS.shopName,
        hotline: DEFAULT_STORE_SETTINGS.hotline,
        zaloFooter: DEFAULT_STORE_SETTINGS.zaloFooter,
        isPublic: true,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    // 2. Write each category + its parsed items atomically per category
    const stamp = Date.now().toString(36);
    for (const seed of DEFAULT_CATEGORY_SEEDS) {
      const parsed = parseRawPriceTable(seed.rawText);
      const batch = writeBatch(db);
      batch.set(doc(db, 'categories', seed.id), {
        name: seed.name,
        color: seed.color,
        sortOrder: seed.sortOrder,
        rawText: seed.rawText,
        itemCount: parsed.items.length,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });

      parsed.items.forEach((line, idx) => {
        const itemId = `${seed.id}_${stamp}_${idx}`;
        batch.set(doc(db, 'priceItems', itemId), {
          categoryId: seed.id,
          groupName: line.groupName,
          modelName: line.modelName,
          priceRaw: line.priceRaw,
          prices: line.prices,
          sortOrder: idx,
          isPublic: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      });

      await batch.commit();
    }
    await touchStoreLastUpdated(uid, null);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

/**
 * Quick Inline Edit (Admin):
 * Atomically updates priceItems/{itemId}, synchronizes the corresponding line back into
 * categories/{categoryId}.rawText (2-way sync), and updates settings/store.updatedAt.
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

  const path = `priceItems/${item.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'priceItems', item.id), {
      modelName: cleanModel,
      priceRaw: cleanPriceRaw,
      prices: cleanPrices,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    batch.update(doc(db, 'categories', category.id), {
      rawText: nextRawText,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await batch.commit();

    await touchStoreLastUpdated(uid, currentSettings);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Quick Inline Delete (Admin):
 * Atomically deletes priceItems/{itemId}, removes the corresponding line from
 * categories/{categoryId}.rawText, updates itemCount, and touches settings/store.updatedAt.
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

  const path = `priceItems/${item.id}`;
  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.delete(doc(db, 'priceItems', item.id));
    batch.update(doc(db, 'categories', category.id), {
      rawText: nextRawText,
      itemCount: remainingItems.length,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists, currentSettings);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

