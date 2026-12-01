import React, { useState } from 'react';
import { Check, Copy, Pencil } from 'lucide-react';
import { Category, PriceItem } from '../types';
import {
  getCategoryIcon,
  getCategoryTheme,
  getCompactCategoryBorderClass,
} from '../lib/colors';
import {
  cleanRetailModelDisplay,
  formatZaloQuote,
  normalizeRetailPriceTokens,
  sanitizeUniformText,
} from '../lib/parser';

interface CategoryPriceBlockProps {
  category: Category;
  items: PriceItem[];
  shopName: string;
  zaloFooter?: string;
  isAdmin?: boolean;
  onQuickEdit?: (item: PriceItem, category: Category) => void;
  onItemInteracted?: (item: PriceItem) => void;
  onCopied: (message: string) => void;
}

export interface CompactSearchResultCardProps extends CategoryPriceBlockProps {
  hideModelName?: boolean;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Compact Horizontal Card for Retail (IPHONE) Search Results:
 * - Pure white card, rounded-lg, 4px category-colored left border, no big header/icon/count clutter
 * - Row 1: Bold Category Name (+ parenthetical note & optional model name) | Frameless Pencil & Copy icons
 * - Row 2: Normalized XXXk price tags in a horizontal wrap row
 */
export const CompactSearchResultCard: React.FC<CompactSearchResultCardProps> = ({
  category,
  items,
  shopName,
  zaloFooter,
  isAdmin = false,
  hideModelName = false,
  onQuickEdit,
  onItemInteracted,
  onCopied,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const borderLeftClass = getCompactCategoryBorderClass(category.name, category.color);
  const cleanCategoryName = sanitizeUniformText(category.name);

  const handleCopy = async (item: PriceItem, singlePrice?: string) => {
    onItemInteracted?.(item);
    const cleanedModel = cleanRetailModelDisplay(item.modelName);
    const quoteText = formatZaloQuote(
      item,
      cleanCategoryName,
      shopName,
      zaloFooter,
      singlePrice
    );
    const ok = await copyTextToClipboard(quoteText);
    if (!ok) {
      onCopied('Không thể sao chép trên trình duyệt này');
      return;
    }

    const key = singlePrice ? `${item.id}::${singlePrice}` : item.id;
    setCopiedId(key);
    onCopied(
      singlePrice
        ? `Đã copy: ${cleanCategoryName} · ${cleanedModel.fullClean} (${singlePrice})`
        : `Đã copy: ${cleanCategoryName} · ${cleanedModel.fullClean}`
    );
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1700);
  };

  return (
    <section
      aria-label={`Giá ${cleanCategoryName}`}
      className={`bg-white rounded-lg border border-slate-200/80 border-l-4 ${borderLeftClass} overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]`}
    >
      <div className="divide-y divide-gray-100">
        {items.map((item) => {
          const cleaned = cleanRetailModelDisplay(item.modelName);
          const normalizedPrices = normalizeRetailPriceTokens(item.prices, item.priceRaw);
          const isRowCopied = copiedId === item.id;

          return (
            <div key={item.id} className="px-3 py-2.5">
              {/* Row 1: Category Name (+ note / optional model) | Frameless Pencil + Copy Icons */}
              <div className="flex justify-between items-center gap-2">
                <div className="flex items-baseline flex-wrap gap-x-1.5 gap-y-0.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => onItemInteracted?.(item)}
                    className="text-left text-[15px] font-bold text-[#0F172A] leading-snug hover:text-blue-700 transition-colors"
                  >
                    {cleanCategoryName}
                  </button>
                  {!hideModelName && cleaned.baseModel && (
                    <span className="text-xs font-semibold text-slate-600 leading-snug">
                      · {cleaned.baseModel}
                    </span>
                  )}
                  {cleaned.note && (
                    <span className="text-xs text-gray-500 leading-snug">
                      {cleaned.note}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isAdmin && onQuickEdit && (
                    <button
                      type="button"
                      onClick={() => onQuickEdit(item, category)}
                      title={`Sửa nhanh ${cleanCategoryName} - ${cleaned.fullClean}`}
                      aria-label={`Sửa nhanh giá ${cleanCategoryName} ${cleaned.fullClean}`}
                      className="p-1 text-gray-400 hover:text-blue-600 transition-colors rounded active:scale-[0.94]"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopy(item)}
                    title={`Copy báo giá ${cleanCategoryName} - ${cleaned.fullClean}`}
                    aria-label={`Copy báo giá ${cleanCategoryName} ${cleaned.fullClean}`}
                    className={`p-1 transition-colors rounded active:scale-[0.94] ${
                      isRowCopied
                        ? 'text-emerald-600'
                        : 'text-gray-400 hover:text-blue-600'
                    }`}
                  >
                    {isRowCopied ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Row 2: Horizontal Normalized XXXk Price Tags */}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {normalizedPrices.map((cleanPrice, pIdx) => {
                  const tierKey = `${item.id}::${cleanPrice}`;
                  const isTierCopied = copiedId === tierKey;
                  return (
                    <button
                      key={`${cleanPrice}-${pIdx}`}
                      type="button"
                      onClick={() => handleCopy(item, cleanPrice)}
                      title={`Bấm để copy mức giá ${cleanPrice}`}
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[13px] sm:text-sm font-bold tabular-nums transition-colors active:scale-[0.97] whitespace-nowrap ${
                        isTierCopied
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                          : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#0F172A] hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-700'
                      }`}
                    >
                      {cleanPrice}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export const CategoryPriceBlock: React.FC<CategoryPriceBlockProps> = ({
  category,
  items,
  shopName,
  zaloFooter,
  isAdmin = false,
  onQuickEdit,
  onItemInteracted,
  onCopied,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const theme = getCategoryTheme(category.color);
  const borderLeftClass = getCompactCategoryBorderClass(category.name, category.color);
  const Icon = getCategoryIcon(category.name);
  const cleanCategoryName = sanitizeUniformText(category.name);

  const handleCopy = async (item: PriceItem, singlePrice?: string) => {
    onItemInteracted?.(item);
    const cleanedModel = cleanRetailModelDisplay(item.modelName);
    const quoteText = formatZaloQuote(
      item,
      cleanCategoryName,
      shopName,
      zaloFooter,
      singlePrice
    );
    const ok = await copyTextToClipboard(quoteText);
    if (!ok) {
      onCopied('Không thể sao chép trên trình duyệt này');
      return;
    }

    const key = singlePrice ? `${item.id}::${singlePrice}` : item.id;
    setCopiedId(key);
    onCopied(
      singlePrice
        ? `Đã copy: ${cleanCategoryName} · ${cleanedModel.fullClean} (${singlePrice})`
        : `Đã copy: ${cleanCategoryName} · ${cleanedModel.fullClean}`
    );
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1700);
  };

  return (
    <section
      aria-label={`Bảng giá ${cleanCategoryName}`}
      className={`bg-white rounded-[12px] border border-slate-200/85 border-l-4 ${borderLeftClass} overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
    >
      {/* Prominent Category Header (used when browsing an entire category) */}
      <div
        className={`px-4 py-3 ${theme.headerBg} border-b ${theme.headerBorder} flex items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-8 h-8 rounded-lg ${theme.iconBg} ${theme.iconText} flex items-center justify-center shrink-0 shadow-2xs`}
            aria-hidden="true"
          >
            <Icon className="w-4 h-4" />
          </span>
          <h2
            className={`text-base sm:text-[17px] font-extrabold tracking-tight truncate ${theme.headerText}`}
          >
            {cleanCategoryName}
          </h2>
        </div>

        <span
          className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${theme.headerText} opacity-80`}
        >
          {items.length} dòng máy
        </span>
      </div>

      {/* Model Rows separated by ultra-thin dividers */}
      <div className="divide-y divide-gray-100">
        {items.map((item, idx) => {
          const prevGroup = idx > 0 ? items[idx - 1].groupName : '';
          const showGroupLabel = Boolean(item.groupName) && item.groupName !== prevGroup;
          const cleaned = cleanRetailModelDisplay(item.modelName);
          const normalizedPrices = normalizeRetailPriceTokens(item.prices, item.priceRaw);
          const isRowCopied = copiedId === item.id;

          return (
            <div
              key={item.id}
              className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/75 transition-colors duration-150"
            >
              <div className="min-w-0 flex-1">
                {showGroupLabel && (
                  <div className="text-[11px] font-semibold text-slate-400 truncate mb-0.5">
                    {sanitizeUniformText(item.groupName)}
                  </div>
                )}

                <div className="flex items-baseline flex-wrap gap-x-1.5 gap-y-0.5">
                  <button
                    type="button"
                    onClick={() => onItemInteracted?.(item)}
                    className="text-left text-[15px] sm:text-base font-bold text-[#0F172A] leading-snug hover:text-blue-700 transition-colors"
                  >
                    {cleaned.baseModel}
                  </button>
                  {cleaned.note && (
                    <span className="text-xs text-gray-500">{cleaned.note}</span>
                  )}
                </div>

                {/* Normalized XXXk Price Tags */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {normalizedPrices.map((cleanPrice, pIdx) => {
                    const tierKey = `${item.id}::${cleanPrice}`;
                    const isTierCopied = copiedId === tierKey;
                    return (
                      <button
                        key={`${cleanPrice}-${pIdx}`}
                        type="button"
                        onClick={() => handleCopy(item, cleanPrice)}
                        title={`Bấm để copy mức giá ${cleanPrice}`}
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[13px] sm:text-sm font-bold tabular-nums transition-colors duration-150 active:scale-[0.97] whitespace-nowrap ${
                          isTierCopied
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#0F172A] hover:border-blue-400 hover:bg-blue-50/50 hover:text-blue-700'
                        }`}
                      >
                        {cleanPrice}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact action icons on right corner */}
              <div className="flex items-center gap-1 shrink-0">
                {isAdmin && onQuickEdit && (
                  <button
                    type="button"
                    onClick={() => onQuickEdit(item, category)}
                    title={`Sửa nhanh ${cleaned.fullClean}`}
                    aria-label={`Sửa nhanh giá ${cleanCategoryName} ${cleaned.fullClean}`}
                    className="p-1.5 text-gray-400 hover:text-blue-600 transition-colors rounded-md active:scale-[0.95]"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleCopy(item)}
                  title={`Copy báo giá ${cleanCategoryName} - ${cleaned.fullClean}`}
                  aria-label={`Copy báo giá ${cleanCategoryName} ${cleaned.fullClean}`}
                  className={`p-1.5 transition-colors rounded-md active:scale-[0.95] ${
                    isRowCopied
                      ? 'text-emerald-600'
                      : 'text-gray-400 hover:text-blue-600'
                  }`}
                >
                  {isRowCopied ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
