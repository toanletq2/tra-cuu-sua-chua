import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  BatteryCharging,
  Check,
  Plus,
  Smartphone,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  WholesaleGrade,
  WholesaleItem,
  WholesalePartType,
  WholesalePriceEntry,
  WholesaleSupplier,
} from '../types';
import { formatFirestoreErrorMessage } from '../lib/firebase';
import { normalizeText, sanitizeUniformText } from '../lib/parser';
import { IOS_EASE } from './PageTransition';
import {
  formatWholesaleEntriesToPriceRaw,
  parseWholesaleGradeFieldInput,
  WholesaleModelAccordionGroup,
} from '../lib/wholesaleParser';

interface GradeFieldConfig {
  grade: WholesaleGrade;
  label: string;
  placeholder: string;
  defaultTag: string;
  genericLabels: string[];
}

const SCREEN_GRADE_FIELDS: GradeFieldConfig[] = [
  {
    grade: 'lcd',
    label: 'QX / LCD',
    placeholder: 'VD: 215k hoặc 215k (JK)',
    defaultTag: 'QX',
    genericLabels: ['qx', 'lcd', 'linh kien'],
  },
  {
    grade: 'oled',
    label: 'IC / OLED',
    placeholder: 'VD: 540k hoặc 540k (GX)',
    defaultTag: 'IC',
    genericLabels: ['ic', 'oled'],
  },
  {
    grade: 'zin',
    label: 'Zin',
    placeholder: 'VD: 1.250k hoặc 1.250k (Zin bóc)',
    defaultTag: 'Zin',
    genericLabels: ['zin'],
  },
  {
    grade: 'other',
    label: 'Khác',
    placeholder: 'VD: 320k (Incell / Ép kính)',
    defaultTag: 'Khác',
    genericLabels: ['khac'],
  },
];

const BATTERY_GRADE_FIELDS: GradeFieldConfig[] = [
  {
    grade: 'bat_std',
    label: 'Loại 1 (Chuẩn / Thường)',
    placeholder: 'VD: 135k hoặc 135k (EU)',
    defaultTag: 'Chuẩn',
    genericLabels: ['chuan', 'pin chuan', 'thuong'],
  },
  {
    grade: 'bat_dlc',
    label: 'Loại 2 (DLC / Loại tốt)',
    placeholder: 'VD: 185k hoặc 185k (Pisen)',
    defaultTag: 'DLC',
    genericLabels: ['dlc', 'pin dlc'],
  },
];

function findExistingItemForSupplier(
  allItems: WholesaleItem[],
  supplierId: string,
  partType: WholesalePartType,
  modelGroup: WholesaleModelAccordionGroup,
  preferredItemId?: string | null
): WholesaleItem | null {
  if (preferredItemId) {
    const exact = allItems.find(
      (it) =>
        it.id === preferredItemId &&
        it.supplierId === supplierId &&
        (it.partType === 'battery' ? 'battery' : 'screen') === partType
    );
    if (exact) return exact;
  }

  const targetKeys = new Set<string>();
  const addKey = (val: string) => {
    const norm = normalizeText(val);
    if (norm) targetKeys.add(norm);
  };
  addKey(modelGroup.primaryTitle);
  for (const m of modelGroup.sharedModels) addKey(m);

  for (const it of allItems) {
    const itPart: WholesalePartType =
      it.partType === 'battery' ? 'battery' : 'screen';
    if (it.supplierId !== supplierId || itPart !== partType) continue;

    if (
      targetKeys.has(normalizeText(it.primaryModel)) ||
      targetKeys.has(normalizeText(it.displayModel)) ||
      it.sharedModels.some((m) => targetKeys.has(normalizeText(m)))
    ) {
      return it;
    }
  }
  return null;
}

