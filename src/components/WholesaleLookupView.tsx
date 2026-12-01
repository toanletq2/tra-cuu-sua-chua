import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  groupComparisonCardsByModel,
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
import { WholesaleQuickEditModal } from './WholesaleQuickEditModal';

const DEBOUNCE_MS = 150;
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

type PartFilterMode = 'all' | WholesalePartType;

interface GradeSubCardVisual {
  title: string;
  headerBg: string;
  headerBorder: string;
  leftBorder: string;
  titleColor: string;
  summaryTextColor: string;
  summaryBg: string;
  summaryBorder: string;
  isBattery: boolean;
}

const GRADE_SUBCARD_VISUAL: Record<WholesaleGrade, GradeSubCardVisual> = {
  lcd: {
    title: 'MÀN LCD / INCELL / QX',
    headerBg: 'bg-[#EFF6FF]',
    headerBorder: 'border-blue-200/75',
    leftBorder: 'border-l-[#2563EB]',
    titleColor: 'text-[#1D4ED8]',
    summaryTextColor: 'text-[#1E40AF]',
    summaryBg: 'bg-white/90',
    summaryBorder: 'border-blue-200/80',
    isBattery: false,
  },
  oled: {
    title: 'MÀN IC / OLED',
    headerBg: 'bg-[#F5F3FF]',
    headerBorder: 'border-violet-200/75',
    leftBorder: 'border-l-[#7C3AED]',
    titleColor: 'text-[#6D28D9]',
    summaryTextColor: 'text-[#5B21B6]',
    summaryBg: 'bg-white/90',
    summaryBorder: 'border-violet-200/80',
    isBattery: false,
  },
  zin: {
    title: 'MÀN ZIN',
    headerBg: 'bg-[#FFFBEB]',
    headerBorder: 'border-amber-200/80',
    leftBorder: 'border-l-[#D97706]',
    titleColor: 'text-[#B45309]',
    summaryTextColor: 'text-[#92400E]',
    summaryBg: 'bg-white/90',
    summaryBorder: 'border-amber-200/85',
    isBattery: false,
  },
  other: {
    title: 'LOẠI KHÁC',
    headerBg: 'bg-[#F1F5F9]',
    headerBorder: 'border-slate-200/85',
    leftBorder: 'border-l-[#475569]',
    titleColor: 'text-[#334155]',
    summaryTextColor: 'text-[#334155]',
    summaryBg: 'bg-white/90',
    summaryBorder: 'border-slate-200/90',
    isBattery: false,
  },
  bat_std: {
    title: 'PIN CHUẨN / THƯỜNG',
    headerBg: 'bg-[#F0FDF4]',
    headerBorder: 'border-emerald-200/75',
    leftBorder: 'border-l-[#16A34A]',
    titleColor: 'text-[#15803D]',
    summaryTextColor: 'text-[#166534]',
    summaryBg: 'bg-white/90',
    summaryBorder: 'border-emerald-200/80',
    isBattery: true,
  },
  bat_dlc: {
    title: 'PIN DLC / LOẠI TỐT',
    headerBg: 'bg-[#F0FDFA]',
    headerBorder: 'border-teal-200/75',
    leftBorder: 'border-l-[#0D9488]',
    titleColor: 'text-[#0F766E]',
    summaryTextColor: 'text-[#115E59]',
    summaryBg: 'bg-white/90',
    summaryBorder: 'border-teal-200/80',
    isBattery: true,
  },
};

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

