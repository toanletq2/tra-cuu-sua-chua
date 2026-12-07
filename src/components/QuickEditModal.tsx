import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { Check, Trash2, Wand2, X } from 'lucide-react';
import { Category, PriceItem, VALIDATION_LIMITS } from '../types';
import { getCategoryIcon, getCategoryTheme } from '../lib/colors';
import { formatFirestoreErrorMessage } from '../lib/firebase';
import { IOS_EASE } from './PageTransition';
import {
  normalizeIphoneModelName,
  normalizePricePortion,
  sanitizeUniformText,
  splitPriceTiers,
} from '../lib/parser';

interface QuickEditModalProps {
  item: PriceItem;
  category: Category;
  onSave: (newModelName: string, newPriceRaw: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}

export const QuickEditModal: React.FC<QuickEditModalProps> = ({
  item,
  category,
  onSave,
  onDelete,
  onClose,
}) => {
  const [modelInput, setModelInput] = useState(() => sanitizeUniformText(item.modelName));
  const [priceInput, setPriceInput] = useState(() =>
    normalizePricePortion(item.priceRaw || item.prices.join(' – '))
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const priceInputRef = useRef<HTMLInputElement>(null);

  const theme = getCategoryTheme(category.color);
  const CategoryIcon = getCategoryIcon(category.name);

  // Auto-focus on the Price input so Admin can edit price immediately
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (priceInputRef.current) {
        priceInputRef.current.focus();
        priceInputRef.current.select();
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, []);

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

  const previewTiers = useMemo(() => splitPriceTiers(priceInput), [priceInput]);

  const normalizedModelPreview = useMemo(
    () => normalizeIphoneModelName(modelInput, item.groupName),
    [modelInput, item.groupName]
  );
  const canNormalizeModel =
    normalizedModelPreview.length > 0 && normalizedModelPreview !== modelInput.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanModel = sanitizeUniformText(modelInput).trim();
    const cleanPrice = normalizePricePortion(priceInput);

    if (!cleanModel) {
      setErrorMsg('Vui lòng nhập tên model máy.');
      return;
    }
    if (!cleanPrice || splitPriceTiers(cleanPrice).length === 0) {
      setErrorMsg('Vui lòng nhập mức giá hợp lệ.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave(cleanModel, cleanPrice);
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Không thể cập nhật giá.'));
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onDelete();
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Không thể xóa dòng này.'));
      setDeleting(false);
    }
  };

  // Lock background page scroll while modal is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const modalNode = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.24 } }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-[2px] pt-[calc(0.75rem+env(safe-area-inset-top,0px))] px-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-edit-title"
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
        className={`w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-[14px] border border-slate-200 border-l-4 ${theme.borderLeft} shadow-xl overflow-hidden max-h-[calc(100dvh-1.25rem-env(safe-area-inset-top,0px))] sm:max-h-[90dvh] flex flex-col`}
      >
        {/* Modal Category Header */}
        <div
          className={`px-4 py-3 ${theme.headerBg} border-b ${theme.headerBorder} flex items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-lg ${theme.iconBg} ${theme.iconText} flex items-center justify-center shrink-0`}
            >
              <CategoryIcon className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className={`text-xs font-bold uppercase tracking-wide ${theme.headerText} opacity-80`}>
                Sửa nhanh · {sanitizeUniformText(category.name)}
              </div>
              <h2
                id="quick-edit-title"
                className={`text-sm sm:text-base font-extrabold truncate ${theme.headerText}`}
              >
                {sanitizeUniformText(item.modelName)}
              </h2>
            </div>
          </div>

          <button
            type="button"
            disabled={saving || deleting}
            onClick={onClose}
            aria-label="Đóng cửa sổ sửa nhanh"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 hover:text-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-5 space-y-4"
        >
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* Model Name Input */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="quick-edit-model"
                className="text-xs font-bold text-slate-700"
              >
                Tên model
              </label>
              {canNormalizeModel && (
                <button
                  type="button"
                  onClick={() => setModelInput(normalizedModelPreview)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-800"
                >
                  <Wand2 className="w-3 h-3" />
                  Đổi thành "{normalizedModelPreview}"
                </button>
              )}
            </div>
            <input
              id="quick-edit-model"
              type="text"
              maxLength={VALIDATION_LIMITS.MODEL_NAME_MAX}
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              placeholder="VD: iPhone 12 Pro Max"
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          {/* Price Input (Auto-focused) */}
          <div>
            <label
              htmlFor="quick-edit-price"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Mức giá (ngăn cách nhiều mức bằng dấu <span className="font-extrabold">-</span> hoặc <span className="font-extrabold">–</span>)
            </label>
            <input
              ref={priceInputRef}
              id="quick-edit-price"
              type="text"
              maxLength={VALIDATION_LIMITS.PRICE_RAW_MAX}
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="VD: 950k – 1.650k – 2.100k"
              className="w-full min-h-[48px] px-3.5 rounded-xl border-2 border-blue-400 bg-white text-base font-bold tabular-nums text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-600"
            />

            {/* Live mini pill preview */}
            {previewTiers.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400 mr-1">
                  Hiển thị:
                </span>
                {previewTiers.map((tier, idx) => (
                  <span
                    key={`${tier}-${idx}`}
                    className={`px-2.5 py-0.5 rounded-full border text-xs font-bold tabular-nums ${theme.priceTagBg} ${theme.priceTagBorder} ${theme.priceTagText}`}
                  >
                    {tier}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Delete Confirmation Bar */}
          {confirmingDelete ? (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-rose-900">
                Xóa hẳn dòng "{sanitizeUniformText(item.modelName)}"?
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-slate-700 hover:bg-white transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60 transition-colors"
                >
                  {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
                </button>
              </div>
            </div>
          ) : null}

          {/* Action Footer */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => setConfirmingDelete((v) => !v)}
              title="Xóa dòng này"
              aria-label="Xóa dòng giá này"
              className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                confirmingDelete
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'border-slate-200 text-slate-500 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700'
              }`}
            >
              <Trash2 className="w-4 h-4" />
              <span className="hidden sm:inline">Xóa dòng</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || deleting}
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition-colors"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold transition-colors active:scale-[0.98]"
              >
                <Check className="w-4 h-4" />
                {saving ? 'Đang lưu...' : 'Lưu'}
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
