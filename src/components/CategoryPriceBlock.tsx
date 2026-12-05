import React, { useState } from 'react';
import { Check, Copy, Pencil } from 'lucide-react';
import { Category, PriceItem } from '../types';
import {
  getCategoryIcon,
  getCategoryTheme,
  getCompactCategoryBorderClass,
  getSolidCategoryHeaderBgClass,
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

export type CompactSearchResultCardProps = CategoryPriceBlockProps;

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
 * High-Contrast Service Card for Retail (IPHONE) Search Results (matching ANDROID style):
 * - White rounded-xl card, overflow-hidden, shadow-sm (no left border)
 * - Solid bold-colored header bar: White icon + uppercase Category Name | translucent white Model Name pill
 * - White body: optional muted note + prominent blue price tags (#EFF6FF / #BFDBFE / #1D4ED8) | frameless Pencil & Copy icons
 */
export const CompactSearchResultCard: React.FC<CompactSearchResultCardProps> = ({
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
  const headerBgClass = getSolidCategoryHeaderBgClass(category.name);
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

  // Group consecutive/matching items sharing the same clean baseModel into 1 card;
  // if a broad search (e.g. "12") matched multiple distinct models in this category,
  // render each distinct model as its own clean card so the header model pill is always exact.
  const modelGroups: Array<{ baseModel: string; groupItems: PriceItem[] }> = [];
  const groupByKey = new Map<string, { baseModel: string; groupItems: PriceItem[] }>();
  for (const item of items) {
    const cleaned = cleanRetailModelDisplay(item.modelName);
    const key = cleaned.baseModel.toLowerCase();
    let bucket = groupByKey.get(key);
    if (!bucket) {
      bucket = { baseModel: cleaned.baseModel, groupItems: [] };
      groupByKey.set(key, bucket);
      modelGroups.push(bucket);
    }
    bucket.groupItems.push(item);
  }

  return (
    <>
      {modelGroups.map(({ baseModel, groupItems }) => (
        <section
          key={`${category.id}::${baseModel}`}
          aria-label={`Giá ${cleanCategoryName} ${baseModel}`}
          className="bg-white rounded-xl overflow-hidden shadow-sm border border-slate-200/75"
        >
          {/* High-Contrast Solid-Color Service Header Bar */}
          <div
            className={`px-3.5 py-2 ${headerBgClass} flex items-center justify-between gap-2`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Icon className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
              <h3 className="text-sm sm:text-[15px] font-bold uppercase text-white truncate">
                {cleanCategoryName}
              </h3>
            </div>

            {baseModel && (
              <span className="bg-white/20 text-white text-[13px] font-semibold px-2.5 py-0.5 rounded-full truncate max-w-[55%] shrink-0">
                {baseModel}
              </span>
            )}
          </div>

          {/* White Card Body: Prominent Blue Price Tags + Compact Action Icons */}
          <div className="bg-white divide-y divide-gray-100">
            {groupItems.map((item) => {
              const cleaned = cleanRetailModelDisplay(item.modelName);
              const normalizedPrices = normalizeRetailPriceTokens(
                item.prices,
                item.priceRaw
              );
              const isRowCopied = copiedId === item.id;

              return (
                <div
                  key={item.id}
                  className="p-3 bg-white flex items-center justify-between gap-2"
                >
                  {/* Left: Optional Note + Prominent Blue Price Tags */}
                  <div className="min-w-0 flex-1">
                    {cleaned.note && (
                      <div className="text-xs text-gray-500 mb-1.5 leading-snug">
                        {cleaned.note}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {normalizedPrices.map((cleanPrice, pIdx) => {
                        const tierKey = `${item.id}::${cleanPrice}`;
                        const isTierCopied = copiedId === tierKey;
                        return (
                          <button
                            key={`${cleanPrice}-${pIdx}`}
                            type="button"
                            onClick={() => handleCopy(item, cleanPrice)}
                            title={`Bấm để copy mức giá ${cleanPrice}`}
                            className={`inline-flex items-center px-3 py-1 rounded-lg border text-[16px] sm:text-[17px] font-bold tabular-nums transition-colors active:scale-[0.97] whitespace-nowrap ${
                              isTierCopied
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8] hover:bg-blue-100/80 hover:border-blue-300'
                            }`}
                          >
                            {cleanPrice}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Compact Action Icons (Admin Pencil + Copy) */}
                  <div className="shrink-0 flex items-center gap-1">
                    {isAdmin && onQuickEdit && (
                      <button
                        type="button"
                        onClick={() => onQuickEdit(item, category)}
                        title={`Sửa nhanh ${cleanCategoryName} - ${cleaned.fullClean}`}
                        aria-label={`Sửa nhanh giá ${cleanCategoryName} ${cleaned.fullClean}`}
                        className="p-1.5 text-gray-400 hover:text-blue-600 transition-colors rounded-md active:scale-[0.94]"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCopy(item)}
                      title={`Copy báo giá ${cleanCategoryName} - ${cleaned.fullClean}`}
                      aria-label={`Copy báo giá ${cleanCategoryName} ${cleaned.fullClean}`}
                      className={`p-1.5 transition-colors rounded-md active:scale-[0.94] ${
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
      ))}
    </>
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
                    className="text-left text-[16px] sm:text-[17px] font-bold text-[#0F172A] leading-snug hover:text-blue-700 transition-colors"
                  >
                    {cleaned.baseModel}
                  </button>
                  {cleaned.note && (
                    <span className="text-[13px] text-gray-500">{cleaned.note}</span>
                  )}
                </div>

                {/* Normalized XXXk Price Tags */}
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  {normalizedPrices.map((cleanPrice, pIdx) => {
                    const tierKey = `${item.id}::${cleanPrice}`;
                    const isTierCopied = copiedId === tierKey;
                    return (
                      <button
                        key={`${cleanPrice}-${pIdx}`}
                        type="button"
                        onClick={() => handleCopy(item, cleanPrice)}
                        title={`Bấm để copy mức giá ${cleanPrice}`}
                        className={`inline-flex items-center px-3 py-1 rounded-lg border text-[16px] sm:text-[17px] font-bold tabular-nums transition-colors duration-150 active:scale-[0.97] whitespace-nowrap ${
                          isTierCopied
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8] hover:bg-blue-100/80 hover:border-blue-300'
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