const WholesalePartDetailBlock: React.FC<WholesalePartDetailBlockProps> = ({
  card,
  isAdmin,
  copiedRowKey,
  onCopyQuote,
  onQuickEditQuote,
}) => {
  const nonEmptySections = useMemo(
    () => card.gradeSections.filter((section) => section.quotes.length > 0),
    [card.gradeSections]
  );

  if (nonEmptySections.length === 0) return null;

  return (
    <div className="min-w-0 space-y-3">
      {nonEmptySections.map((section) => {
        const visual = GRADE_SUBCARD_VISUAL[section.grade] || GRADE_SUBCARD_VISUAL.other;
        const sortedQuotes = [...section.quotes].sort((a, b) => {
          if (a.amount !== b.amount) return a.amount - b.amount;
          return a.supplierName.localeCompare(b.supplierName, 'vi');
        });
        const distinctSupplierCount = new Set(sortedQuotes.map((q) => q.supplierId)).size;
        const lowestPriceText = sortedQuotes[0]?.displayPrice ?? '';

        return (
          <section
            key={section.grade}
            aria-label={visual.title}
            className={`min-w-0 bg-white rounded-[10px] border border-[#E2E8F0] border-l-4 ${visual.leftBorder} overflow-hidden shadow-xs`}
          >
            {/* Independent Grade Sub-Card Header */}
            <div
              className={`px-3 py-2 border-b ${visual.headerBg} ${visual.headerBorder} flex items-center justify-between gap-2`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {visual.isBattery ? (
                  <BatteryCharging
                    className={`w-3.5 h-3.5 shrink-0 ${visual.titleColor}`}
                    aria-hidden="true"
                  />
                ) : (
                  <Smartphone
                    className={`w-3.5 h-3.5 shrink-0 ${visual.titleColor}`}
                    aria-hidden="true"
                  />
                )}
                <h3
                  className={`text-[11px] sm:text-xs font-extrabold tracking-wide uppercase truncate ${visual.titleColor}`}
                >
                  {visual.title}
                </h3>
              </div>

              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 ${visual.summaryBg} ${visual.summaryBorder} ${visual.summaryTextColor}`}
              >
                {distinctSupplierCount} NCC · Từ {lowestPriceText}
              </span>
            </div>

            {/* Compact Supplier Quotes: Independent Vốn & Khách Prices + Customer Copy */}
            <div className="divide-y divide-gray-100">
              {sortedQuotes.map((quote, qIdx) => {
                const rowKey = `${card.key}-${section.grade}-${quote.supplierId}-${qIdx}`;
                const dateInfo = formatCompactQuoteDate(quote.supplierUpdatedAt);
                const isCopied = copiedRowKey === rowKey;
                const isFirstCheapest = qIdx === 0 && quote.amount > 0;
                const customerPrice = calculateCustomerPriceFromWholesale(quote.amount);

                return (
                  <div
                    key={rowKey}
                    className={`px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3 transition-colors ${
                      isFirstCheapest
                        ? 'bg-[#F0FDF4]'
                        : 'bg-white hover:bg-slate-50/60'
                    }`}
                  >
                    {/* Left / Top: Supplier Name + "Rẻ nhất" + Compact Date (& Subtype/Note) */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[13.5px] sm:text-sm font-semibold text-[#1E293B] truncate">
                          {sanitizeUniformText(quote.supplierName)}
                        </span>
                        {isFirstCheapest && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#16A34A] text-white text-[10px] font-bold tracking-wide whitespace-nowrap shrink-0">
                            Rẻ nhất
                          </span>
                        )}
                        <span
                          className={`text-[11px] shrink-0 whitespace-nowrap ${
                            dateInfo.isStale
                              ? 'text-amber-600 font-medium'
                              : 'text-slate-400'
                          }`}
                        >
                          {dateInfo.text}
                        </span>
                      </div>
                      {(quote.label || quote.supplierNote) && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 leading-tight mt-0.5 truncate">
                          {quote.label && (
                            <span className="font-medium text-slate-500">
                              {quote.label}
                            </span>
                          )}
                          {quote.supplierNote && (
                            <span className="truncate">· {quote.supplierNote}</span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Right / Bottom: Distinct Vốn & Khách Prices + Copy Button + Admin Pencil */}
                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      <span className="text-xs sm:text-[13px] font-medium text-[#475569] tabular-nums whitespace-nowrap">
                        Vốn:{' '}
                        <strong className="font-semibold text-[#475569]">
                          {quote.displayPrice}
                        </strong>
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center px-2 py-1 rounded-md bg-[#EFF6FF] border border-blue-200/80 text-xs sm:text-[13px] font-extrabold text-[#1D4ED8] tabular-nums whitespace-nowrap">
                          Khách: {customerPrice.displayPrice}
                        </span>

                        <button
                          type="button"
                          onClick={() => onCopyQuote(card, quote, rowKey)}
                          aria-label={`Copy giá báo khách ${customerPrice.displayPrice}`}
                          title={`Copy báo giá khách (${customerPrice.displayPrice})`}
                          className={`min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border transition-colors ${
                            isCopied
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-blue-200/90 text-[#1D4ED8] hover:bg-[#EFF6FF] hover:border-blue-300'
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
                            aria-label={`Sửa nhanh giá ${quote.supplierName}`}
                            title={`Sửa nhanh giá ${quote.supplierName}`}
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg border border-slate-200/90 bg-white text-slate-500 hover:text-blue-700 hover:border-blue-300 hover:bg-blue-50/50 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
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
  onNotify: (msg: string) => void;
}

export const WholesaleLookupView: React.FC<WholesaleLookupViewProps> = ({
  suppliers,
  items,
  loading,
  isAdmin,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activePartType, setActivePartType] = useState<PartFilterMode>('all');
  const [selectedBrand, setSelectedBrand] = useState<WholesaleBrand | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [copiedRowKey, setCopiedRowKey] = useState<string | null>(null);
  const [quickEditTarget, setQuickEditTarget] = useState<QuickEditModalTarget | null>(
    null
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadWholesaleRecentSearches()
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastAutoExpandSignatureRef = useRef<string>('');
  const recordedQueryRef = useRef<string>('');

  useEffect(() => {
    if (!searchQuery.trim()) {
      setDebouncedQuery('');
      recordedQueryRef.current = '';
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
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

  // All comparison cards across both Screen & Battery for top switcher counts
  const allComparisonCards = useMemo(
    () => buildWholesaleComparisonCards(items, suppliersMap, '', 'all', 'all'),
    [items, suppliersMap]
  );

  // Quick summary counts for the 3-button Part Type switcher ("Tất cả" | "Màn hình" | "Pin")
  const partTypeCounts = useMemo(() => {
    const screenCards = allComparisonCards.filter((c) => c.partType !== 'battery');
    const batteryCards = allComparisonCards.filter((c) => c.partType === 'battery');
    const allUnifiedModels = groupComparisonCardsByModel(allComparisonCards);
    const screenModels = groupComparisonCardsByModel(screenCards);
    const batteryModels = groupComparisonCardsByModel(batteryCards);
    return {
      all: allUnifiedModels.length,
      screen: screenModels.length,
      battery: batteryModels.length,
    };
  }, [allComparisonCards]);

  // Unified model groups for the active partType filter ('all' | 'screen' | 'battery')
  const allModelGroupsForPartType = useMemo<WholesaleModelAccordionGroup[]>(() => {
    const filteredCards =
      activePartType === 'all'
        ? allComparisonCards
        : allComparisonCards.filter((c) => c.partType === activePartType);
    return groupComparisonCardsByModel(filteredCards);
  }, [allComparisonCards, activePartType]);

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

  // Final unified model list displayed in Layer 2 / Layer 3
  const displayedModels = useMemo<WholesaleModelAccordionGroup[]>(() => {
    if (!isShowingResults) return [];
    if (isSearching) {
      if (!selectedBrand) return searchModelGroupsAllBrands;
      return searchModelGroupsAllBrands.filter(
        (group) => group.brand === selectedBrand || group.brands.includes(selectedBrand)
      );
    }
    return allModelGroupsForPartType.filter(
      (group) => group.brand === selectedBrand || group.brands.includes(selectedBrand!)
    );
  }, [
    isShowingResults,
    isSearching,
    selectedBrand,
    searchModelGroupsAllBrands,
    allModelGroupsForPartType,
  ]);

  // Smart auto-expand behavior:
  // - Browsing by Brand (Layer 2): ALWAYS collapsed by default.
  // - Searching with 1-2 matching models: auto-expand immediately so prices show with 0 extra clicks.
  // - Searching with 3+ matching models: collapsed by default so user picks the right model cleanly.
  useEffect(() => {
    const matchBucket =
      displayedModels.length === 0
        ? 'empty'
        : displayedModels.length <= 2
          ? `few:${displayedModels.map((m) => m.key).join(',')}`
          : 'many';
    const signature = `${debouncedQuery.trim().toLowerCase()}||${selectedBrand ?? 'ALL'}||${activePartType}||${matchBucket}`;

    if (lastAutoExpandSignatureRef.current === signature) {
      return;
    }
    lastAutoExpandSignatureRef.current = signature;

    if (isSearching && displayedModels.length > 0 && displayedModels.length <= 2) {
      setExpandedKeys(new Set(displayedModels.map((m) => m.key)));
    } else {
      setExpandedKeys(new Set());
    }
  }, [debouncedQuery, selectedBrand, activePartType, isSearching, displayedModels]);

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

  const handleSearchChange = (nextVal: string) => {
    setSearchQuery(nextVal);
    setSelectedBrand(null);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setSelectedBrand(null);
    recordedQueryRef.current = '';
    searchInputRef.current?.focus();
  };

  const handleReturnToBrandGrid = () => {
    setSearchQuery('');
    setDebouncedQuery('');
    setSelectedBrand(null);
    setExpandedKeys(new Set());
    recordedQueryRef.current = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePickRecentSearch = (term: string) => {
    const cleanTerm = sanitizeUniformText(term);
    if (!cleanTerm) return;
    recordedQueryRef.current = normalizeText(cleanTerm);
    setRecentSearches((prev) => saveWholesaleRecentSearchTerm(prev, cleanTerm));
    setSelectedBrand(null);
    setSearchQuery(cleanTerm);
    setDebouncedQuery(cleanTerm);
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
    const defaultPartType: WholesalePartType =
      activePartType === 'battery'
        ? 'battery'
        : activePartType === 'screen'
          ? 'screen'
          : group.screenCard
            ? 'screen'
            : 'battery';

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

    await quickUpsertWholesaleItem({
      supplier: payload.supplier,
      partType: payload.partType,
      existingItem: payload.existingItem,
      allSupplierPartItems,
      brand: modelGroup.brand,
      brands: modelGroup.brands,
      primaryModel: modelGroup.sharedModels[0] || modelGroup.primaryTitle,
      displayModel,
      sharedModels:
        modelGroup.sharedModels.length > 0
          ? modelGroup.sharedModels
          : [modelGroup.primaryTitle],
      groupName: modelGroup.brand,
      entries: payload.entries,
    });

    // Keep the edited model expanded so Admin immediately sees the updated price & "Rẻ nhất" shift
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      next.add(modelGroup.key);
      return next;
    });
    setQuickEditTarget(null);
    onNotify('Đã cập nhật giá sỉ');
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

    await quickDeleteWholesaleItem({
      supplier: payload.supplier,
      item: payload.item,
      allSupplierPartItems,
    });

    setQuickEditTarget(null);
    onNotify('Đã xóa mã khỏi nhà cung cấp');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setDebouncedQuery(searchQuery);
    searchInputRef.current?.blur();

    // Anti-junk Rule #2: Save when user explicitly presses Enter / mobile Search button.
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
  };

  const activeBrandVisual = selectedBrand ? BRAND_VISUAL_MAP[selectedBrand] : null;

  return (
    <div className="space-y-3">
      {/* Top Wholesale Search & Part Type Control Card */}
      <section className="bg-white rounded-[12px] border border-slate-200 p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
            Tra cứu & So sánh Giá Sỉ
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {suppliers.length} nhà cung cấp · {partTypeCounts.screen} mã màn hình ·{' '}
            {partTypeCounts.battery} mã pin
          </p>
        </div>

        {/* Instant Cross-Brand Search Bar */}
        <form onSubmit={handleSearchSubmit}>
          <div className="relative">
            <Search
              className="w-5 h-5 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Tìm mã máy so giá Màn hình & Pin... VD: 12 pm, a50, note 11, c11"
              aria-label="Tìm kiếm giá sỉ màn hình và pin"
              className="w-full min-h-[48px] pl-11 pr-11 rounded-xl border border-slate-300 bg-[#F4F6F8]/80 focus:bg-white text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Xóa từ khóa tìm giá sỉ"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>

        {/* 3-Button Part Type Quick Switcher: Tất cả | Màn hình | Pin */}
        <div
          role="tablist"
          aria-label="Chọn loại linh kiện giá sỉ"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F4F6F8] border border-slate-200/90"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activePartType === 'all'}
            onClick={() => setActivePartType('all')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              activePartType === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Tất cả</span>
            <span
              className={`text-[11px] tabular-nums ${
                activePartType === 'all' ? 'text-slate-300' : 'text-slate-400'
              }`}
            >
              {partTypeCounts.all}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activePartType === 'screen'}
            onClick={() => setActivePartType('screen')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              activePartType === 'screen'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-blue-700'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>Màn hình</span>
            <span
              className={`text-[11px] tabular-nums ${
                activePartType === 'screen' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {partTypeCounts.screen}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activePartType === 'battery'}
            onClick={() => setActivePartType('battery')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              activePartType === 'battery'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-emerald-700'
            }`}
          >
            <BatteryCharging className="w-3.5 h-3.5 shrink-0" />
            <span>Pin</span>
            <span
              className={`text-[11px] tabular-nums ${
                activePartType === 'battery' ? 'text-emerald-100' : 'text-slate-400'
              }`}
            >
              {partTypeCounts.battery}
            </span>
          </button>
        </div>
      </section>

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
              Chưa có bảng giá nhà cung cấp nào
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Vui lòng bấm nút <strong>Quản trị</strong> ở góc trên bên phải để thêm nhà cung cấp và nhập bảng giá sỉ Màn hình & Pin.
            </p>
          </div>
        </div>
      ) : !isShowingResults ? (
        /* ================= LAYER 1: BRAND CARDS GRID ================= */
        <section aria-label="Chọn hãng điện thoại tra giá sỉ">
          <div className="flex items-baseline justify-between gap-2 mb-3 px-0.5">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
              Chọn hãng điện thoại{' '}
              <span className="text-slate-500 font-semibold text-xs sm:text-sm">
                (
                {activePartType === 'battery'
                  ? 'Giá sỉ Pin'
                  : activePartType === 'screen'
                    ? 'Giá sỉ Màn hình'
                    : 'Màn hình & Pin'}
                )
              </span>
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
                  onClick={() => setSelectedBrand(brand)}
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
                onClick={() => setSelectedBrand(null)}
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
                  onClick={() => setSelectedBrand(brand)}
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
                {activePartType === 'battery' ? (
                  <BatteryCharging className="w-5 h-5" />
                ) : (
                  <Search className="w-5 h-5" />
                )}
              </div>
              <h2 className="text-base font-bold text-slate-900">
                {activePartType === 'battery' && partTypeCounts.battery === 0
                  ? 'Chưa có bảng giá sỉ Pin nào'
                  : 'Không tìm thấy mã máy phù hợp'}
              </h2>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                {activePartType === 'battery' && partTypeCounts.battery === 0 ? (
                  <>
                    Hãy bấm nút <strong>Quản trị</strong> ở góc trên bên phải → chọn{' '}
                    <strong>Bảng Giá Sỉ (NCC)</strong> → tab <strong>Bảng giá Pin</strong> để dán danh sách giá pin từ các đại lý.
                  </>
                ) : (
                  <>
                    Thử gõ mã ngắn hơn như <strong>12 pm</strong>, <strong>a50</strong>,{' '}
                    <strong>note 11</strong>, <strong>c11</strong> hoặc đổi bộ lọc loại linh kiện.
                  </>
                )}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                {activePartType !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setActivePartType('all')}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    Xem Tất cả (Màn hình & Pin)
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
                  const accentBrandKey =
                    selectedBrand && group.brands.includes(selectedBrand)
                      ? selectedBrand
                      : group.brand;
                  const accentVisual =
                    BRAND_VISUAL_MAP[accentBrandKey] || BRAND_VISUAL_MAP['Khác'];
                  const cleanModelTitle = sanitizeUniformText(group.primaryTitle);

                  return (
                    <article
                      key={group.key}
                      className={`bg-white rounded-[12px] border overflow-hidden transition-all ${
                        isExpanded
                          ? `${accentVisual.expandedBorder} ${accentVisual.expandedBorderLeft} shadow-md !my-3`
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
                            ? `${accentVisual.expandedHeaderBg} border-b border-slate-200/80`
                            : 'bg-white hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-1.5">
                            <h2
                              className={`leading-snug text-[#111827] transition-all ${
                                isExpanded
                                  ? 'text-[16px] sm:text-[17px] font-extrabold tracking-tight'
                                  : 'text-[15px] sm:text-base font-bold'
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

                              {/* Blue "Màn hình" badge */}
                              {group.screenCard && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 text-[11px] font-bold whitespace-nowrap">
                                  <Smartphone className="w-3 h-3 shrink-0" />
                                  Màn hình
                                </span>
                              )}

                              {/* Emerald "Pin" badge */}
                              {group.batteryCard && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-bold whitespace-nowrap">
                                  <BatteryCharging className="w-3 h-3 shrink-0" />
                                  Pin
                                </span>
                              )}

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

                      {/* LAYER 3 BODY: Independent Màn hình & Pin Sub-Cards + Bottom Collapse Bar */}
                      {isExpanded && (
                        <div>
                          <div className="p-3 sm:p-4 bg-[#F8FAFC]/70">
                            <div
                              className={
                                hasBothParts
                                  ? 'grid grid-cols-1 lg:grid-cols-2 gap-3 items-start'
                                  : 'grid grid-cols-1 gap-3'
                              }
                            >
                              {group.screenCard && (
                                <WholesalePartDetailBlock
                                  card={group.screenCard}
                                  isAdmin={isAdmin}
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
                                  copiedRowKey={copiedRowKey}
                                  onCopyQuote={handleCopyQuote}
                                  onQuickEditQuote={(card, quote) =>
                                    handleOpenQuickEditQuote(group, card, quote)
                                  }
                                />
                              )}
                            </div>

                            {/* Admin Quick Action: "+ Thêm báo giá từ NCC khác" */}
                            {isAdmin && suppliers.length > 0 && (
                              <div className="mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-500 hidden sm:inline">
                                  Bấm icon bút để sửa nhanh từng NCC hoặc bổ sung đại lý mới
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddQuote(group)}
                                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 transition-colors whitespace-nowrap ml-auto"
                                >
                                  <Plus className="w-3.5 h-3.5 shrink-0" />
                                  <span>Thêm báo giá từ NCC khác</span>
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Full-Width Bottom Collapse Bar for Long Mobile Lists */}
                          <button
                            type="button"
                            onClick={() => handleToggleModel(group.key)}
                            className="w-full min-h-[42px] px-4 py-2.5 bg-[#F8FAFC] hover:bg-slate-100 border-t border-slate-200/80 text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center justify-center gap-1.5 transition-colors active:bg-slate-200/60"
                          >
                            <span aria-hidden="true" className="text-[10px] leading-none">
                              ▲
                            </span>
                            <span className="truncate">
                              Thu gọn bảng giá {cleanModelTitle}
                            </span>
                          </button>
                        </div>
                      )}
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
        </div>
      )}

      {/* Admin-Only Wholesale Inline Quick Edit / Add Quote Modal */}
      {isAdmin && quickEditTarget && (
        <WholesaleQuickEditModal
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
    </div>
  );
};
