import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  VALIDATION_LIMITS,
  WHOLESALE_LIMITS,
  WholesaleBrand,
  WholesaleItem,
  WholesalePartType,
  WholesalePriceEntry,
  WholesaleSupplier,
} from '../types';
import { requireWriteActorId } from './accessService';
import { deriveWholesaleItemsFromSuppliers } from './cache';
import { DEFAULT_STORE_SETTINGS } from './defaultData';
import {
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from './firebase';
import {
  isKnownStoreSettingsExists,
  markStoreSettingsExists,
} from './firestoreService';
import { createSafeSlugId, sanitizeUniformText } from './parser';
import { DEFAULT_SUPPLIER_SEEDS } from './wholesaleDefaultData';
import {
  formatWholesaleEntriesToPriceRaw,
  parseWholesaleRawTable,
  syncWholesaleRawTextOnDelete,
  syncWholesaleRawTextOnUpsert,
} from './wholesaleParser';

function toDateOrNull(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

function requireAdminUid(): string {
  return requireWriteActorId();
}

async function checkStoreSettingsExists(): Promise<boolean> {
  const known = isKnownStoreSettingsExists();
  if (known !== null) {
    return known;
  }
  const snap = await getDoc(doc(db, 'settings', 'store'));
  markStoreSettingsExists(snap.exists());
  return snap.exists();
}

function appendStoreTouchToBatch(
  batch: ReturnType<typeof writeBatch>,
  actorId: string,
  storeExists: boolean
): void {
  const ref = doc(db, 'settings', 'store');
  if (storeExists) {
    batch.update(ref, {
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  } else {
    batch.set(ref, {
      shopName: DEFAULT_STORE_SETTINGS.shopName.slice(0, VALIDATION_LIMITS.SHOP_NAME_MAX),
      hotline: DEFAULT_STORE_SETTINGS.hotline.slice(0, VALIDATION_LIMITS.HOTLINE_MAX),
      zaloFooter: DEFAULT_STORE_SETTINGS.zaloFooter.slice(0, VALIDATION_LIMITS.ZALO_FOOTER_MAX),
      isPublic: true,
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  }
}

/**
 * Subscribe to wholesaleSuppliers collection (publicly readable for customer quote lookup).
 */
export function subscribeWholesaleSuppliers(
  onData: (suppliers: WholesaleSupplier[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'wholesaleSuppliers';
  const q = query(collection(db, path), where('sortOrder', '>=', 0));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: WholesaleSupplier[] = snapshot.docs.map((d) => {
        const data = d.data();
        const updatedAt = toDateOrNull(data.updatedAt);
        return {
          id: d.id,
          name: String(data.name || ''),
          note: String(data.note || ''),
          sortOrder: Number(data.sortOrder ?? 0),
          rawText: String(data.rawText || ''),
          itemCount: Number(data.itemCount ?? 0),
          batteryRawText: String(data.batteryRawText || ''),
          batteryItemCount: Number(data.batteryItemCount ?? 0),
          screenUpdatedAt: toDateOrNull(data.screenUpdatedAt) ?? updatedAt,
          batteryUpdatedAt: toDateOrNull(data.batteryUpdatedAt),
          createdAt: toDateOrNull(data.createdAt),
          updatedAt,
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
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

/**
 * Subscribe to wholesaleItems collection (publicly readable for customer quote lookup).
 */
export function subscribeWholesaleItems(
  onData: (items: WholesaleItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'wholesaleItems';
  const q = query(collection(db, path), where('sortOrder', '>=', 0));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: WholesaleItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawEntries = Array.isArray(data.entries) ? data.entries : [];
        const entries: WholesalePriceEntry[] = rawEntries
          .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
          .map((e) => ({
            amount: Number(e.amount ?? 0),
            displayPrice: String(e.displayPrice || ''),
            label: String(e.label || ''),
            grade: (e.grade || 'other') as WholesalePriceEntry['grade'],
          }))
          .filter((e) => e.amount > 0);

        const partType: WholesalePartType =
          data.partType === 'battery' ? 'battery' : 'screen';

        return {
          id: d.id,
          supplierId: String(data.supplierId || ''),
          partType,
          brand: (data.brand || 'Khác') as WholesaleBrand,
          brands: Array.isArray(data.brands)
            ? (data.brands.map(String) as WholesaleBrand[])
            : [(data.brand || 'Khác') as WholesaleBrand],
          primaryModel: String(data.primaryModel || ''),
          displayModel: String(data.displayModel || ''),
          sharedModels: Array.isArray(data.sharedModels)
            ? data.sharedModels.map(String)
            : [String(data.primaryModel || '')],
          groupName: String(data.groupName || ''),
          priceRaw: String(data.priceRaw || ''),
          entries,
          sortOrder: Number(data.sortOrder ?? 0),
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
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    }
  );
}

/**
 * One-shot fetch of all wholesale suppliers.
 * Prefers server snapshot (getDocsFromServer) so realtime price updates never read stale IndexedDB cache;
 * falls back to local cache only when offline.
 */
export async function fetchWholesaleSuppliersOnce(): Promise<WholesaleSupplier[]> {
  const path = 'wholesaleSuppliers';
  try {
    const q = query(collection(db, path), where('sortOrder', '>=', 0));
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
    const list: WholesaleSupplier[] = snapshot.docs.map((d) => {
      const data = d.data();
      const updatedAt = toDateOrNull(data.updatedAt);
      return {
        id: d.id,
        name: String(data.name || ''),
        note: String(data.note || ''),
        sortOrder: Number(data.sortOrder ?? 0),
        rawText: String(data.rawText || ''),
        itemCount: Number(data.itemCount ?? 0),
        batteryRawText: String(data.batteryRawText || ''),
        batteryItemCount: Number(data.batteryItemCount ?? 0),
        screenUpdatedAt: toDateOrNull(data.screenUpdatedAt) ?? updatedAt,
        batteryUpdatedAt: toDateOrNull(data.batteryUpdatedAt),
        createdAt: toDateOrNull(data.createdAt),
        updatedAt,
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
 * One-shot fetch of all wholesale items (legacy fallback only).
 */
export async function fetchWholesaleItemsOnce(): Promise<WholesaleItem[]> {
  const path = 'wholesaleItems';
  try {
    const q = query(collection(db, path), where('sortOrder', '>=', 0));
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
    const list: WholesaleItem[] = snapshot.docs.map((d) => {
      const data = d.data();
      const rawEntries = Array.isArray(data.entries) ? data.entries : [];
      const entries: WholesalePriceEntry[] = rawEntries
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          amount: Number(e.amount ?? 0),
          displayPrice: String(e.displayPrice || ''),
          label: String(e.label || ''),
          grade: (e.grade || 'other') as WholesalePriceEntry['grade'],
        }))
        .filter((e) => e.amount > 0);

      const partType: WholesalePartType =
        data.partType === 'battery' ? 'battery' : 'screen';

      return {
        id: d.id,
        supplierId: String(data.supplierId || ''),
        partType,
        brand: (data.brand || 'Khác') as WholesaleBrand,
        brands: Array.isArray(data.brands)
          ? (data.brands.map(String) as WholesaleBrand[])
          : [(data.brand || 'Khác') as WholesaleBrand],
        primaryModel: String(data.primaryModel || ''),
        displayModel: String(data.displayModel || ''),
        sharedModels: Array.isArray(data.sharedModels)
          ? data.sharedModels.map(String)
          : [String(data.primaryModel || '')],
        groupName: String(data.groupName || ''),
        priceRaw: String(data.priceRaw || ''),
        entries,
        sortOrder: Number(data.sortOrder ?? 0),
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
 * One-shot fetch of the complete wholesale catalog:
 * Reads ONLY the lightweight `wholesaleSuppliers` collection (~3-10 docs) and derives all `wholesaleItems`
 * locally from `rawText` & `batteryRawText` (0 Firestore reads on `wholesaleItems`, ~99.5% read reduction).
 * Automatically falls back to `fetchWholesaleItemsOnce()` ONLY if a legacy supplier has items with empty raw text.
 */
export async function fetchWholesaleCatalogOnce(): Promise<{
  suppliers: WholesaleSupplier[];
  items: WholesaleItem[];
}> {
  const suppliers = await fetchWholesaleSuppliersOnce();
  const hasMissingRawText = suppliers.some(
    (s) => s.itemCount > 0 && (!s.rawText || !s.rawText.trim())
  );
  const items = hasMissingRawText
    ? await fetchWholesaleItemsOnce()
    : deriveWholesaleItemsFromSuppliers(suppliers);
  return { suppliers, items };
}

export async function createWholesaleSupplier(input: {
  name: string;
  note: string;
  sortOrder: number;
}): Promise<string> {
  const uid = requireAdminUid();
  const cleanName = sanitizeUniformText(input.name)
    .trim()
    .slice(0, WHOLESALE_LIMITS.SUPPLIER_NAME_MAX);
  if (!cleanName) {
    throw new Error('Tên nhà cung cấp không được để trống.');
  }
  const cleanNote = sanitizeUniformText(input.note)
    .trim()
    .slice(0, WHOLESALE_LIMITS.SUPPLIER_NOTE_MAX);
  const id = createSafeSlugId(`ncc-${cleanName}`);
  const path = `wholesaleSuppliers/${id}`;
  const sortOrder = Math.max(0, Math.min(999, Math.floor(input.sortOrder)));

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.set(doc(db, 'wholesaleSuppliers', id), {
      name: cleanName,
      note: cleanNote,
      sortOrder,
      rawText: '',
      itemCount: 0,
      batteryRawText: '',
      batteryItemCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists);
    await batch.commit();
    markStoreSettingsExists(true);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWholesaleSupplierMeta(
  supplierId: string,
  input: {
    name: string;
    note: string;
    sortOrder: number;
  }
): Promise<void> {
  const uid = requireAdminUid();
  const cleanName = sanitizeUniformText(input.name)
    .trim()
    .slice(0, WHOLESALE_LIMITS.SUPPLIER_NAME_MAX);
  if (!cleanName) {
    throw new Error('Tên nhà cung cấp không được để trống.');
  }
  const cleanNote = sanitizeUniformText(input.note)
    .trim()
    .slice(0, WHOLESALE_LIMITS.SUPPLIER_NOTE_MAX);
  const sortOrder = Math.max(0, Math.min(999, Math.floor(input.sortOrder)));
  const path = `wholesaleSuppliers/${supplierId}`;

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    batch.update(doc(db, 'wholesaleSuppliers', supplierId), {
      name: cleanName,
      note: cleanNote,
      sortOrder,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    appendStoreTouchToBatch(batch, uid, storeExists);
    await batch.commit();
    markStoreSettingsExists(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWholesaleSupplierAndItems(supplierId: string): Promise<void> {
  const actorId = requireAdminUid();
  const path = `wholesaleSuppliers/${supplierId}`;

  try {
    const storeExists = await checkStoreSettingsExists();
    const supBatch = writeBatch(db);
    supBatch.delete(doc(db, 'wholesaleSuppliers', supplierId));
    appendStoreTouchToBatch(supBatch, actorId, storeExists);
    await supBatch.commit();
    markStoreSettingsExists(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Save a supplier's wholesale price sheet for a specific partType ('screen' or 'battery').
 * Atomically updates wholesaleSuppliers/{supplierId} + settings/store.updatedAt (0 reads, 2 writes).
 * All connected devices receive the settings/store push in real time and re-parse from rawText/batteryRawText.
 */
export async function saveWholesaleSupplierSheetByPartType(
  supplierId: string,
  partType: WholesalePartType,
  rawText: string
): Promise<{ savedCount: number; rawText: string }> {
  const uid = requireAdminUid();
  const clampedRawText = sanitizeUniformText(rawText).slice(
    0,
    WHOLESALE_LIMITS.RAW_TEXT_MAX
  );
  const parsed = parseWholesaleRawTable(clampedRawText, partType);
  const clampedCount = Math.min(parsed.items.length, WHOLESALE_LIMITS.ITEM_COUNT_MAX);
  const path = `wholesaleSuppliers/${supplierId}`;

  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    const supplierRef = doc(db, 'wholesaleSuppliers', supplierId);

    if (partType === 'battery') {
      batch.update(supplierRef, {
        batteryRawText: clampedRawText,
        batteryItemCount: clampedCount,
        batteryUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      batch.update(supplierRef, {
        rawText: clampedRawText,
        itemCount: clampedCount,
        screenUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    appendStoreTouchToBatch(batch, uid, storeExists);
    await batch.commit();
    markStoreSettingsExists(true);

    return { savedCount: parsed.items.length, rawText: clampedRawText };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWholesaleSupplierPriceSheet(
  supplierId: string,
  rawText: string
): Promise<{ savedCount: number; rawText: string }> {
  return saveWholesaleSupplierSheetByPartType(supplierId, 'screen', rawText);
}

export async function saveWholesaleSupplierBatterySheet(
  supplierId: string,
  batteryRawText: string
): Promise<{ savedCount: number; rawText: string }> {
  return saveWholesaleSupplierSheetByPartType(supplierId, 'battery', batteryRawText);
}

/**
 * One-click seed of 3 sample wholesale suppliers (both Screen & Battery price sheets).
 * Writes only the 3 supplier documents + touches /settings/store in 1 atomic batch (0 redundant wholesaleItems writes).
 */
export async function seedDefaultWholesaleSuppliers(): Promise<void> {
  const uid = requireAdminUid();

  try {
    const storeExists = await checkStoreSettingsExists();
    const existingSnaps = await Promise.all(
      DEFAULT_SUPPLIER_SEEDS.map((seed) => getDoc(doc(db, 'wholesaleSuppliers', seed.id)))
    );

    const batch = writeBatch(db);
    DEFAULT_SUPPLIER_SEEDS.forEach((seed, idx) => {
      const parsedScreens = parseWholesaleRawTable(seed.rawText, 'screen');
      const parsedBatteries = parseWholesaleRawTable(seed.batteryRawText, 'battery');
      const supplierRef = doc(db, 'wholesaleSuppliers', seed.id);

      if (existingSnaps[idx].exists()) {
        batch.update(supplierRef, {
          name: seed.name,
          note: seed.note,
          sortOrder: seed.sortOrder,
          rawText: seed.rawText,
          itemCount: Math.min(parsedScreens.items.length, WHOLESALE_LIMITS.ITEM_COUNT_MAX),
          batteryRawText: seed.batteryRawText,
          batteryItemCount: Math.min(
            parsedBatteries.items.length,
            WHOLESALE_LIMITS.ITEM_COUNT_MAX
          ),
          screenUpdatedAt: serverTimestamp(),
          batteryUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      } else {
        batch.set(supplierRef, {
          name: seed.name,
          note: seed.note,
          sortOrder: seed.sortOrder,
          rawText: seed.rawText,
          itemCount: Math.min(parsedScreens.items.length, WHOLESALE_LIMITS.ITEM_COUNT_MAX),
          batteryRawText: seed.batteryRawText,
          batteryItemCount: Math.min(
            parsedBatteries.items.length,
            WHOLESALE_LIMITS.ITEM_COUNT_MAX
          ),
          screenUpdatedAt: serverTimestamp(),
          batteryUpdatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
    });

    appendStoreTouchToBatch(batch, uid, storeExists);
    await batch.commit();
    markStoreSettingsExists(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'wholesaleSuppliers');
  }
}

/**
 * Wholesale Inline Quick Edit / Add Quote (Admin-Only):
 * Atomically updates wholesaleSuppliers/{supplierId}.rawText (or .batteryRawText), accurate itemCount,
 * screenUpdatedAt/batteryUpdatedAt, and touches settings/store.updatedAt in 1 batch (0 reads, 2 writes).
 */
export async function quickUpsertWholesaleItem(params: {
  supplier: WholesaleSupplier;
  partType: WholesalePartType;
  existingItem: WholesaleItem | null;
  allSupplierPartItems: WholesaleItem[];
  brand: WholesaleBrand;
  brands: WholesaleBrand[];
  primaryModel: string;
  displayModel: string;
  sharedModels: string[];
  groupName: string;
  entries: WholesalePriceEntry[];
}): Promise<void> {
  const uid = requireAdminUid();
  const {
    supplier,
    partType,
    existingItem,
    brand,
    primaryModel,
    displayModel,
    sharedModels,
  } = params;

  const cleanEntries = params.entries
    .filter((e) => e.amount > 0 && e.displayPrice.trim().length > 0 && e.label.trim().length > 0)
    .slice(0, WHOLESALE_LIMITS.ENTRIES_MAX)
    .map((e) => ({
      amount: Math.min(Math.max(1, e.amount), 100000000),
      displayPrice: sanitizeUniformText(e.displayPrice)
        .trim()
        .slice(0, WHOLESALE_LIMITS.ENTRY_PRICE_MAX),
      label: sanitizeUniformText(e.label)
        .trim()
        .slice(0, WHOLESALE_LIMITS.ENTRY_LABEL_MAX),
      grade: e.grade,
    }));

  if (cleanEntries.length === 0) {
    throw new Error('Vui lòng nhập ít nhất 1 mức giá hợp lệ.');
  }

  const cleanDisplayModel = sanitizeUniformText(displayModel)
    .trim()
    .slice(0, WHOLESALE_LIMITS.DISPLAY_MODEL_MAX);
  const cleanPrimaryModel = sanitizeUniformText(primaryModel || cleanDisplayModel)
    .trim()
    .slice(0, WHOLESALE_LIMITS.PRIMARY_MODEL_MAX);
  const cleanSharedModels = (
    sharedModels.length > 0 ? sharedModels : [cleanPrimaryModel]
  )
    .map((m) => sanitizeUniformText(m).trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, WHOLESALE_LIMITS.SHARED_MODELS_MAX);
  const priceRaw = formatWholesaleEntriesToPriceRaw(cleanEntries, partType);

  const currentRawText =
    partType === 'battery' ? supplier.batteryRawText : supplier.rawText;
  const nextRawText = syncWholesaleRawTextOnUpsert({
    rawText: currentRawText,
    targetItem: existingItem,
    displayModel: existingItem ? existingItem.displayModel : cleanDisplayModel,
    primaryModel: existingItem ? existingItem.primaryModel : cleanPrimaryModel,
    sharedModels: existingItem ? existingItem.sharedModels : cleanSharedModels,
    brand: existingItem ? existingItem.brand : brand,
    priceRaw,
  });
  const nextItemCount = Math.min(
    parseWholesaleRawTable(nextRawText, partType).items.length,
    WHOLESALE_LIMITS.ITEM_COUNT_MAX
  );

  const path = `wholesaleSuppliers/${supplier.id}`;
  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    const supplierRef = doc(db, 'wholesaleSuppliers', supplier.id);

    if (partType === 'battery') {
      batch.update(supplierRef, {
        batteryRawText: nextRawText,
        batteryItemCount: nextItemCount,
        batteryUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      batch.update(supplierRef, {
        rawText: nextRawText,
        itemCount: nextItemCount,
        screenUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    appendStoreTouchToBatch(batch, uid, storeExists);
    await batch.commit();
    markStoreSettingsExists(true);
  } catch (error) {
    handleFirestoreError(
      error,
      existingItem ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

/**
 * Wholesale Inline Quick Delete (Admin-Only):
 * Atomically removes the line from wholesaleSuppliers/{supplierId}.rawText / .batteryRawText,
 * updates itemCount & timestamps, and touches settings/store.updatedAt in 1 batch (0 reads, 2 writes).
 */
export async function quickDeleteWholesaleItem(params: {
  supplier: WholesaleSupplier;
  item: WholesaleItem;
  allSupplierPartItems: WholesaleItem[];
}): Promise<void> {
  const uid = requireAdminUid();
  const { supplier, item } = params;
  const partType: WholesalePartType =
    item.partType === 'battery' ? 'battery' : 'screen';

  const currentRawText =
    partType === 'battery' ? supplier.batteryRawText : supplier.rawText;
  const nextRawText = syncWholesaleRawTextOnDelete(currentRawText, item);
  const nextCount = Math.min(
    parseWholesaleRawTable(nextRawText, partType).items.length,
    WHOLESALE_LIMITS.ITEM_COUNT_MAX
  );

  const path = `wholesaleSuppliers/${supplier.id}`;
  try {
    const storeExists = await checkStoreSettingsExists();
    const batch = writeBatch(db);
    const supplierRef = doc(db, 'wholesaleSuppliers', supplier.id);

    if (partType === 'battery') {
      batch.update(supplierRef, {
        batteryRawText: nextRawText,
        batteryItemCount: nextCount,
        batteryUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      batch.update(supplierRef, {
        rawText: nextRawText,
        itemCount: nextCount,
        screenUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    appendStoreTouchToBatch(batch, uid, storeExists);
    await batch.commit();
    markStoreSettingsExists(true);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
