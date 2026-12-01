import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Category, PriceItem } from '../types';
import { getCategoryTheme } from '../lib/colors';
import { formatZaloQuote } from '../lib/parser';

interface PriceCardProps {
  item: PriceItem;
  category: Category;
  shopName: string;
  zaloFooter?: string;
  onCopied: (message: string) => void;
}

async function copyToClipboard(text: string): Promise<boolean> {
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

export const PriceCard: React.FC<PriceCardProps> = ({
  item,
  category,
  shopName,
  zaloFooter,
  onCopied,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const theme = getCategoryTheme(category.color);

  const handleCopy = async (singlePrice?: string) => {
    const quoteText = formatZaloQuote(
      item,
      category.name,
      shopName,
      zaloFooter,
      singlePrice
    );
    const ok = await copyToClipboard(quoteText);
    if (ok) {
      const key = singlePrice ? `tier-${singlePrice}` : 'all';
      setCopiedKey(key);
      onCopied(
        singlePrice
          ? `Đã copy: ${item.modelName} (${singlePrice})`
          : `Đã copy báo giá ${item.modelName}`
      );
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    }
  };

  const isCopiedAll = copiedKey === 'all';

  return (
    <article className="bg-white rounded-2xl border border-slate-200/90 p-4 flex flex-col justify-between gap-3 transition-colors duration-150 hover:border-blue-300">
      <div>
        {/* Top Row: Category color label + group + Copy button */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 ${theme.badgeBg} ${theme.badgeText}`}
            >
              <span className={`w-1.5 h-1.5 rounded-xs ${theme.swatch}`} aria-hidden="true" />
              {category.name}
            </span>
            {item.groupName && (
              <span className="text-xs text-slate-500 truncate max-w-[180px] sm:max-w-[200px]">
                {item.groupName}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleCopy()}
            aria-label={`Copy báo giá ${item.modelName}`}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 active:scale-[0.97] ${
              isCopiedAll
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700'
            }`}
          >
            {isCopiedAll ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Đã copy
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy báo giá
              </>
            )}
          </button>
        </div>

        {/* Model Name */}
        <h3 className="mt-2.5 text-[17px] sm:text-lg font-bold text-slate-900 leading-snug tracking-tight">
          {item.modelName}
        </h3>
      </div>

      {/* Price Tiers */}
      <div className="pt-2.5 border-t border-slate-100">
        {item.prices.length === 1 ? (
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Giá sửa chữa</span>
            <span className="font-mono tabular-nums text-lg font-bold text-blue-700">
              {item.prices[0]}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {item.prices.map((price, index) => {
              const tierKey = `tier-${price}`;
              const isTierCopied = copiedKey === tierKey;
              return (
                <button
                  key={`${price}-${index}`}
                  type="button"
                  onClick={() => handleCopy(price)}
                  title="Bấm để sao chép riêng mức giá này"
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border text-[15px] font-mono tabular-nums font-bold transition-colors duration-150 active:scale-[0.97] whitespace-nowrap ${
                    isTierCopied
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-slate-50 border-slate-200/80 text-blue-700 hover:border-blue-400 hover:bg-blue-50/60'
                  }`}
                >
                  <span className="font-sans text-[11px] font-medium text-slate-400">
                    #{index + 1}
                  </span>
                  <span>{price}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
};