function buildInitialFieldState(
  existingItem: WholesaleItem | null,
  fields: GradeFieldConfig[]
): {
  values: Record<string, string>;
  fallbacks: Record<string, string>;
} {
  const values: Record<string, string> = {};
  const fallbacks: Record<string, string> = {};

  for (const field of fields) {
    const matched = existingItem
      ? existingItem.entries.filter((e) => e.grade === field.grade)
      : [];

    if (matched.length === 0) {
      values[field.grade] = '';
      fallbacks[field.grade] = field.defaultTag;
      continue;
    }

    fallbacks[field.grade] = matched[0].label || field.defaultTag;
    values[field.grade] = matched
      .map((entry) => {
        const normLabel = normalizeText(entry.label);
        if (!normLabel || field.genericLabels.includes(normLabel)) {
          return entry.displayPrice;
        }
        return `${entry.displayPrice} (${entry.label})`;
      })
      .join(' - ');
  }

  return { values, fallbacks };
}

export interface WholesaleQuickEditModalProps {
  mode: 'edit' | 'add';
  modelGroup: WholesaleModelAccordionGroup;
  initialPartType: WholesalePartType;
  initialSupplierId: string;
  initialItemId?: string | null;
  initialFocusGrade?: WholesaleGrade;
  suppliers: WholesaleSupplier[];
  allItems: WholesaleItem[];
  onSave: (payload: {
    supplier: WholesaleSupplier;
    partType: WholesalePartType;
    existingItem: WholesaleItem | null;
    entries: WholesalePriceEntry[];
  }) => Promise<void>;
  onDelete: (payload: {
    supplier: WholesaleSupplier;
    item: WholesaleItem;
  }) => Promise<void>;
  onClose: () => void;
}

