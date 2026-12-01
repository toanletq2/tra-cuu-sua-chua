import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Check,
  Clock,
  Copy,
  Phone,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLogin } from './components/AdminLogin';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PriceCard } from './components/PriceCard';
import { getCategoryTheme } from './lib/colors';
import {
  buildLocalFallbackCatalog,
  DEFAULT_STORE_SETTINGS,
} from './lib/defaultData';
import { auth } from './lib/firebase';
import {
  checkIsAdminUser,
  subscribeCategories,
  subscribePriceItems,
  subscribeStoreSettings,
} from './lib/firestoreService';
import { formatCombinedZaloQuote, searchPriceItems } from './lib/parser';
import { Category, PriceItem, StoreSettings } from './types';

function isAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname.startsWith('/admin') ||
    window.location.hash === '#admin'
  );
}

function formatVietnameseDateTime(date: Date | null | undefined): string {
  if (!date) return 'Chưa có dữ liệu cập nhật';
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  return `${hours}:${minutes} - ${day}/${month}/${year}`;
}

function PriceLookupApp() {
  const [routeIsAdmin, setRouteIsAdmin] = useState<boolean>(isAdminPath);

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);

  // Firestore live data
  const [dbSettings, setDbSettings] = useState<StoreSettings | null>(null);
  const [dbCategories, setDbCategories] = useState<Category[]>([]);
  const [dbItems, setDbItems] = useState<PriceItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<Error | null>(null);

  // Public search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedCombined, setCopiedCombined] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Throw fatal Firestore subscription error into ErrorBoundary
  if (catalogError) {
    throw catalogError;
  }

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2400);
  }, []);

  // Browser route sync (/ and /admin)
  useEffect(() => {
    const handlePop = () => {
      setRouteIsAdmin(isAdminPath());
    };
    window.addEventListener('popstate', handlePop);
    window.addEventListener('hashchange', handlePop);
    return () => {
      window.removeEventListener('popstate', handlePop);
      window.removeEventListener('hashchange', handlePop);
    };
  }, []);

  const navigateTo = useCallback((toAdmin: boolean) => {
    const targetPath = toAdmin ? '/admin' : '/';
    try {
      window.history.pushState({}, '', targetPath);
    } catch {
      window.location.hash = toAdmin ? '#admin' : '';
    }
    setRouteIsAdmin(toAdmin);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setIsAuthorizedAdmin(false);
        setCheckingAdmin(false);
        return;
      }
      setCheckingAdmin(true);
      try {
        const ok = await checkIsAdminUser(
          nextUser.uid,
          nextUser.email,
          nextUser.emailVerified
        );
        setIsAuthorizedAdmin(ok);
      } catch {
        setIsAuthorizedAdmin(false);
      } finally {
        setCheckingAdmin(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // Public Firestore subscriptions (no login required to look up repair prices)
  useEffect(() => {
    let loadedCats = false;
    let loadedItems = false;

    const markLoaded = () => {
      if (loadedCats && loadedItems) {
        setLoadingCatalog(false);
      }
    };

    const unsubSettings = subscribeStoreSettings(
      (s) => setDbSettings(s),
      (err) => setCatalogError(err)
    );

    const unsubCats = subscribeCategories(
      (cats) => {
        setDbCategories(cats);
        loadedCats = true;
        markLoaded();
      },
      (err) => setCatalogError(err)
    );

    const unsubItems = subscribePriceItems(
      (items) => {
        setDbItems(items);
        loadedItems = true;
        markLoaded();
      },
      (err) => setCatalogError(err)
    );

    return () => {
      unsubSettings();
      unsubCats();
      unsubItems();
    };
  }, []);

  // Local realistic sample fallback ONLY when Firestore has no categories yet
  const fallbackCatalog = useMemo(() => buildLocalFallbackCatalog(), []);
  const hasFirestoreData = dbCategories.length > 0;

  const activeSettings = dbSettings ?? DEFAULT_STORE_SETTINGS;
  const activeCategories = hasFirestoreData
    ? dbCategories
    : fallbackCatalog.categories;
  const activeItems = hasFirestoreData ? dbItems : fallbackCatalog.items;

  // Keep page title synced with custom shop name
  useEffect(() => {
    document.title = `Bảng Giá Sửa Chữa · ${activeSettings.shopName}`;
  }, [activeSettings.shopName]);

  const categoriesMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of activeCategories) {
      map.set(c.id, c);
    }
    return map;
  }, [activeCategories]);

  // Reset active category if it was deleted
  useEffect(() => {
    if (activeCategoryId !== 'all' && !categoriesMap.has(activeCategoryId)) {
      setActiveCategoryId('all');
    }
  }, [activeCategoryId, categoriesMap]);

  // Instant smart search
  const searchResults = useMemo(
    () => searchPriceItems(activeItems, categoriesMap, searchQuery, activeCategoryId),
    [activeItems, categoriesMap, searchQuery, activeCategoryId]
  );

  // Count matched items per category for the current search query (helps staff see which services match a model!)
  const matchCountByCategory = useMemo(() => {
    const allMatches = searchPriceItems(activeItems, categoriesMap, searchQuery, 'all');
    const counts = new Map<string, number>();
    counts.set('all', allMatches.length);
    for (const entry of allMatches) {
      counts.set(entry.category.id, (counts.get(entry.category.id) || 0) + 1);
    }
    return counts;
  }, [activeItems, categoriesMap, searchQuery]);

  // Latest updated timestamp across settings and categories
  const latestUpdatedAt = useMemo(() => {
    const dates: number[] = [];
    if (activeSettings.updatedAt) dates.push(activeSettings.updatedAt.getTime());
    for (const c of activeCategories) {
      if (c.updatedAt) dates.push(c.updatedAt.getTime());
    }
    if (dates.length === 0) return null;
    return new Date(Math.max(...dates));
  }, [activeSettings, activeCategories]);

  const handleCopyAllMatches = async () => {
    if (searchResults.length === 0) return;
    const label = searchQuery.trim() || categoriesMap.get(activeCategoryId)?.name || 'Sửa chữa';
    const text = formatCombinedZaloQuote(
      searchResults,
      label,
      activeSettings.shopName,
      activeSettings.zaloFooter
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCombined(true);
      showToast(`Đã copy tổng hợp ${Math.min(searchResults.length, 12)} dòng báo giá`);
      window.setTimeout(() => setCopiedCombined(false), 1800);
    } catch {
      showToast('Không thể truy cập bộ nhớ tạm trên thiết bị này');
    }
  };

  // --- ADMIN ROUTE ---
  if (routeIsAdmin) {
    if (!authReady || checkingAdmin) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="text-sm font-semibold text-slate-600">
            Đang kiểm tra phiên quản trị...
          </div>
        </div>
      );
    }

    if (!user || !isAuthorizedAdmin) {
      return (
        <AdminLogin
          shopName={activeSettings.shopName}
          currentUser={user}
          isAuthorizedAdmin={isAuthorizedAdmin}
          checkingAdmin={checkingAdmin}
          onBackHome={() => navigateTo(false)}
        />
      );
    }

    return (
      <>
        <AdminDashboard
          user={user}
          categories={dbCategories}
          settings={dbSettings}
          hasFirestoreData={hasFirestoreData}
          onBackHome={() => navigateTo(false)}
          onNotify={showToast}
        />
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate"
          >
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  // --- PUBLIC PRICE LOOKUP ROUTE ---
  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Compact Sticky Header + Live Search (stays < 15% of mobile viewport height) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          {/* Top Bar Row */}
          <div className="h-12 sm:h-14 flex items-center justify-between gap-4">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                setSearchQuery('');
                setActiveCategoryId('all');
              }}
              className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              {activeSettings.shopName}
            </a>

            <div className="flex items-center gap-3 shrink-0">
              {activeSettings.hotline && (
                <a
                  href={`tel:${activeSettings.hotline.replace(/\s+/g, '')}`}
                  className="hidden sm:inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums"
                >
                  <Phone className="w-3.5 h-3.5 text-blue-600" />
                  {activeSettings.hotline}
                </a>
              )}
              <button
                type="button"
                onClick={() => navigateTo(true)}
                aria-label="Đăng nhập quản trị"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 hover:text-blue-700 hover:bg-blue-50/70 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                <span>Quản trị</span>
              </button>
            </div>
          </div>

          {/* Live Search Bar */}
          <div className="pb-2.5">
            <div className="relative">
              <Search
                className="w-5 h-5 text-blue-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh tên máy... VD: 12 pm, 6s, 11 pro, pin"
                aria-label="Tìm kiếm giá sửa chữa điện thoại"
                className="w-full min-h-[46px] pl-11 pr-11 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-3 pb-10">
        {/* Horizontal Category Filter Tabs */}
        <nav
          aria-label="Lọc theo danh mục dịch vụ"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 -mx-4 px-4 sm:mx-0 sm:px-0"
        >
          <button
            type="button"
            onClick={() => setActiveCategoryId('all')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
              activeCategoryId === 'all'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700'
            }`}
          >
            <span>Tất cả</span>
            <span
              className={`text-xs font-mono tabular-nums ${
                activeCategoryId === 'all' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {matchCountByCategory.get('all') ?? 0}
            </span>
          </button>

          {activeCategories.map((cat) => {
            const isActive = activeCategoryId === cat.id;
            const theme = getCategoryTheme(cat.color);
            const count = matchCountByCategory.get(cat.id) ?? 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategoryId(cat.id)}
                className={`inline-flex items-center gap-2 min-h-[42px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
                  isActive
                    ? `${theme.tabActiveBg} ${theme.tabActiveText} shadow-xs`
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                {!isActive && (
                  <span
                    className={`w-2 h-2 rounded-xs shrink-0 ${theme.swatch}`}
                    aria-hidden="true"
                  />
                )}
                <span>{cat.name}</span>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-white/80' : 'text-slate-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Results Meta Bar & Quick Combined Quote Copy */}
        <div className="flex flex-wrap items-center justify-between gap-2 py-2 mb-2">
          <div className="text-xs sm:text-sm text-slate-600 flex items-center flex-wrap gap-x-2 gap-y-1">
            <span>
              Hiển thị{' '}
              <strong className="text-slate-900 font-mono tabular-nums">
                {searchResults.length}
              </strong>{' '}
              dịch vụ
            </span>
            {isSearching && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Từ khóa: <strong className="text-blue-700">"{searchQuery.trim()}"</strong>
                </span>
              </>
            )}
            {!hasFirestoreData && !loadingCatalog && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500">Bảng giá mẫu minh họa</span>
              </>
            )}
          </div>

          {isSearching && searchResults.length >= 2 && (
            <button
              type="button"
              onClick={handleCopyAllMatches}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                copiedCombined
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-white border border-blue-200 text-blue-700 hover:bg-blue-50'
              }`}
            >
              {copiedCombined ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Đã copy tổng hợp
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy báo giá tổng hợp
                </>
              )}
            </button>
          )}
        </div>

        {/* Loading State */}
        {loadingCatalog ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3 animate-pulse"
              >
                <div className="flex justify-between">
                  <div className="h-5 w-20 bg-slate-100 rounded-md" />
                  <div className="h-7 w-24 bg-slate-100 rounded-lg" />
                </div>
                <div className="h-6 w-3/4 bg-slate-100 rounded-md" />
                <div className="pt-2.5 border-t border-slate-100 flex gap-2">
                  <div className="h-8 w-20 bg-slate-100 rounded-lg" />
                  <div className="h-8 w-24 bg-slate-100 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : searchResults.length === 0 ? (
          /* Empty State */
          <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center max-w-lg mx-auto mt-6">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Search className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Không tìm thấy kết quả phù hợp
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Thử nhập ngắn gọn hơn như <strong className="text-slate-900">12 pm</strong>,{' '}
              <strong className="text-slate-900">6s</strong>,{' '}
              <strong className="text-slate-900">11 pro</strong> hoặc chọn tab{' '}
              <strong className="text-slate-900">Tất cả</strong> để tìm trên mọi dịch vụ.
            </p>
            <div className="mt-5 flex items-center justify-center gap-2.5 flex-wrap">
              {activeCategoryId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('all')}
                  className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                >
                  Tìm trên tất cả danh mục
                </button>
              )}
              {isSearching && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition-colors"
                >
                  Xóa từ khóa
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Price Cards Grid */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            {searchResults.map(({ item, category }) => (
              <PriceCard
                key={item.id}
                item={item}
                category={category}
                shopName={activeSettings.shopName}
                zaloFooter={activeSettings.zaloFooter}
                onCopied={showToast}
              />
            ))}
          </div>
        )}
      </main>

      {/* Clean Footer with Latest Price Update Timestamp */}
      <footer className="bg-white border-t border-slate-200/90 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span>
              Cập nhật bảng giá gần nhất:{' '}
              <strong className="text-slate-700 font-mono tabular-nums">
                {formatVietnameseDateTime(latestUpdatedAt)}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">{activeSettings.shopName}</span>
            {activeSettings.hotline && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{activeSettings.hotline}</span>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Copy Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PriceLookupApp />
    </ErrorBoundary>
  );
}
