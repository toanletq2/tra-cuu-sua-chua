import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  BatteryCharging,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Copy,
  Cpu,
  Layers,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Store,
  X,
  Zap,
} from 'lucide-react';
import {
  ScreenGrade,
  WHOLESALE_BRANDS,
  WholesaleBrand,
  WholesaleGrade,
  WholesaleItem,
  WholesalePartType,
  WholesalePriceEntry,
  WholesaleSupplier,
} from '../types';
import { normalizeText, sanitizeUniformText } from '../lib/parser';
import {
  buildWholesaleComparisonCards,
  calculateCustomerPriceFromWholesale,
  formatCustomerQuoteForCopy,
  formatWholesaleEntriesToPriceRaw,
  groupComparisonCardsByModel,
  parseWholesaleRawTable,
  syncWholesaleRawTextOnDelete,
  syncWholesaleRawTextOnUpsert,
  WholesaleComparisonCardData,
  WholesaleModelAccordionGroup,
  WholesaleSupplierQuoteRow,
} from '../lib/wholesaleParser';
import {
  quickDeleteWholesaleItem,
  quickUpsertWholesaleItem,
} from '../lib/wholesaleService';
import {
  clearWholesaleRecentSearches,
  loadWholesaleRecentSearches,
  saveWholesaleRecentSearchTerm,
} from '../lib/cache';
import { ExpandCollapse, SlideTransition } from './PageTransition';
import { WholesaleQuickEditModal } from './WholesaleQuickEditModal';

const HISTORY_IDLE_SAVE_MS = 1500;
const PAGE_SIZE = 40;

const AppleIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
  </svg>
);

const SamsungBadgeIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => (
  <span
    className={`inline-flex items-center justify-center font-black leading-none tracking-tighter select-none ${className}`}
    aria-hidden="true"
  >
    S
  </span>
);

interface BrandVisualConfig {
  displayName: string;
  cardBg: string;
  cardBorder: string;
  cardHoverBorder: string;
  expandedBorderLeft: string;
  expandedBorder: string;
  expandedHeaderBg: string;
  circleBg: string;
  circleRing: string;
  textColor: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  activeTabBg: string;
  Icon: React.FC<{ className?: string }>;
}

const BRAND_VISUAL_MAP: Record<WholesaleBrand, BrandVisualConfig> = {
  iPhone: {
    displayName: 'iPhone',
    cardBg: 'bg-[#F8FAFC]',
    cardBorder: 'border-[#1E293B]/20',
    cardHoverBorder: 'hover:border-[#1E293B]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#1E293B]',
    expandedBorder: 'border-slate-300',
    expandedHeaderBg: 'bg-[#F8FAFC]',
    circleBg: 'bg-[#1E293B]',
    circleRing: 'ring-[#1E293B]/15',
    textColor: 'text-[#1E293B]',
    badgeBg: 'bg-[#F8FAFC]',
    badgeText: 'text-[#1E293B]',
    badgeBorder: 'border-[#1E293B]/25',
    activeTabBg: 'bg-[#1E293B] text-white',
    Icon: AppleIcon,
  },
  Samsung: {
    displayName: 'Samsung',
    cardBg: 'bg-[#EFF6FF]',
    cardBorder: 'border-[#1D4ED8]/20',
    cardHoverBorder: 'hover:border-[#1D4ED8]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#2563EB]',
    expandedBorder: 'border-blue-300',
    expandedHeaderBg: 'bg-[#EFF6FF]',
    circleBg: 'bg-[#1D4ED8]',
    circleRing: 'ring-[#1D4ED8]/15',
    textColor: 'text-[#1D4ED8]',
    badgeBg: 'bg-[#EFF6FF]',
    badgeText: 'text-[#1D4ED8]',
    badgeBorder: 'border-[#1D4ED8]/25',
    activeTabBg: 'bg-[#1D4ED8] text-white',
    Icon: SamsungBadgeIcon,
  },
  Oppo: {
    displayName: 'Oppo',
    cardBg: 'bg-[#ECFDF5]',
    cardBorder: 'border-[#059669]/20',
    cardHoverBorder: 'hover:border-[#059669]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#059669]',
    expandedBorder: 'border-emerald-300',
    expandedHeaderBg: 'bg-[#ECFDF5]',
    circleBg: 'bg-[#059669]',
    circleRing: 'ring-[#059669]/15',
    textColor: 'text-[#059669]',
    badgeBg: 'bg-[#ECFDF5]',
    badgeText: 'text-[#059669]',
    badgeBorder: 'border-[#059669]/25',
    activeTabBg: 'bg-[#059669] text-white',
    Icon: Smartphone,
  },
  Xiaomi: {
    displayName: 'Xiaomi',
    cardBg: 'bg-[#FFF7ED]',
    cardBorder: 'border-[#EA580C]/20',
    cardHoverBorder: 'hover:border-[#EA580C]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#EA580C]',
    expandedBorder: 'border-orange-300',
    expandedHeaderBg: 'bg-[#FFF7ED]',
    circleBg: 'bg-[#EA580C]',
    circleRing: 'ring-[#EA580C]/15',
    textColor: 'text-[#EA580C]',
    badgeBg: 'bg-[#FFF7ED]',
    badgeText: 'text-[#EA580C]',
    badgeBorder: 'border-[#EA580C]/25',
    activeTabBg: 'bg-[#EA580C] text-white',
    Icon: Smartphone,
  },
  Realme: {
    displayName: 'Realme',
    cardBg: 'bg-[#FFFBEB]',
    cardBorder: 'border-[#D97706]/25',
    cardHoverBorder: 'hover:border-[#D97706]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#D97706]',
    expandedBorder: 'border-amber-300',
    expandedHeaderBg: 'bg-[#FFFBEB]',
    circleBg: 'bg-[#D97706]',
    circleRing: 'ring-[#D97706]/15',
    textColor: 'text-[#D97706]',
    badgeBg: 'bg-[#FFFBEB]',
    badgeText: 'text-[#D97706]',
    badgeBorder: 'border-[#D97706]/25',
    activeTabBg: 'bg-[#D97706] text-white',
    Icon: Zap,
  },
  Vivo: {
    displayName: 'Vivo',
    cardBg: 'bg-[#F0F9FF]',
    cardBorder: 'border-[#0284C7]/20',
    cardHoverBorder: 'hover:border-[#0284C7]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#0284C7]',
    expandedBorder: 'border-sky-300',
    expandedHeaderBg: 'bg-[#F0F9FF]',
    circleBg: 'bg-[#0284C7]',
    circleRing: 'ring-[#0284C7]/15',
    textColor: 'text-[#0284C7]',
    badgeBg: 'bg-[#F0F9FF]',
    badgeText: 'text-[#0284C7]',
    badgeBorder: 'border-[#0284C7]/25',
    activeTabBg: 'bg-[#0284C7] text-white',
    Icon: Smartphone,
  },
  Khác: {
    displayName: 'Hãng khác',
    cardBg: 'bg-[#F1F5F9]',
    cardBorder: 'border-[#475569]/20',
    cardHoverBorder: 'hover:border-[#475569]',
    expandedBorderLeft: 'border-l-[5px] border-l-[#2563EB]',
    expandedBorder: 'border-blue-300',
    expandedHeaderBg: 'bg-[#EFF6FF]',
    circleBg: 'bg-[#475569]',
    circleRing: 'ring-[#475569]/15',
    textColor: 'text-[#475569]',
    badgeBg: 'bg-[#F1F5F9]',
    badgeText: 'text-[#475569]',
    badgeBorder: 'border-[#475569]/25',
    activeTabBg: 'bg-[#475569] text-white',
    Icon: Cpu,
  },
};