export const WholesaleQuickEditModal: React.FC<WholesaleQuickEditModalProps> = ({
  mode,
  modelGroup,
  initialPartType,
  initialSupplierId,
  initialItemId = null,
  initialFocusGrade,
  suppliers,
  allItems,
  onSave,
  onDelete,
  onClose,
}) => {
  const [partType, setPartType] = useState<WholesalePartType>(initialPartType);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(initialSupplierId);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldFallbacks, setFieldFallbacks] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const gradeFields = useMemo(
    () => (partType === 'battery' ? BATTERY_GRADE_FIELDS : SCREEN_GRADE_FIELDS),
    [partType]
  );

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) ?? suppliers[0] ?? null,
    [suppliers, selectedSupplierId]
  );

  // Track which suppliers already have quotes for this model + partType (helpful in 'add' mode)
  const supplierHasQuoteSet = useMemo(() => {
    const set = new Set<string>();
    for (const sup of suppliers) {
      if (findExistingItemForSupplier(allItems, sup.id, partType, modelGroup)) {
        set.add(sup.id);
      }
    }
    return set;
  }, [suppliers, allItems, partType, modelGroup]);

  const existingItem = useMemo(() => {
    if (!selectedSupplier) return null;
    return findExistingItemForSupplier(
      allItems,
      selectedSupplier.id,
      partType,
      modelGroup,
      mode === 'edit' && selectedSupplier.id === initialSupplierId ? initialItemId : null
    );
  }, [
    allItems,
    selectedSupplier,
    partType,
    modelGroup,
    mode,
    initialSupplierId,
    initialItemId,
  ]);

  // Hydrate inputs whenever supplier or partType switches
  useEffect(() => {
    const { values, fallbacks } = buildInitialFieldState(existingItem, gradeFields);
    setFieldValues(values);
    setFieldFallbacks(fallbacks);
    setConfirmingDelete(false);
    setErrorMsg(null);
  }, [existingItem?.id, selectedSupplier?.id, partType, gradeFields]);

  // Auto-focus the exact grade input clicked (or first input)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const targetGrade =
        initialFocusGrade && gradeFields.some((f) => f.grade === initialFocusGrade)
          ? initialFocusGrade
          : gradeFields[0]?.grade;
      const el = targetGrade ? inputRefs.current[targetGrade] : null;
      if (el) {
        el.focus();
        el.select();
      }
    }, 35);
    return () => window.clearTimeout(timer);
  }, [initialFocusGrade, gradeFields]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !deleting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving, deleting]);

  // Parse all non-empty grade fields into structured entries
  const parsedEntries = useMemo<WholesalePriceEntry[]>(() => {
    const all: WholesalePriceEntry[] = [];
    for (const field of gradeFields) {
      const rawVal = fieldValues[field.grade] ?? '';
      if (!rawVal.trim()) continue;
      const parsed = parseWholesaleGradeFieldInput(
        rawVal,
        field.grade,
        fieldFallbacks[field.grade] || field.defaultTag
      );
      all.push(...parsed);
    }
    return all;
  }, [gradeFields, fieldValues, fieldFallbacks]);

  const previewDisplayModel = useMemo(() => {
    if (existingItem?.displayModel) {
      return sanitizeUniformText(existingItem.displayModel);
    }
    return sanitizeUniformText(
      modelGroup.sharedModels.length > 1
        ? modelGroup.sharedModels.join(' / ')
        : modelGroup.primaryTitle
    );
  }, [existingItem, modelGroup]);

  const previewPriceRaw = useMemo(
    () =>
      parsedEntries.length > 0
        ? formatWholesaleEntriesToPriceRaw(parsedEntries, partType)
        : '',
    [parsedEntries, partType]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier) {
      setErrorMsg('Vui lòng chọn nhà cung cấp.');
      return;
    }
    if (parsedEntries.length === 0) {
      setErrorMsg('Vui lòng nhập ít nhất 1 mức giá hợp lệ (VD: 215k hoặc 215).');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave({
        supplier: selectedSupplier,
        partType,
        existingItem,
        entries: parsedEntries,
      });
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Không thể lưu thay đổi giá sỉ.'));
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedSupplier || !existingItem) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onDelete({
        supplier: selectedSupplier,
        item: existingItem,
      });
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Không thể xóa mã khỏi nhà cung cấp.'));
      setDeleting(false);
    }
  };

  // Lock background page scroll while modal is open (especially important in iOS Launcher Hub / Safari)
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const isBattery = partType === 'battery';

  const modalNode = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.24 } }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[2px] pt-[calc(0.75rem+env(safe-area-inset-top,0px))] px-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wholesale-quick-edit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !deleting) {
          onClose();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 42, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.32, ease: IOS_EASE } }}
        exit={{ opacity: 0, y: 32, scale: 0.97, transition: { duration: 0.24, ease: IOS_EASE } }}
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-[14px] border border-slate-200 shadow-xl overflow-hidden max-h-[calc(100dvh-1.25rem-env(safe-area-inset-top,0px))] sm:max-h-[90dvh] flex flex-col"
      >
        {/* Compact Modal Header: Model Name + Part Type + Supplier Name */}
        <div
          className={`px-4 py-3.5 border-b flex items-start justify-between gap-3 shrink-0 ${
            isBattery
              ? 'bg-emerald-50/80 border-emerald-200/80'
              : 'bg-blue-50/75 border-blue-200/80'
          }`}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center flex-wrap gap-1.5">
              {isBattery ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-extrabold tracking-wide">
                  <BatteryCharging className="w-3.5 h-3.5 shrink-0" />
                  PIN
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] font-extrabold tracking-wide">
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  MÀN HÌNH
                </span>
              )}

              {mode === 'edit' && selectedSupplier ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/90 border border-slate-200/90 text-slate-800 text-[11px] font-bold truncate max-w-[200px]">
                  <Store className="w-3 h-3 text-slate-500 shrink-0" />
                  {sanitizeUniformText(selectedSupplier.name)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
                  <Plus className="w-3 h-3 shrink-0" />
                  Thêm báo giá NCC
                </span>
              )}
            </div>

            <h2
              id="wholesale-quick-edit-title"
              className="text-base font-extrabold text-slate-900 leading-snug truncate"
            >
              {sanitizeUniformText(modelGroup.primaryTitle)}
            </h2>
          </div>

          <button
            type="button"
            disabled={saving || deleting}
            onClick={onClose}
            aria-label="Đóng cửa sổ sửa nhanh giá sỉ"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 hover:text-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Add Mode Controls: 1-Tap Large Supplier Cards (Screen-only; Battery tab removed) */}
          {mode === 'add' && (
            <div className="space-y-2 pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Chọn Nhà cung cấp
                </span>
                <span className="text-[11px] text-slate-400">
                  Chạm để chọn nhanh
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Chọn Nhà cung cấp"
                className="grid grid-cols-2 gap-2"
              >
                {suppliers.map((sup) => {
                  const isSelected = selectedSupplier?.id === sup.id;
                  const alreadyHas = supplierHasQuoteSet.has(sup.id);
                  return (
                    <button
                      key={sup.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setSelectedSupplierId(sup.id)}
                      className={`min-h-[54px] px-3 py-2.5 rounded-xl border-2 text-left transition-all active:scale-[0.98] flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-emerald-50/90 border-emerald-600 shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm font-extrabold leading-snug truncate ${
                            isSelected ? 'text-emerald-950' : 'text-slate-900'
                          }`}
                        >
                          {sanitizeUniformText(sup.name)}
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 truncate ${
                            alreadyHas
                              ? isSelected
                                ? 'text-emerald-700'
                                : 'text-blue-600'
                              : 'text-slate-400'
                          }`}
                        >
                          {alreadyHas ? 'Đã có giá · Sửa' : 'Chưa có giá'}
                        </div>
                      </div>

                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                          isSelected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 bg-slate-50'
                        }`}
                        aria-hidden="true"
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Grade Price Inputs */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                Nhập mức giá theo phân loại
              </span>
              <span className="text-[11px] text-slate-400">
                Để trống nếu NCC không báo
              </span>
            </div>

            <div className="space-y-2.5">
              {gradeFields.map((field) => {
                const isFocusedInitial = initialFocusGrade === field.grade;
                return (
                  <div key={field.grade}>
                    <label
                      htmlFor={`wqe-${field.grade}`}
                      className="block text-xs font-bold text-slate-700 mb-1"
                    >
                      {field.label}
                    </label>
                    <input
                      ref={(el) => {
                        inputRefs.current[field.grade] = el;
                      }}
                      id={`wqe-${field.grade}`}
                      type="text"
                      value={fieldValues[field.grade] ?? ''}
                      onChange={(e) =>
                        setFieldValues((prev) => ({
                          ...prev,
                          [field.grade]: e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl border bg-white text-sm sm:text-base font-bold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                        isFocusedInitial
                          ? 'border-emerald-400 focus:ring-emerald-500 focus:border-emerald-600'
                          : 'border-slate-300 focus:ring-emerald-500 focus:border-emerald-500'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live 2-Way Raw Text Sync Preview */}
          {previewPriceRaw && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/90 px-3 py-2 space-y-0.5">
              <div className="text-[11px] font-semibold text-slate-500">
                Dòng đồng bộ vào bảng giá gốc của{' '}
                <strong className="text-slate-700">
                  {selectedSupplier ? sanitizeUniformText(selectedSupplier.name) : 'NCC'}
                </strong>
                :
              </div>
              <div className="text-xs font-bold text-slate-900 tabular-nums break-words">
                {previewDisplayModel}: {previewPriceRaw}
              </div>
            </div>
          )}

          {/* Inline Delete Confirmation */}
          {confirmingDelete && existingItem && selectedSupplier && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-rose-900 leading-snug">
                Xóa mã này khỏi <strong>{sanitizeUniformText(selectedSupplier.name)}</strong>?
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-white transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="min-h-[34px] px-3 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60 transition-colors"
                >
                  {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
                </button>
              </div>
            </div>
          )}
          </div>

          {/* 3 Clear Action Buttons (Pinned cleanly at bottom with iOS safe-area padding) */}
          <div className="shrink-0 px-4 sm:px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-4 bg-white border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
            {existingItem ? (
              <button
                type="button"
                disabled={saving || deleting}
                onClick={() => setConfirmingDelete((v) => !v)}
                className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[38px] px-2 rounded-lg text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Xóa mã này khỏi NCC</span>
              </button>
            ) : (
              <div className="hidden sm:block" />
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving || deleting}
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition-colors whitespace-nowrap"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold transition-colors active:scale-[0.98] whitespace-nowrap"
              >
                <Check className="w-4 h-4 shrink-0" />
                {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );

  if (typeof document === 'undefined') return modalNode;
  return createPortal(modalNode, document.body);
};
