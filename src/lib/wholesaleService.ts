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
  VALIDATION_LIMITS,
  WHOLESALE_LIMITS,
  WholesaleBrand,
  WholesaleItem,
  WholesalePartType,
  WholesalePriceEntry,
  WholesaleSupplier,
} from '../types';
import {
  isUsingSubAdminWriteKey,
  requireWriteActorId,
} from './accessService';
import { DEFAULT_STORE_SETTINGS } from './defaultData';
import { db, handleFirestoreError, OperationType } from './firebase';
import { createSafeSlugId, sanitizeUniformText } from './parser';
import { DEFAULT_SUPPLIER_SEEDS } from './wholesaleDefaultData';
import {
  formatWholesaleEntriesToPriceRaw,
  parseWholesaleRawTable,
  syncWholesaleRawTextOnDelete,
  syncWholesaleRawTextOnUpsert,
} from './wholesaleParser';

const CREATE_BATCH_SIZE = 8;

function toDateOrNull(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return null;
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
 * Bump /settings/store.updatedAt so all cached clients immediately detect wholesale updates.
 */
async function touchStoreLastUpdated(actorId: string): Promise<void> {
  const ref = doc(db, 'settings', 'store');
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await updateDoc(ref, {
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  } else {
    await setDoc(ref, {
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
 * One-shot fetch of all wholesale suppliers (uses getDocs instead of continuous onSnapshot).
 */
export async function fetchWholesaleSuppliersOnce(): Promise<WholesaleSupplier[]> {
  const path = 'wholesaleSuppliers';
  try {
    const q = query(collection(db, path), where('sortOrder', '>=', 0));
    const snapshot = await getDocs(q);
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
 * One-shot fetch of all wholesale items (uses getDocs instead of continuous onSnapshot).
 */
export async function fetchWholesaleItemsOnce(): Promise<WholesaleItem[]> {
  const path = 'wholesaleItems';
  try {
    const q = query(collection(db, path), where('sortOrder', '>=', 0));
    const snapshot = await getDocs(q);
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
 * One-shot fetch of the complete wholesale catalog (suppliers + items) in parallel.
 */
export async function fetchWholesaleCatalogOnce(): Promise<{
  suppliers: WholesaleSupplier[];
  items: WholesaleItem[];
}> {
  const [suppliers, items] = await Promise.all([
    fetchWholesaleSuppliersOnce(),
    fetchWholesaleItemsOnce(),
  ]);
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
    await setDoc(doc(db, 'wholesaleSuppliers', id), {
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
    await touchStoreLastUpdated(uid);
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
    await updateDoc(doc(db, 'wholesaleSuppliers', supplierId), {
      name: cleanName,
      note: cleanNote,
      sortOrder,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await touchStoreLastUpdated(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWholesaleSupplierAndItems(supplierId: string): Promise<void> {
  const actorId = requireAdminUid();
  const path = `wholesaleSuppliers/${supplierId}`;

  try {
    const snap = await getDocs(
      query(collection(db, 'wholesaleItems'), where('sortOrder', '>=', 0))
    );
    const docsToDelete = snap.docs.filter((d) => d.data().supplierId === supplierId);
    const needsSubAdminBatchTouch = isUsingSubAdminWriteKey();
    let storeExists = needsSubAdminBatchTouch ? await checkStoreSettingsExists() : true;

    for (let i = 0; i < docsToDelete.length; i += 390) {
      const batch = writeBatch(db);
      for (const itemDoc of docsToDelete.slice(i, i + 390)) {
        batch.delete(itemDoc.ref);
      }
      if (needsSubAdminBatchTouch) {
        appendStoreTouchToBatch(batch, actorId, storeExists);
      }
      await batch.commit();
      storeExists = true;
    }

    const supBatch = writeBatch(db);
    supBatch.delete(doc(db, 'wholesaleSuppliers', supplierId));
    if (needsSubAdminBatchTouch) {
      appendStoreTouchToBatch(supBatch, actorId, storeExists);
    }
    await supBatch.commit();
    if (!needsSubAdminBatchTouch) {
      await touchStoreLastUpdated(actorId);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Save a supplier's wholesale price sheet for a specific partType ('screen' or 'battery').
 * Strictly replaces ONLY items of that partType for this supplier, leaving the other partType untouched.
 */
export async function saveWholesaleSupplierSheetByPartType(
  supplierId: string,
  partType: WholesalePartType,
  rawText: string
): Promise<{ savedCount: number }> {
  const uid = requireAdminUid();
  const clampedRawText = sanitizeUniformText(rawText).slice(
    0,
    WHOLESALE_LIMITS.RAW_TEXT_MAX
  );
  const parsed = parseWholesaleRawTable(clampedRawText, partType);
  const path = `wholesaleSuppliers/${supplierId}`;

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'wholesaleItems'), where('sortOrder', '>=', 0))
    );
    const oldDocs = existingSnap.docs.filter((d) => {
      const data = d.data();
      const docPartType: WholesalePartType =
        data.partType === 'battery' ? 'battery' : 'screen';
      return data.supplierId === supplierId && docPartType === partType;
    });

    const needsSubAdminBatchTouch = isUsingSubAdminWriteKey();
    let storeExists =
      needsSubAdminBatchTouch && oldDocs.length > 0
        ? await checkStoreSettingsExists()
        : true;

    for (let i = 0; i < oldDocs.length; i += 390) {
      const delBatch = writeBatch(db);
      for (const d of oldDocs.slice(i, i + 390)) {
        delBatch.delete(d.ref);
      }
      if (needsSubAdminBatchTouch) {
        appendStoreTouchToBatch(delBatch, uid, storeExists);
      }
      await delBatch.commit();
      storeExists = true;
    }

    if (partType === 'battery') {
      await updateDoc(doc(db, 'wholesaleSuppliers', supplierId), {
        batteryRawText: clampedRawText,
        batteryItemCount: parsed.items.length,
        batteryUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      await updateDoc(doc(db, 'wholesaleSuppliers', supplierId), {
        rawText: clampedRawText,
        itemCount: parsed.items.length,
        screenUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    const prefix = partType === 'battery' ? 'bat' : 'scr';
    const batchStamp = Date.now().toString(36);
    for (let i = 0; i < parsed.items.length; i += CREATE_BATCH_SIZE) {
      const createBatch = writeBatch(db);
      const slice = parsed.items.slice(i, i + CREATE_BATCH_SIZE);
      slice.forEach((line, offset) => {
        const idx = i + offset;
        const itemId = `${supplierId}_${prefix}_${batchStamp}_${idx}`;
        createBatch.set(doc(db, 'wholesaleItems', itemId), {
          supplierId,
          partType,
          brand: line.brand,
          brands: line.brands.slice(0, WHOLESALE_LIMITS.BRANDS_MAX),
          primaryModel: line.primaryModel.slice(0, WHOLESALE_LIMITS.PRIMARY_MODEL_MAX),
          displayModel: line.displayModel.slice(0, WHOLESALE_LIMITS.DISPLAY_MODEL_MAX),
          sharedModels: line.sharedModels.slice(0, WHOLESALE_LIMITS.SHARED_MODELS_MAX),
          groupName: line.groupName.slice(0, 120),
          priceRaw: line.priceRaw.slice(0, WHOLESALE_LIMITS.PRICE_RAW_MAX),
          entries: line.entries.slice(0, WHOLESALE_LIMITS.ENTRIES_MAX),
          sortOrder: Math.min(idx, 5000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      });
      await createBatch.commit();
    }

    await touchStoreLastUpdated(uid);
    return { savedCount: parsed.items.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWholesaleSupplierPriceSheet(
  supplierId: string,
  rawText: string
): Promise<{ savedCount: number }> {
  return saveWholesaleSupplierSheetByPartType(supplierId, 'screen', rawText);
}

export async function saveWholesaleSupplierBatterySheet(
  supplierId: string,
  batteryRawText: string
): Promise<{ savedCount: number }> {
  return saveWholesaleSupplierSheetByPartType(supplierId, 'battery', batteryRawText);
}

/**
 * One-click seed of 3 sample wholesale suppliers (both Screen & Battery price sheets).
 * Creates/updates each parent supplier first, then writes child items in safe chunks of 8.
 */
export async function seedDefaultWholesaleSuppliers(): Promise<void> {
  const uid = requireAdminUid();
  const stamp = Date.now().toString(36);

  for (const seed of DEFAULT_SUPPLIER_SEEDS) {
    const parsedScreens = parseWholesaleRawTable(seed.rawText, 'screen');
    const parsedBatteries = parseWholesaleRawTable(seed.batteryRawText, 'battery');
    const supplierRef = doc(db, 'wholesaleSuppliers', seed.id);
    const supplierPath = `wholesaleSuppliers/${seed.id}`;

    try {
      const existingSnap = await getDoc(supplierRef);
      if (existingSnap.exists()) {
        await updateDoc(supplierRef, {
          name: seed.name,
          note: seed.note,
          sortOrder: seed.sortOrder,
          rawText: seed.rawText,
          itemCount: parsedScreens.items.length,
          batteryRawText: seed.batteryRawText,
          batteryItemCount: parsedBatteries.items.length,
          screenUpdatedAt: serverTimestamp(),
          batteryUpdatedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      } else {
        await setDoc(supplierRef, {
          name: seed.name,
          note: seed.note,
          sortOrder: seed.sortOrder,
          rawText: seed.rawText,
          itemCount: parsedScreens.items.length,
          batteryRawText: seed.batteryRawText,
          batteryItemCount: parsedBatteries.items.length,
          screenUpdatedAt: serverTimestamp(),
          batteryUpdatedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, supplierPath);
    }

    const combinedLines = [...parsedScreens.items, ...parsedBatteries.items];
    for (let i = 0; i < combinedLines.length; i += CREATE_BATCH_SIZE) {
      const batch = writeBatch(db);
      const slice = combinedLines.slice(i, i + CREATE_BATCH_SIZE);
      slice.forEach((line, offset) => {
        const idx = i + offset;
        const prefix = line.partType === 'battery' ? 'bat' : 'scr';
        const itemId = `${seed.id}_${prefix}_${stamp}_${idx}`;
        batch.set(doc(db, 'wholesaleItems', itemId), {
          supplierId: seed.id,
          partType: line.partType,
          brand: line.brand,
          brands: line.brands.slice(0, WHOLESALE_LIMITS.BRANDS_MAX),
          primaryModel: line.primaryModel.slice(0, WHOLESALE_LIMITS.PRIMARY_MODEL_MAX),
          displayModel: line.displayModel.slice(0, WHOLESALE_LIMITS.DISPLAY_MODEL_MAX),
          sharedModels: line.sharedModels.slice(0, WHOLESALE_LIMITS.SHARED_MODELS_MAX),
          groupName: line.groupName.slice(0, 120),
          priceRaw: line.priceRaw.slice(0, WHOLESALE_LIMITS.PRICE_RAW_MAX),
          entries: line.entries.slice(0, WHOLESALE_LIMITS.ENTRIES_MAX),
          sortOrder: idx,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: uid,
        });
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.CREATE,
          `wholesaleItems/${seed.id}_${stamp}_${i}`
        );
      }
    }
  }
  await touchStoreLastUpdated(uid);
}

/**
 * Wholesale Inline Quick Edit / Add Quote (Admin-Only):
 * Atomically updates an existing wholesaleItems/{itemId} (or creates a new one when adding a supplier quote),
 * synchronizes the exact canonical line back into wholesaleSuppliers/{supplierId}.rawText or .batteryRawText,
 * and updates screenUpdatedAt / batteryUpdatedAt + updatedAt to serverTimestamp().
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
    allSupplierPartItems,
    brand,
    brands,
    primaryModel,
    displayModel,
    sharedModels,
    groupName,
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
  const cleanBrands = (brands.length > 0 ? brands : [brand]).slice(
    0,
    WHOLESALE_LIMITS.BRANDS_MAX
  );
  const cleanGroupName = sanitizeUniformText(groupName).trim().slice(0, 120);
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

  const batch = writeBatch(db);
  const supplierRef = doc(db, 'wholesaleSuppliers', supplier.id);

  if (existingItem) {
    const itemRef = doc(db, 'wholesaleItems', existingItem.id);
    batch.update(itemRef, {
      priceRaw,
      entries: cleanEntries,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });

    if (partType === 'battery') {
      batch.update(supplierRef, {
        batteryRawText: nextRawText,
        batteryUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    } else {
      batch.update(supplierRef, {
        rawText: nextRawText,
        screenUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    }

    try {
      await batch.commit();
      await touchStoreLastUpdated(uid);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `wholesaleItems/${existingItem.id}`);
    }
    return;
  }

  // Create a new wholesaleItem for this supplier
  const prefix = partType === 'battery' ? 'bat' : 'scr';
  const randSuffix = Math.random().toString(36).slice(2, 6);
  const safeSupPrefix = supplier.id.slice(0, 72);
  const newItemId = `${safeSupPrefix}_${prefix}_qe_${Date.now().toString(36)}_${randSuffix}`;
  const nextSortOrder = Math.min(allSupplierPartItems.length, 5000);
  const nextItemCount = Math.min(
    allSupplierPartItems.length + 1,
    WHOLESALE_LIMITS.ITEM_COUNT_MAX
  );

  batch.set(doc(db, 'wholesaleItems', newItemId), {
    supplierId: supplier.id,
    partType,
    brand,
    brands: cleanBrands,
    primaryModel: cleanPrimaryModel,
    displayModel: cleanDisplayModel,
    sharedModels: cleanSharedModels,
    groupName: cleanGroupName,
    priceRaw,
    entries: cleanEntries,
    sortOrder: nextSortOrder,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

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

  try {
    await batch.commit();
    await touchStoreLastUpdated(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `wholesaleItems/${newItemId}`);
  }
}

/**
 * Wholesale Inline Quick Delete (Admin-Only):
 * Atomically deletes wholesaleItems/{itemId}, removes the corresponding line from
 * wholesaleSuppliers/{supplierId}.rawText or .batteryRawText, updates itemCount & timestamps.
 */
export async function quickDeleteWholesaleItem(params: {
  supplier: WholesaleSupplier;
  item: WholesaleItem;
  allSupplierPartItems: WholesaleItem[];
}): Promise<void> {
  const uid = requireAdminUid();
  const { supplier, item, allSupplierPartItems } = params;
  const partType: WholesalePartType =
    item.partType === 'battery' ? 'battery' : 'screen';

  const currentRawText =
    partType === 'battery' ? supplier.batteryRawText : supplier.rawText;
  const nextRawText = syncWholesaleRawTextOnDelete(currentRawText, item);
  const nextCount = Math.max(
    0,
    allSupplierPartItems.filter((it) => it.id !== item.id).length
  );

  const needsSubAdminBatchTouch = isUsingSubAdminWriteKey();
  const storeExists = needsSubAdminBatchTouch ? await checkStoreSettingsExists() : true;

  const batch = writeBatch(db);
  batch.delete(doc(db, 'wholesaleItems', item.id));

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

  if (needsSubAdminBatchTouch) {
    appendStoreTouchToBatch(batch, uid, storeExists);
  }

  try {
    await batch.commit();
    if (!needsSubAdminBatchTouch) {
      await touchStoreLastUpdated(uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `wholesaleItems/${item.id}`);
  }
}
