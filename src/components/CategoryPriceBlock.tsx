import React, { useState } from 'react';
import { Check, Copy, Pencil } from 'lucide-react';
import { Category, PriceItem } from '../types';
import { getCategoryIcon, getCategoryTheme } from '../lib/colors';
import { formatZaloQuote, sanitizeUniformText } from '../lib/parser';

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
  const Icon = getCategoryIcon(category.name);

  const handleCopy = async (item: PriceItem, singlePrice?: string) => {
    onItemInteracted?.(item);
    const quoteText = formatZaloQuote(
      item,
      category.name,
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
        ? `Đã copy: ${category.name} · ${item.modelName} (${singlePrice})`
        : `Đã copy: ${category.name} · ${item.modelName}`
    );
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1700);
  };

  return (
    <section
      aria-label={`Bảng giá ${category.name}`}
      className={`bg-white rounded-[12px] border border-slate-200/85 border-l-4 ${theme.borderLeft} overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
    >
      {/* Prominent Category Header */}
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
            {sanitizeUniformText(category.name)}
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
          const isRowCopied = copiedId === item.id;

          return (
            <div
              key={item.id}
              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/75 transition-colors duration-150"
            >
              <div className="min-w-0 flex-1">
                {showGroupLabel && (
                  <div className="text-[11px] font-semibold text-slate-400 truncate mb-0.5">
                    {sanitizeUniformText(item.groupName)}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onItemInteracted?.(item)}
                  className="text-left text-[15px] sm:text-base font-bold text-slate-900 leading-snug hover:text-blue-700 transition-colors"
                >
                  {sanitizeUniformText(item.modelName)}
                </button>

                {/* Price Tiers as crisp distinct pills/tags */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {item.prices.map((price, pIdx) => {
                    const cleanPrice = sanitizeUniformText(price);
                    const tierKey = `${item.id}::${cleanPrice}`;
                    const isTierCopied = copiedId === tierKey;
                    return (
                      <button
                        key={`${cleanPrice}-${pIdx}`}
                        type="button"
                        onClick={() => handleCopy(item, cleanPrice)}
                        title={`Bấm để copy mức giá ${cleanPrice}`}
                        className={`inline-flex items-center min-h-[28px] px-2.5 py-0.5 rounded-full border text-[13px] sm:text-sm font-bold tabular-nums transition-colors duration-150 active:scale-[0.97] whitespace-nowrap ${
                          isTierCopied
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : `${theme.priceTagBg} ${theme.priceTagBorder} ${theme.priceTagText} ${theme.priceTagHover}`
                        }`}
                      >
                        {cleanPrice}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact action icon(s) on right corner */}
              <div className="flex items-center gap-1.5 shrink-0">
                {isAdmin && onQuickEdit && (
                  <button
                    type="button"
                    onClick={() => onQuickEdit(item, category)}
                    title={`Sửa nhanh ${item.modelName}`}
                    aria-label={`Sửa nhanh giá ${category.name} ${item.modelName}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-amber-200/90 bg-amber-50/70 text-amber-700 hover:bg-amber-100 hover:border-amber-300 transition-colors duration-150 shrink-0 active:scale-[0.95]"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleCopy(item)}
                  title={`Copy báo giá ${category.name} - ${item.modelName}`}
                  aria-label={`Copy báo giá ${category.name} ${item.modelName}`}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border transition-colors duration-150 shrink-0 active:scale-[0.95] ${
                    isRowCopied
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-slate-50 border-slate-200/80 text-slate-500 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700'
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