interface GradeSubCardVisual {
  title: string;
  shortBadge: string;
  headerBg: string;
  softBg: string;
  softBorder: string;
  isBattery: boolean;
}

const GRADE_SUBCARD_VISUAL: Record<WholesaleGrade, GradeSubCardVisual> = {
  lcd: {
    title: 'MÀN LCD / INCELL / QX',
    shortBadge: 'QX / LCD',
    headerBg: 'bg-[#2563EB]',
    softBg: 'bg-blue-50/40',
    softBorder: 'border-blue-200/80',
    isBattery: false,
  },
  oled: {
    title: 'MÀN IC / OLED',
    shortBadge: 'IC / OLED',
    headerBg: 'bg-[#D97706]',
    softBg: 'bg-amber-50/40',
    softBorder: 'border-amber-200/80',
    isBattery: false,
  },
  zin: {
    title: 'MÀN ZIN',
    shortBadge: 'Màn Zin',
    headerBg: 'bg-[#7C3AED]',
    softBg: 'bg-violet-50/40',
    softBorder: 'border-violet-200/80',
    isBattery: false,
  },
  other: {
    title: 'MÀN KHÁC',
    shortBadge: 'Khác',
    headerBg: 'bg-[#475569]',
    softBg: 'bg-slate-50',
    softBorder: 'border-slate-200',
    isBattery: false,
  },
  bat_std: {
    title: 'PIN CHUẨN / THƯỜNG',
    shortBadge: 'Pin Chuẩn',
    headerBg: 'bg-[#16A34A]',
    softBg: 'bg-emerald-50/40',
    softBorder: 'border-emerald-200/80',
    isBattery: true,
  },
  bat_dlc: {
    title: 'PIN DLC / LOẠI TỐT',
    shortBadge: 'Pin DLC',
    headerBg: 'bg-[#0D9488]',
    softBg: 'bg-teal-50/40',
    softBorder: 'border-teal-200/80',
    isBattery: true,
  },
};

const QUICK_GRADE_FILTERS: Array<{
  value: 'all' | ScreenGrade;
  label: string;
  activeClass: string;
}> = [
  { value: 'all', label: 'Tất cả', activeClass: 'bg-slate-900 text-white border-slate-900' },
  { value: 'lcd', label: 'QX / LCD', activeClass: 'bg-[#2563EB] text-white border-[#2563EB]' },
  { value: 'oled', label: 'IC / OLED', activeClass: 'bg-[#D97706] text-white border-[#D97706]' },
  { value: 'zin', label: 'Màn Zin', activeClass: 'bg-[#7C3AED] text-white border-[#7C3AED]' },
];

function formatCompactQuoteDate(date: Date | null | undefined): {
  text: string;
  isStale: boolean;
} {
  if (!date) return { text: 'Chưa rõ', isStale: true };
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs >= -60_000 && diffMs < 5 * 60_000) {
    return { text: 'Vừa xong', isStale: false };
  }
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return { text: 'Hôm nay', isStale: false };
  if (diffDays === 1) return { text: 'Hôm qua', isStale: false };

  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return { text: `${dd}/${mm}`, isStale: diffDays >= 7 };
}

interface WholesalePartDetailBlockProps {
  card: WholesaleComparisonCardData;
  isAdmin: boolean;
  canViewWholesaleCost: boolean;
  canViewSupplierName: boolean;
  gradeFilter: 'all' | ScreenGrade;
  supplierAliasMap: Map<string, string>;
  copiedRowKey: string | null;
  onCopyQuote: (
    card: WholesaleComparisonCardData,
    quote: WholesaleSupplierQuoteRow,
    rowKey: string
  ) => void;
  onQuickEditQuote: (
    card: WholesaleComparisonCardData,
    quote: WholesaleSupplierQuoteRow
  ) => void;
}

/**
 * Compact 1-Line-Per-Grade Accordion Summary (Method 1):
 * - Default collapsed state shows ONLY 1 crisp line per screen grade (QX/LCD, IC/OLED, Màn Zin)
 *   featuring the cheapest supplier + customer price (+ cost price when permitted) + quick Copy.
 * - Tapping any grade row smoothly expands all competing suppliers for that grade (cheapest first)
 *   with full metadata (grade subtype, shipping notes, freshness date, quick edit).
 */
const WholesalePartDetailBlock: React.FC<WholesalePartDetailBlockProps> = ({
  card,
  isAdmin,
  canViewWholesaleCost,
  canViewSupplierName,
  gradeFilter,
  supplierAliasMap,
  copiedRowKey,
  onCopyQuote,
  onQuickEditQuote,
}) => {
  const [expandedGrades, setExpandedGrades] = useState<Set<WholesaleGrade>>(() => new Set());

  const nonEmptySections = useMemo(
    () =>
      card.gradeSections.filter((section) => {
        if (section.quotes.length === 0) return false;
        if (gradeFilter !== 'all' && section.grade !== gradeFilter) return false;
        return true;
      }),
    [card.gradeSections, gradeFilter]
  );

  const toggleGrade = (grade: WholesaleGrade) => {
    setExpandedGrades((prev) => {
      const next = new Set(prev);
      if (next.has(grade)) next.delete(grade);
      else next.add(grade);
      return next;
    });
  };

  if (nonEmptySections.length === 0) return null;

  return (
    <div className="min-w-0 divide-y divide-slate-200/80 bg-white rounded-xl border border-slate-200/85 overflow-hidden">
      {nonEmptySections.map((section) => {
        const visual = GRADE_SUBCARD_VISUAL[section.grade] || GRADE_SUBCARD_VISUAL.other;
        const sortedQuotes = [...section.quotes].sort((a, b) => {
          if (a.amount !== b.amount) return a.amount - b.amount;
          return a.supplierName.localeCompare(b.supplierName, 'vi');
        });
        const bestQuote = sortedQuotes[0];
        if (!bestQuote) return null;

        const isGradeExpanded = expandedGrades.has(section.grade);
        const extraQuotesCount = Math.max(0, sortedQuotes.length - 1);
        const bestCustomerPrice = calculateCustomerPriceFromWholesale(bestQuote.amount);
        const bestSupplierName = canViewSupplierName
          ? sanitizeUniformText(bestQuote.supplierName)
          : (supplierAliasMap.get(bestQuote.supplierId) ?? 'NCC 1');
        const summaryRowKey = `${card.key}-${section.grade}-best`;
        const isBestCopied = copiedRowKey === summaryRowKey;

        return (
          <section key={section.grade} aria-label={visual.title} className="min-w-0">
            {/* Compact 1-Line Grade Summary Row (Cheapest Supplier First) */}
            <div className="px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors">
              <button
                type="button"
                aria-expanded={isGradeExpanded}
                onClick={() => toggleGrade(section.grade)}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left focus-visible:outline-none"
              >
                {/* Left: Colored Grade Pill + Cheapest Supplier Name + "+N" count */}
                <div className="min-w-0 flex-1 flex items-center gap-2">
                  <span
                    className={`inline-flex items-center justify-center min-w-[74px] sm:min-w-[82px] px-2 py-1 rounded-lg ${visual.headerBg} text-white text-[11px] sm:text-xs font-extrabold tracking-tight uppercase whitespace-nowrap shrink-0 shadow-2xs`}
                  >
                    {visual.shortBadge}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[14px] sm:text-[15px] font-bold text-[#0F172A] truncate">
                        {bestSupplierName}
                      </span>
                      {extraQuotesCount > 0 && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-slate-600 text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0">
                          +{extraQuotesCount}
                        </span>
                      )}
                    </div>
                    {bestQuote.label && (
                      <div className="text-[11px] sm:text-xs text-slate-500 truncate leading-tight mt-0.5">
                        {sanitizeUniformText(bestQuote.label)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Middle-Right: Cheapest Customer Price (+ Cost Price if allowed) */}
                <div className="flex flex-col items-end shrink-0">
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[15px] sm:text-[16px] font-extrabold text-[#1D4ED8] tabular-nums whitespace-nowrap">
                    {bestCustomerPrice.displayPrice}
                  </span>
                  {canViewWholesaleCost && (
                    <span className="text-[11px] sm:text-xs font-semibold text-slate-500 tabular-nums whitespace-nowrap mt-0.5 pr-0.5">
                      Vốn: {bestQuote.displayPrice}
                    </span>
                  )}
                </div>
              </button>

              {/* Right Quick Actions: Copy Cheapest Quote + Expand Chevron */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onCopyQuote(card, bestQuote, summaryRowKey)}
                  aria-label={`Copy giá báo khách ${bestCustomerPrice.displayPrice}`}
                  title={`Copy báo giá khách (${bestCustomerPrice.displayPrice})`}
                  className={`min-h-[32px] min-w-[32px] w-8 h-8 flex items-center justify-center rounded-lg border transition-colors active:scale-[0.95] ${
                    isBestCopied
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white border-blue-200/90 text-[#1D4ED8] hover:bg-[#EFF6FF]'
                  }`}
                >
                  {isBestCopied ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  aria-expanded={isGradeExpanded}
                  aria-label={
                    isGradeExpanded
                      ? `Thu gọn danh sách NCC ${visual.shortBadge}`
                      : `Xem tất cả ${sortedQuotes.length} báo giá ${visual.shortBadge}`
                  }
                  onClick={() => toggleGrade(section.grade)}
                  className={`min-h-[32px] min-w-[32px] w-8 h-8 flex items-center justify-center rounded-lg border transition-all ${
                    isGradeExpanded
                      ? 'bg-slate-800 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isGradeExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Expanded Competing Suppliers Breakdown (Cheapest -> Most Expensive) */}
            <ExpandCollapse open={isGradeExpanded}>
              <div className="bg-[#F8FAFC] border-t border-slate-200/80 px-3 sm:px-3.5 py-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500 px-0.5">
                  <span>So sánh {sortedQuotes.length} báo giá · {visual.shortBadge}</span>
                  <span>Rẻ nhất → Cao hơn</span>
                </div>

                <div className="bg-white rounded-lg border border-slate-200/85 divide-y divide-slate-100 overflow-hidden">
                  {sortedQuotes.map((quote, qIdx) => {
                    const rowKey = `${card.key}-${section.grade}-${quote.supplierId}-${qIdx}`;
                    const dateInfo = formatCompactQuoteDate(quote.supplierUpdatedAt);
                    const isCopied = copiedRowKey === rowKey;
                    const isFirstCheapest = qIdx === 0 && quote.amount > 0;
                    const customerPrice = calculateCustomerPriceFromWholesale(quote.amount);
                    const displaySupplierName = canViewSupplierName
                      ? sanitizeUniformText(quote.supplierName)
                      : (supplierAliasMap.get(quote.supplierId) ?? `NCC ${qIdx + 1}`);
                    const secondaryMetaText = [
                      quote.label ? sanitizeUniformText(quote.label) : '',
                      canViewSupplierName && quote.supplierNote
                        ? sanitizeUniformText(quote.supplierNote)
                        : '',
                      dateInfo.text,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <div
                        key={rowKey}
                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-bold text-[#0F172A] truncate">
                              {displaySupplierName}
                            </span>
                            {isFirstCheapest && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#16A34A] text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                                Rẻ nhất
                              </span>
                            )}
                          </div>
                          {secondaryMetaText && (
                            <div className="text-[12px] text-slate-500 truncate mt-0.5">
                              {secondaryMetaText}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="flex flex-col items-end">
                            <span className="text-sm font-extrabold text-[#1D4ED8] tabular-nums whitespace-nowrap">
                              Khách: {customerPrice.displayPrice}
                            </span>
                            {canViewWholesaleCost && (
                              <span className="text-[11px] font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                                Vốn: {quote.displayPrice}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onCopyQuote(card, quote, rowKey)}
                            aria-label={`Copy giá báo khách ${customerPrice.displayPrice}`}
                            title={`Copy báo giá khách (${customerPrice.displayPrice})`}
                            className={`min-h-[30px] min-w-[30px] w-7.5 h-7.5 flex items-center justify-center rounded-lg border transition-colors active:scale-[0.95] ${
                              isCopied
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white border-blue-200/90 text-[#1D4ED8] hover:bg-[#EFF6FF]'
                            }`}
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => onQuickEditQuote(card, quote)}
                              aria-label={`Sửa nhanh giá ${displaySupplierName}`}
                              title={`Sửa nhanh giá ${displaySupplierName}`}
                              className="min-h-[30px] min-w-[30px] w-7.5 h-7.5 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-700 hover:border-blue-300 hover:bg-blue-50/50 transition-colors active:scale-[0.95]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </ExpandCollapse>
          </section>
        );
      })}
    </div>
  );
};

interface QuickEditModalTarget {
  mode: 'edit' | 'add';
  modelGroup: WholesaleModelAccordionGroup;
  initialPartType: WholesalePartType;
  initialSupplierId: string;
  initialItemId?: string | null;
  initialFocusGrade?: WholesaleGrade;
}

interface WholesaleLookupViewProps {
  suppliers: WholesaleSupplier[];
  items: WholesaleItem[];
  loading: boolean;
  isAdmin: boolean;
  canViewWholesaleCost?: boolean;
  canViewSupplierName?: boolean;
  searchQuery: string;
  onSearchQueryChange: (nextVal: string) => void;
  submitSignal: number;
  onNotify: (msg: string) => void;
  onOptimisticSuppliersUpdate?: (
    updater: (prev: WholesaleSupplier[]) => WholesaleSupplier[]
  ) => { rollback: () => void };
}

export const WholesaleLookupView: React.FC<WholesaleLookupViewProps> = ({
  suppliers,
  items,
  loading,
  isAdmin,
  canViewWholesaleCost = isAdmin,
  canViewSupplierName = true,
  searchQuery,
  onSearchQueryChange,
  submitSignal,
  onNotify,
  onOptimisticSuppliersUpdate,
}) => {
  // Instant frame-level deferred search (replaces 150ms debounce lag)
  const debouncedQuery = useDeferredValue(searchQuery);
  const activePartType: WholesalePartType = 'screen';
  const [selectedBrand, setSelectedBrand] = useState<WholesaleBrand | null>(null);
  const [selectedGradeFilter, setSelectedGradeFilter] = useState<'all' | ScreenGrade>('all');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [copiedRowKey, setCopiedRowKey] = useState<string | null>(null);
  const [quickEditTarget, setQuickEditTarget] = useState<QuickEditModalTarget | null>(
    null
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadWholesaleRecentSearches()
  );

  const lastAutoExpandSignatureRef = useRef<string>('');
  const recordedQueryRef = useRef<string>('');
  const prevQueryRef = useRef<string>(searchQuery);
  const lastHandledSubmitRef = useRef<number>(submitSignal);

  useEffect(() => {
    if (!searchQuery.trim()) {
      recordedQueryRef.current = '';
    }
  }, [searchQuery]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [debouncedQuery, selectedBrand, activePartType]);

  const suppliersMap = useMemo(() => {
    const map = new Map<string, WholesaleSupplier>();
    for (const s of suppliers) {
      map.set(s.id, s);
    }
    return map;
  }, [suppliers]);

  // Deterministic anonymized aliases ("NCC 1", "NCC 2", ...) when canViewSupplierName is false
  const supplierAliasMap = useMemo(() => {
    const map = new Map<string, string>();
    suppliers.forEach((s, idx) => {
      map.set(s.id, `NCC ${idx + 1}`);
    });
    return map;
  }, [suppliers]);

  // Screen-only comparison cards for wholesale lookup (battery data stays intact in Firestore/Admin)
  const screenComparisonCards = useMemo(
    () => buildWholesaleComparisonCards(items, suppliersMap, '', 'all', 'screen'),
    [items, suppliersMap]
  );

  // Unified screen model groups
  const allModelGroupsForPartType = useMemo<WholesaleModelAccordionGroup[]>(
    () => groupComparisonCardsByModel(screenComparisonCards),
    [screenComparisonCards]
  );

  // Exact unique model count per brand (matches Layer 2 row count 1-to-1)
  const modelCountByBrand = useMemo(() => {
    const counts = new Map<WholesaleBrand, number>();
    for (const brand of [...WHOLESALE_BRANDS, 'Khác' as WholesaleBrand]) {
      counts.set(brand, 0);
    }
    for (const group of allModelGroupsForPartType) {
      for (const b of group.brands) {
        counts.set(b, (counts.get(b) ?? 0) + 1);
      }
    }
    return counts;
  }, [allModelGroupsForPartType]);

  // Show "Hãng khác" card ONLY if data actually contains at least 1 model in "Khác"
  const visibleBrandsList = useMemo<WholesaleBrand[]>(() => {
    const otherCount = modelCountByBrand.get('Khác') ?? 0;
    return otherCount > 0 ? [...WHOLESALE_BRANDS, 'Khác'] : [...WHOLESALE_BRANDS];
  }, [modelCountByBrand]);

  const isSearching = debouncedQuery.trim().length > 0;
  const isShowingResults = isSearching || selectedBrand !== null;

  // Search results unified per model across ALL brands for activePartType
  const searchModelGroupsAllBrands = useMemo<WholesaleModelAccordionGroup[]>(() => {
    if (!isSearching) return [];
    const matchedCards = buildWholesaleComparisonCards(
      items,
      suppliersMap,
      debouncedQuery,
      'all',
      activePartType
    );
    return groupComparisonCardsByModel(matchedCards);
  }, [isSearching, items, suppliersMap, debouncedQuery, activePartType]);

  // Per-brand match counts while searching
  const searchMatchCountByBrand = useMemo(() => {
    if (!isSearching) return null;
    const counts = new Map<WholesaleBrand | 'all', number>();
    counts.set('all', searchModelGroupsAllBrands.length);
    for (const group of searchModelGroupsAllBrands) {
      for (const b of group.brands) {
        counts.set(b, (counts.get(b) || 0) + 1);
      }
    }
    return counts;
  }, [isSearching, searchModelGroupsAllBrands]);

  // Final unified model list displayed in Layer 2 / Layer 3 (filtered by Brand & Quick Screen Grade Pill)
  const displayedModels = useMemo<WholesaleModelAccordionGroup[]>(() => {
    if (!isShowingResults) return [];
    const baseList = isSearching
      ? !selectedBrand
        ? searchModelGroupsAllBrands
        : searchModelGroupsAllBrands.filter(
            (group) => group.brand === selectedBrand || group.brands.includes(selectedBrand)
          )
      : allModelGroupsForPartType.filter(
          (group) => group.brand === selectedBrand || group.brands.includes(selectedBrand!)
        );

    if (selectedGradeFilter === 'all') return baseList;
    return baseList.filter((group) =>
      Boolean(
        group.screenCard?.gradeSections.some(
          (sec) => sec.grade === selectedGradeFilter && sec.quotes.length > 0
        )
      )
    );
  }, [
    isShowingResults,
    isSearching,
    selectedBrand,
    selectedGradeFilter,
    searchModelGroupsAllBrands,
    allModelGroupsForPartType,
  ]);

  // Smart auto-expand behavior:
  // Because each grade is now a compact 1-line summary row, up to 4 matching models fit cleanly on screen!
  useEffect(() => {
    const matchBucket =
      displayedModels.length === 0
        ? 'empty'
        : displayedModels.length <= 4
          ? `few:${displayedModels.map((m) => m.key).join(',')}`
          : 'many';
    const signature = `${debouncedQuery.trim().toLowerCase()}||${selectedBrand ?? 'ALL'}||${selectedGradeFilter}||${activePartType}||${matchBucket}`;

    if (lastAutoExpandSignatureRef.current === signature) {
      return;
    }
    lastAutoExpandSignatureRef.current = signature;

    if (isSearching && displayedModels.length > 0 && displayedModels.length <= 4) {
      setExpandedKeys(new Set(displayedModels.map((m) => m.key)));
    } else {
      setExpandedKeys(new Set());
    }
  }, [debouncedQuery, selectedBrand, selectedGradeFilter, activePartType, isSearching, displayedModels]);

  const visibleModels = useMemo(
    () => displayedModels.slice(0, visibleLimit),
    [displayedModels, visibleLimit]
  );

  const remainingCount = Math.max(0, displayedModels.length - visibleModels.length);

  const areAllVisibleExpanded = useMemo(() => {
    if (visibleModels.length === 0) return false;
    return visibleModels.every((m) => expandedKeys.has(m.key));
  }, [visibleModels, expandedKeys]);

  // Anti-junk Rule #3: Save to wholesale recent history only after user stops typing for 1.5s
  // AND there is at least 1 matching model in results.
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || trimmed !== debouncedQuery.trim()) return;
    if (displayedModels.length === 0) return;

    const normalizedSig = normalizeText(trimmed);
    if (!normalizedSig || recordedQueryRef.current === normalizedSig) return;

    const timer = window.setTimeout(() => {
      const termToSave =
        displayedModels.length === 1
          ? sanitizeUniformText(displayedModels[0].primaryTitle)
          : trimmed;
      recordedQueryRef.current = normalizedSig;
      setRecentSearches((prev) => saveWholesaleRecentSearchTerm(prev, termToSave));
    }, HISTORY_IDLE_SAVE_MS);

    return () => window.clearTimeout(timer);
  }, [searchQuery, debouncedQuery, displayedModels]);

  const handleToggleModel = (modelKey: string, canonicalModelTitle?: string) => {
    const willExpand = !expandedKeys.has(modelKey);
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(modelKey)) next.delete(modelKey);
      else next.add(modelKey);
      return next;
    });

    // Anti-junk Rule #1: When user clicks to expand a model's details, save its standardized model name.
    if (willExpand && canonicalModelTitle) {
      const cleanTitle = sanitizeUniformText(canonicalModelTitle);
      if (cleanTitle) {
        setRecentSearches((prev) => saveWholesaleRecentSearchTerm(prev, cleanTitle));
        if (searchQuery.trim()) {
          recordedQueryRef.current = normalizeText(searchQuery.trim());
        }
      }
    }
  };

  const handleToggleExpandAll = () => {
    if (areAllVisibleExpanded) {
      setExpandedKeys(new Set());
    } else {
      setExpandedKeys(new Set(visibleModels.map((m) => m.key)));
    }
  };

  const [layerDirection, setLayerDirection] = useState<number>(1);
  const [brandTabDirection, setBrandTabDirection] = useState<number>(1);

  const handleSelectBrand = (nextBrand: WholesaleBrand | null) => {
    if (!isShowingResults && nextBrand !== null) {
      setLayerDirection(1);
      setBrandTabDirection(1);
    } else {
      const prevIdx =
        selectedBrand === null ? -1 : visibleBrandsList.indexOf(selectedBrand);
      const nextIdx =
        nextBrand === null ? -1 : visibleBrandsList.indexOf(nextBrand);
      setBrandTabDirection(nextIdx >= prevIdx ? 1 : -1);
    }
    setSelectedBrand(nextBrand);
  };

  // Sync controlled searchQuery transitions (when user types/clears in the unified header search bar)
  useEffect(() => {
    const prev = prevQueryRef.current;
    if (prev === searchQuery) return;
    prevQueryRef.current = searchQuery;

    if (!prev.trim() && searchQuery.trim()) {
      setLayerDirection(1);
      setSelectedBrand(null);
    } else if (prev.trim() && !searchQuery.trim() && selectedBrand === null) {
      setLayerDirection(-1);
    } else if (searchQuery.trim() && selectedBrand !== null) {
      setSelectedBrand(null);
    }
  }, [searchQuery, selectedBrand]);

  const handleReturnToBrandGrid = () => {
    setLayerDirection(-1);
    onSearchQueryChange('');
    setSelectedBrand(null);
    setExpandedKeys(new Set());
    recordedQueryRef.current = '';
    if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePickRecentSearch = (term: string) => {
    const cleanTerm = sanitizeUniformText(term);
    if (!cleanTerm) return;
    setLayerDirection(1);
    recordedQueryRef.current = normalizeText(cleanTerm);
    setRecentSearches((prev) => saveWholesaleRecentSearchTerm(prev, cleanTerm));
    setSelectedBrand(null);
    onSearchQueryChange(cleanTerm);
  };

  const handleClearRecentSearches = () => {
    setRecentSearches(clearWholesaleRecentSearches());
  };

  const handleCopyQuote = async (
    card: WholesaleComparisonCardData,
    quote: WholesaleSupplierQuoteRow,
    rowKey: string
  ) => {
    const customerPrice = calculateCustomerPriceFromWholesale(quote.amount);
    const copyText = formatCustomerQuoteForCopy({
      partType: card.partType,
      modelTitle: card.primaryTitle,
      grade: quote.grade,
      label: quote.label,
      customerDisplayPrice: customerPrice.displayPrice,
    });
    try {
      await navigator.clipboard.writeText(copyText);
      setCopiedRowKey(rowKey);
      onNotify(`Đã copy: ${copyText}`);
      window.setTimeout(() => {
        setCopiedRowKey((prev) => (prev === rowKey ? null : prev));
      }, 1600);
    } catch {
      onNotify('Không thể copy vào bộ nhớ tạm trên thiết bị này');
    }
  };

  const handleOpenQuickEditQuote = (
    group: WholesaleModelAccordionGroup,
    card: WholesaleComparisonCardData,
    quote: WholesaleSupplierQuoteRow
  ) => {
    if (!isAdmin) return;
    setQuickEditTarget({
      mode: 'edit',
      modelGroup: group,
      initialPartType: card.partType,
      initialSupplierId: quote.supplierId,
      initialItemId: quote.itemId,
      initialFocusGrade: quote.grade,
    });
  };

  const handleOpenAddQuote = (group: WholesaleModelAccordionGroup) => {
    if (!isAdmin || suppliers.length === 0) return;
    const defaultPartType: WholesalePartType = 'screen';

    // Prefer pre-selecting a supplier that does NOT yet have a quote for this model & partType
    const targetKeys = new Set<string>(
      [group.primaryTitle, ...group.sharedModels].map((m) => normalizeText(m)).filter(Boolean)
    );
    const existingSupplierIds = new Set<string>();
    for (const it of items) {
      const itPart: WholesalePartType = it.partType === 'battery' ? 'battery' : 'screen';
      if (itPart !== defaultPartType) continue;
      if (
        targetKeys.has(normalizeText(it.primaryModel)) ||
        targetKeys.has(normalizeText(it.displayModel)) ||
        it.sharedModels.some((m) => targetKeys.has(normalizeText(m)))
      ) {
        existingSupplierIds.add(it.supplierId);
      }
    }
    const preferredSupplier =
      suppliers.find((s) => !existingSupplierIds.has(s.id)) ?? suppliers[0];

    setQuickEditTarget({
      mode: 'add',
      modelGroup: group,
      initialPartType: defaultPartType,
      initialSupplierId: preferredSupplier.id,
      initialItemId: null,
    });
  };

  const handleSaveQuickEdit = async (payload: {
    supplier: WholesaleSupplier;
    partType: WholesalePartType;
    existingItem: WholesaleItem | null;
    entries: WholesalePriceEntry[];
  }) => {
    if (!quickEditTarget) return;
    const { modelGroup } = quickEditTarget;
    const allSupplierPartItems = items.filter(
      (it) =>
        it.supplierId === payload.supplier.id &&
        (it.partType === 'battery' ? 'battery' : 'screen') === payload.partType
    );

    const displayModel =
      modelGroup.sharedModels.length > 1
        ? modelGroup.sharedModels.join(' / ')
        : modelGroup.primaryTitle;
    const primaryModel = modelGroup.sharedModels[0] || modelGroup.primaryTitle;
    const sharedModels =
      modelGroup.sharedModels.length > 0
        ? modelGroup.sharedModels
        : [modelGroup.primaryTitle];

    // 0ms optimistic update: immediately reflect new price & "Rẻ nhất" shift before network finishes
    const optimisticPriceRaw = formatWholesaleEntriesToPriceRaw(
      payload.entries,
      payload.partType
    );
    const optimisticRawText = syncWholesaleRawTextOnUpsert({
      rawText: payload.supplier.rawText,
      targetItem: payload.existingItem,
      displayModel: payload.existingItem ? payload.existingItem.displayModel : displayModel,
      primaryModel: payload.existingItem ? payload.existingItem.primaryModel : primaryModel,
      sharedModels: payload.existingItem ? payload.existingItem.sharedModels : sharedModels,
      brand: payload.existingItem ? payload.existingItem.brand : modelGroup.brand,
      priceRaw: optimisticPriceRaw,
    });
    const optimisticCount = parseWholesaleRawTable(optimisticRawText, 'screen').items.length;
    const now = new Date();

    const optimisticHandle = onOptimisticSuppliersUpdate?.((prev) =>
      prev.map((s) =>
        s.id === payload.supplier.id
          ? {
              ...s,
              rawText: optimisticRawText,
              itemCount: optimisticCount,
              screenUpdatedAt: now,
              updatedAt: now,
            }
          : s
      )
    );

    // Keep the edited model expanded so Admin immediately sees the updated price & "Rẻ nhất" shift
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      next.add(modelGroup.key);
      return next;
    });

    try {
      await quickUpsertWholesaleItem({
        supplier: payload.supplier,
        partType: payload.partType,
        existingItem: payload.existingItem,
        allSupplierPartItems,
        brand: modelGroup.brand,
        brands: modelGroup.brands,
        primaryModel,
        displayModel,
        sharedModels,
        groupName: modelGroup.brand,
        entries: payload.entries,
      });
      setQuickEditTarget(null);
      onNotify('Đã cập nhật giá màn hình');
    } catch (err) {
      optimisticHandle?.rollback();
      throw err;
    }
  };

  const handleDeleteQuickEdit = async (payload: {
    supplier: WholesaleSupplier;
    item: WholesaleItem;
  }) => {
    const partType: WholesalePartType =
      payload.item.partType === 'battery' ? 'battery' : 'screen';
    const allSupplierPartItems = items.filter(
      (it) =>
        it.supplierId === payload.supplier.id &&
        (it.partType === 'battery' ? 'battery' : 'screen') === partType
    );

    const optimisticRawText = syncWholesaleRawTextOnDelete(
      payload.supplier.rawText,
      payload.item
    );
    const optimisticCount = parseWholesaleRawTable(optimisticRawText, 'screen').items.length;
    const now = new Date();

    const optimisticHandle = onOptimisticSuppliersUpdate?.((prev) =>
      prev.map((s) =>
        s.id === payload.supplier.id
          ? {
              ...s,
              rawText: optimisticRawText,
              itemCount: optimisticCount,
              screenUpdatedAt: now,
              updatedAt: now,
            }
          : s
      )
    );

    try {
      await quickDeleteWholesaleItem({
        supplier: payload.supplier,
        item: payload.item,
        allSupplierPartItems,
      });
      setQuickEditTarget(null);
      onNotify('Đã xóa mã khỏi nhà cung cấp');
    } catch (err) {
      optimisticHandle?.rollback();
      throw err;
    }
  };

  // Handle Enter / Mobile Search button submitted from the unified header search form
  useEffect(() => {
    if (submitSignal === lastHandledSubmitRef.current) return;
    lastHandledSubmitRef.current = submitSignal;

    const trimmed = searchQuery.trim();

    if (trimmed) {
      const matchedCards = buildWholesaleComparisonCards(
        items,
        suppliersMap,
        trimmed,
        'all',
        activePartType
      );
      const matchedGroups = groupComparisonCardsByModel(matchedCards);
      const termToSave =
        matchedGroups.length === 1
          ? sanitizeUniformText(matchedGroups[0].primaryTitle)
          : trimmed;
      recordedQueryRef.current = normalizeText(trimmed);
      setRecentSearches((prev) => saveWholesaleRecentSearchTerm(prev, termToSave));
    }
  }, [submitSignal, searchQuery, items, suppliersMap, activePartType]);

  const activeBrandVisual = selectedBrand ? BRAND_VISUAL_MAP[selectedBrand] : null;

  return (
    <div className="space-y-3">
      {/* Compact Quick Screen-Grade Filter Pills + Stats Row (Search bar is unified in top sticky header) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div
          role="group"
          aria-label="Lọc nhanh loại màn hình"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {QUICK_GRADE_FILTERS.map((opt) => {
            const active = selectedGradeFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedGradeFilter(opt.value)}
                className={`min-h-[34px] px-3 rounded-lg border text-xs font-bold transition-all whitespace-nowrap shrink-0 active:scale-[0.97] ${
                  active
                    ? `${opt.activeClass} shadow-2xs`
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] sm:text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
          {suppliers.length} NCC · {allModelGroupsForPartType.length} mã màn hình
        </span>
      </div>

      {/* Ultra-Compact Single-Row Horizontal Recent Wholesale Searches (Hidden until >= 1 lookup, shown only when search input is empty) */}
      {!searchQuery.trim() &&
        !isShowingResults &&
        suppliers.length > 0 &&
        recentSearches.length > 0 && (
          <div
            aria-label="10 máy tra cứu giá sỉ gần nhất"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap py-0.5 -mx-4 px-4 sm:mx-0 sm:px-0"
          >
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 shrink-0">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Gần đây:</span>
            </span>
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => handlePickRecentSearch(term)}
                className="inline-flex items-center px-2.5 py-1 rounded-full bg-white border border-[#E5E7EB] text-xs font-medium text-slate-700 hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50/40 active:scale-[0.97] transition-colors shrink-0"
              >
                {term}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClearRecentSearches}
              className="text-xs font-medium text-slate-400 hover:text-rose-600 px-1.5 py-1 transition-colors shrink-0"
            >
              Xóa
            </button>
          </div>
        )}

      {/* Main Content Area */}
      {loading ? (
        /* Instant Skeleton matching Layer 1 Brand Grid */
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white rounded-[12px] border border-slate-200 p-4 space-y-3 animate-pulse min-h-[132px]"
            >
              <div className="w-11 h-11 rounded-full bg-slate-100" />
              <div className="h-5 w-24 bg-slate-100 rounded" />
              <div className="h-3.5 w-16 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : suppliers.length === 0 ? (
        /* Empty State: No Suppliers Yet */
        <div className="bg-white rounded-[12px] border border-slate-200 p-6 sm:p-8 text-center max-w-xl mx-auto space-y-3">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Chưa có dữ liệu bảng giá màn hình
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {isAdmin ? (
                <>
                  Vui lòng bấm nút <strong>Quản trị</strong> ở góc trên bên phải để thêm nhà cung cấp và nhập bảng giá sỉ màn hình.
                </>
              ) : (
                'Bảng giá màn hình đang được cập nhật. Vui lòng quay lại sau.'
              )}
            </p>
          </div>
        </div>
      ) : (
        <SlideTransition
          viewKey={isShowingResults ? 'wholesale-results' : 'wholesale-brands'}
          direction={layerDirection}
        >
        {!isShowingResults ? (
        /* ================= LAYER 1: BRAND CARDS GRID ================= */
        <section aria-label="Chọn hãng điện thoại tra giá sỉ">
          <div className="flex items-baseline justify-between gap-2 mb-3 px-0.5">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
              Chọn hãng điện thoại
            </h2>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {visibleBrandsList.length} hãng · {allModelGroupsForPartType.length} mã máy
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {visibleBrandsList.map((brand) => {
              const visual = BRAND_VISUAL_MAP[brand];
              const BrandIcon = visual.Icon;
              const uniqueCount = modelCountByBrand.get(brand) ?? 0;

              return (
                <button
                  key={brand}
                  type="button"
                  onClick={() => handleSelectBrand(brand)}
                  className={`group rounded-[12px] border ${visual.cardBg} ${visual.cardBorder} ${visual.cardHoverBorder} p-4 text-left transition-all hover:shadow-sm active:scale-[0.98] flex flex-col justify-between min-h-[132px] shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span
                      className={`w-11 h-11 rounded-full ${visual.circleBg} text-white ring-4 ${visual.circleRing} flex items-center justify-center shrink-0 shadow-xs`}
                      aria-hidden="true"
                    >
                      <BrandIcon className="w-5 h-5 text-[18px]" />
                    </span>
                    <ChevronRight
                      className={`w-4 h-4 opacity-45 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all shrink-0 ${visual.textColor}`}
                    />
                  </div>

                  <div className="mt-3.5">
                    <div
                      className={`text-base sm:text-[18px] font-extrabold leading-snug tracking-tight ${visual.textColor}`}
                    >
                      {visual.displayName}
                    </div>
                    <div className="text-xs sm:text-[13px] font-semibold text-slate-600 tabular-nums mt-0.5">
                      {uniqueCount} mã máy
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        /* ================= LAYER 2 & LAYER 3: 3-LEVEL ACCORDION VIEW ================= */
        <div className="space-y-3">
          {/* Compact Navigation Bar: "← Tất cả hãng" + Horizontal Quick Brand Tabs */}
          <nav
            aria-label="Điều hướng hãng điện thoại"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
          >
            <button
              type="button"
              onClick={handleReturnToBrandGrid}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-700 hover:border-slate-400 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98]"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Tất cả hãng</span>
            </button>

            {isSearching && (
              <button
                type="button"
                onClick={() => handleSelectBrand(null)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
                  selectedBrand === null
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-emerald-300'
                }`}
              >
                <span>Mọi hãng</span>
                <span
                  className={`text-xs tabular-nums ${
                    selectedBrand === null ? 'text-emerald-100' : 'text-slate-400'
                  }`}
                >
                  {searchMatchCountByBrand?.get('all') ?? 0}
                </span>
              </button>
            )}

            {visibleBrandsList.map((brand) => {
              const isActive = selectedBrand === brand;
              const visual = BRAND_VISUAL_MAP[brand];
              const BrandIcon = visual.Icon;
              const count = isSearching
                ? (searchMatchCountByBrand?.get(brand) ?? 0)
                : (modelCountByBrand.get(brand) ?? 0);

              if (isSearching && count === 0 && !isActive) return null;

              return (
                <button
                  key={brand}
                  type="button"
                  onClick={() => handleSelectBrand(brand)}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
                    isActive
                      ? `${visual.activeTabBg} shadow-xs`
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <BrandIcon
                    className={`w-3.5 h-3.5 text-[13px] shrink-0 ${
                      isActive ? 'text-white' : visual.textColor
                    }`}
                  />
                  <span>{visual.displayName}</span>
                  <span
                    className={`text-xs tabular-nums ${
                      isActive ? 'text-white/80' : 'text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>

          <SlideTransition
            viewKey={
              isSearching
                ? `ws-search-${selectedBrand ?? 'all'}`
                : `ws-brand-${selectedBrand ?? 'none'}`
            }
            direction={brandTabDirection}
            className="space-y-3"
          >

          {/* List Summary Bar + "Mở rộng tất cả / Thu gọn tất cả" Toggle */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center flex-wrap gap-2 text-xs sm:text-sm text-slate-600 min-w-0">
              {activeBrandVisual && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-bold text-xs ${activeBrandVisual.badgeBg} ${activeBrandVisual.badgeText} ${activeBrandVisual.badgeBorder}`}
                >
                  <activeBrandVisual.Icon className="w-3.5 h-3.5 text-[12px]" />
                  {activeBrandVisual.displayName}
                </span>
              )}
              <span className="truncate">
                <strong className="text-slate-900 tabular-nums">
                  {displayedModels.length}
                </strong>{' '}
                mã máy
                {isSearching && (
                  <>
                    {' '}
                    khớp <strong className="text-emerald-700">"{debouncedQuery.trim()}"</strong>
                  </>
                )}
              </span>
            </div>

            {visibleModels.length > 0 && (
              <button
                type="button"
                onClick={handleToggleExpandAll}
                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 transition-colors whitespace-nowrap shrink-0"
              >
                {areAllVisibleExpanded ? (
                  <>
                    <ChevronsDownUp className="w-3.5 h-3.5 shrink-0" />
                    <span>Thu gọn tất cả</span>
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="w-3.5 h-3.5 shrink-0" />
                    <span>Mở rộng tất cả</span>
                  </>
                )}
              </button>
            )}
          </div>

          {displayedModels.length === 0 ? (
            /* Empty Results State */
            <div className="bg-white rounded-[12px] border border-slate-200 p-8 text-center max-w-lg mx-auto">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <Search className="w-5 h-5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                Không tìm thấy mã máy phù hợp
              </h2>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                Thử gõ mã ngắn hơn như <strong>12 pm</strong>, <strong>a50</strong>,{' '}
                <strong>note 11</strong>, <strong>c11</strong>.
              </p>
              <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                {selectedGradeFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedGradeFilter('all')}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    Xem tất cả loại màn
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReturnToBrandGrid}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                >
                  Quay lại lưới hãng
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* LAYER 2 (Compact Model Rows) + LAYER 3 (Prominent Full-Border Expanded Block) */}
              <div className="space-y-2">
                {visibleModels.map((group) => {
                  const isExpanded = expandedKeys.has(group.key);
                  const hasBothParts = Boolean(group.screenCard && group.batteryCard);
                  const hasSharedModels = group.sharedModels.length > 1;
                  const showBrandBadges = isSearching || group.brands.length > 1;
                  const cleanModelTitle = sanitizeUniformText(group.primaryTitle);

                  return (
                    <article
                      key={group.key}
                      className={`bg-white rounded-[12px] border overflow-hidden transition-all ${
                        isExpanded
                          ? 'border-slate-300 shadow-md !my-3'
                          : 'border-[#E5E7EB] hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                      }`}
                    >
                      {/* LAYER 2 / EXPANDED TOP HEADER */}
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => handleToggleModel(group.key, cleanModelTitle)}
                        className={`w-full min-h-[60px] px-3.5 sm:px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                          isExpanded
                            ? 'bg-white border-b border-slate-200'
                            : 'bg-white hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-1.5">
                            <h2
                              className={`leading-snug text-[#111827] transition-all ${
                                isExpanded
                                  ? 'text-[17px] sm:text-[18px] font-bold tracking-tight'
                                  : 'text-[16px] sm:text-[17px] font-bold'
                              }`}
                            >
                              {cleanModelTitle}
                            </h2>

                            <div className="flex items-center flex-wrap gap-1.5">
                              {/* Show Brand Badge when searching across brands or shared across brands */}
                              {showBrandBadges &&
                                group.brands.map((b) => {
                                  const bv =
                                    BRAND_VISUAL_MAP[b] || BRAND_VISUAL_MAP['Khác'];
                                  return (
                                    <span
                                      key={b}
                                      className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-bold whitespace-nowrap ${bv.badgeBg} ${bv.badgeText} ${bv.badgeBorder}`}
                                    >
                                      {bv.displayName}
                                    </span>
                                  );
                                })}

                              {/* Supplier Count */}
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold tabular-nums whitespace-nowrap">
                                {group.supplierCount} NCC
                              </span>
                            </div>
                          </div>

                          {hasSharedModels && (
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 leading-snug">
                              <Layers
                                className="w-3 h-3 text-slate-400 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                Dùng chung: {group.sharedModels.join(' · ')}
                              </span>
                            </div>
                          )}
                        </div>

                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200 ${
                            isExpanded
                              ? 'bg-white/90 border border-slate-200/80 text-slate-800 rotate-180 shadow-2xs'
                              : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </span>
                      </button>

                      {/* LAYER 3 BODY: Compact 1-Line Grade Summary Accordions */}
                      <ExpandCollapse open={isExpanded}>
                        <div className="p-2.5 sm:p-3 bg-[#F1F5F9]/85 space-y-2">
                          <div
                            className={
                              hasBothParts
                                ? 'grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start'
                                : 'grid grid-cols-1 gap-2.5'
                            }
                          >
                            {group.screenCard && (
                              <WholesalePartDetailBlock
                                card={group.screenCard}
                                isAdmin={isAdmin}
                                canViewWholesaleCost={canViewWholesaleCost}
                                canViewSupplierName={canViewSupplierName}
                                gradeFilter={selectedGradeFilter}
                                supplierAliasMap={supplierAliasMap}
                                copiedRowKey={copiedRowKey}
                                onCopyQuote={handleCopyQuote}
                                onQuickEditQuote={(card, quote) =>
                                  handleOpenQuickEditQuote(group, card, quote)
                                }
                              />
                            )}
                            {group.batteryCard && (
                              <WholesalePartDetailBlock
                                card={group.batteryCard}
                                isAdmin={isAdmin}
                                canViewWholesaleCost={canViewWholesaleCost}
                                canViewSupplierName={canViewSupplierName}
                                gradeFilter="all"
                                supplierAliasMap={supplierAliasMap}
                                copiedRowKey={copiedRowKey}
                                onCopyQuote={handleCopyQuote}
                                onQuickEditQuote={(card, quote) =>
                                  handleOpenQuickEditQuote(group, card, quote)
                                }
                              />
                            )}
                          </div>

                          {/* Compact Admin Quick Action */}
                          {isAdmin && suppliers.length > 0 && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => handleOpenAddQuote(group)}
                                className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 transition-colors whitespace-nowrap"
                              >
                                <Plus className="w-3.5 h-3.5 shrink-0" />
                                <span>Thêm báo giá NCC</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </ExpandCollapse>
                    </article>
                  );
                })}
              </div>

              {remainingCount > 0 && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-white border border-slate-300 hover:border-emerald-400 hover:text-emerald-700 text-slate-800 text-sm font-bold transition-colors"
                  >
                    <ChevronDown className="w-4 h-4" />
                    <span>Xem thêm ({remainingCount} mã máy còn lại)</span>
                  </button>
                </div>
              )}
            </>
          )}
          </SlideTransition>
        </div>
        )}
        </SlideTransition>
      )}

      {/* Admin-Only Wholesale Inline Quick Edit / Add Quote Modal */}
      <AnimatePresence>
        {isAdmin && quickEditTarget && (
          <WholesaleQuickEditModal
            key={`${quickEditTarget.mode}-${quickEditTarget.modelGroup.key}-${quickEditTarget.initialItemId ?? 'new'}`}
            mode={quickEditTarget.mode}
            modelGroup={quickEditTarget.modelGroup}
            initialPartType={quickEditTarget.initialPartType}
            initialSupplierId={quickEditTarget.initialSupplierId}
            initialItemId={quickEditTarget.initialItemId}
            initialFocusGrade={quickEditTarget.initialFocusGrade}
            suppliers={suppliers}
            allItems={items}
            onSave={handleSaveQuickEdit}
            onDelete={handleDeleteQuickEdit}
            onClose={() => setQuickEditTarget(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
