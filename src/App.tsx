import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  Check,
  Clock,
  Copy,
  Database,
  LogOut,
  Phone,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLogin } from './components/AdminLogin';
import { CategoryPriceBlock } from './components/CategoryPriceBlock';
import { ErrorBoundary } from './components/ErrorBoundary';
import { QuickEditModal } from './components/QuickEditModal';
import { getCategoryIcon, getCategoryTheme } from './lib/colors';
import {
  buildLocalFallbackCatalog,
  DEFAULT_STORE_SETTINGS,
} from './lib/defaultData';
import { auth } from './lib/firebase';
import {
  checkIsAdminUser,
  quickDeletePriceItem,
  quickUpdatePriceItem,
  seedDefaultCatalogToFirestore,
  subscribeCategories,
  subscribePriceItems,
  subscribeStoreSettings,
} from './lib/firestoreService';
import {
  formatCombinedZaloQuote,
  sanitizeUniformText,
  searchPriceItems,
} from './lib/parser';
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

  // Admin quick inline edit state
  const [editingTarget, setEditingTarget] = useState<{
    item: PriceItem;
    category: Category;
  } | null>(null);
  const [seedingFromHome, setSeedingFromHome] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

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

  // Group matched items by Category so each service appears in its own distinct colored Card block
  const groupedCategoryBlocks = useMemo(() => {
    const groups = new Map<string, { category: Category; items: PriceItem[] }>();
    for (const entry of searchResults) {
      const existing = groups.get(entry.category.id);
      if (existing) {
        existing.items.push(entry.item);
      } else {
        groups.set(entry.category.id, {
          category: entry.category,
          items: [entry.item],
        });
      }
    }
    return Array.from(groups.values()).sort(
      (a, b) =>
        a.category.sortOrder - b.category.sortOrder ||
        a.category.name.localeCompare(b.category.name, 'vi')
    );
  }, [searchResults]);

  const matchCountByCategory = useMemo(() => {
    const allMatches = searchPriceItems(activeItems, categoriesMap, searchQuery, 'all');
    const counts = new Map<string, number>();
    counts.set('all', allMatches.length);
    for (const entry of allMatches) {
      counts.set(entry.category.id, (counts.get(entry.category.id) || 0) + 1);
    }
    return counts;
  }, [activeItems, categoriesMap, searchQuery]);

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

  const isLoggedInAdmin = Boolean(user && isAuthorizedAdmin);

  const handleAdminSignOut = async () => {
    setEditingTarget(null);
    await signOut(auth);
    showToast('Đã đăng xuất quyền Quản trị');
  };

  const handleSeedFromHome = async () => {
    setSeedingFromHome(true);
    try {
      await seedDefaultCatalogToFirestore();
      showToast('Đã lưu bảng giá mẫu lên hệ thống — bạn có thể sửa trực tiếp');
    } catch {
      showToast('Không thể khởi tạo dữ liệu mẫu. Vui lòng thử lại.');
    } finally {
      setSeedingFromHome(false);
    }
  };

  const handleOpenQuickEdit = (item: PriceItem, category: Category) => {
    if (!isLoggedInAdmin) return;
    if (!hasFirestoreData) {
      showToast('Hãy bấm "Khởi tạo DB mẫu" trên thanh Quản trị để bắt đầu sửa trực tiếp');
      return;
    }
    setEditingTarget({ item, category });
  };

  const handleQuickSave = async (newModelName: string, newPriceRaw: string) => {
    if (!editingTarget) return;
    const allCategoryItems = dbItems.filter(
      (it) => it.categoryId === editingTarget.category.id
    );
    await quickUpdatePriceItem({
      item: editingTarget.item,
      category: editingTarget.category,
      allCategoryItems,
      newModelName,
      newPriceRaw,
      currentSettings: dbSettings,
    });
    setEditingTarget(null);
    showToast('Đã cập nhật giá thành công');
  };

  const handleQuickDelete = async () => {
    if (!editingTarget) return;
    const allCategoryItems = dbItems.filter(
      (it) => it.categoryId === editingTarget.category.id
    );
    await quickDeletePriceItem({
      item: editingTarget.item,
      category: editingTarget.category,
      allCategoryItems,
      currentSettings: dbSettings,
    });
    setEditingTarget(null);
    showToast('Đã xóa dòng giá thành công');
  };

  // --- ADMIN ROUTE ---
  if (routeIsAdmin) {
    if (!authReady || checkingAdmin) {
      return (
        <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center p-4">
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
    <div className="min-h-screen bg-[#F4F6F8] flex flex-col">
      {/* Compact Sticky Header + Live Search */}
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
              {sanitizeUniformText(activeSettings.shopName)}
            </a>

            <div className="flex items-center gap-3 shrink-0">
              {activeSettings.hotline && (
                <a
                  href={`tel:${activeSettings.hotline.replace(/\s+/g, '')}`}
                  className="hidden sm:inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 tabular-nums"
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
                className="w-full min-h-[46px] pl-11 pr-11 rounded-xl border border-slate-300 bg-[#F4F6F8]/80 focus:bg-white text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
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
        {/* Slim Admin Notice Bar (Strictly visible ONLY to logged-in authorized Admin) */}
        {isLoggedInAdmin && (
          <div className="mb-3 px-3.5 py-2 rounded-[12px] bg-blue-50 border border-blue-200/90 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 text-blue-900 font-semibold min-w-0">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="truncate">
                Đang đăng nhập quyền Quản trị — Có thể sửa giá trực tiếp
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {!hasFirestoreData && (
                <button
                  type="button"
                  disabled={seedingFromHome}
                  onClick={handleSeedFromHome}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition-colors whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" />
                  {seedingFromHome ? 'Đang tạo...' : 'Khởi tạo DB mẫu'}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigateTo(true)}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" />
                Trang Quản trị
              </button>
              <button
                type="button"
                onClick={handleAdminSignOut}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg bg-white border border-blue-200 text-slate-700 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất
              </button>
            </div>
          </div>
        )}

        {/* Horizontal Category Filter Tabs with fixed Category Icons */}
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
              className={`text-xs tabular-nums ${
                activeCategoryId === 'all' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {matchCountByCategory.get('all') ?? 0}
            </span>
          </button>

          {activeCategories.map((cat) => {
            const isActive = activeCategoryId === cat.id;
            const theme = getCategoryTheme(cat.color);
            const Icon = getCategoryIcon(cat.name);
            const count = matchCountByCategory.get(cat.id) ?? 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategoryId(cat.id)}
                className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
                  isActive
                    ? `${theme.tabActiveBg} ${theme.tabActiveText} shadow-xs`
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-white' : theme.badgeText
                  }`}
                  aria-hidden="true"
                />
                <span>{sanitizeUniformText(cat.name)}</span>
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

        {/* Results Summary & Quick Combined Quote Copy */}
        <div className="flex flex-wrap items-center justify-between gap-2 py-2 mb-2">
          <div className="text-xs sm:text-sm text-slate-600 flex items-center flex-wrap gap-x-2 gap-y-1">
            <span>
              Hiển thị{' '}
              <strong className="text-slate-900 tabular-nums">
                {searchResults.length}
              </strong>{' '}
              mục giá trong{' '}
              <strong className="text-slate-900 tabular-nums">
                {groupedCategoryBlocks.length}
              </strong>{' '}
              danh mục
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
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-[12px] border border-slate-200/85 border-l-4 border-l-slate-300 overflow-hidden animate-pulse"
              >
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-slate-200" />
                  <div className="h-5 w-28 bg-slate-200 rounded-md" />
                </div>
                <div className="divide-y divide-gray-100">
                  {Array.from({ length: 3 }).map((__, r) => (
                    <div key={r} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-2/3 bg-slate-100 rounded" />
                        <div className="flex gap-1.5">
                          <div className="h-6 w-16 bg-slate-100 rounded-full" />
                          <div className="h-6 w-20 bg-slate-100 rounded-full" />
                        </div>
                      </div>
                      <div className="w-9 h-9 bg-slate-100 rounded-lg shrink-0" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : groupedCategoryBlocks.length === 0 ? (
          /* Empty State */
          <div className="bg-white rounded-[12px] border border-slate-200 p-8 sm:p-10 text-center max-w-lg mx-auto mt-6">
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
          /* Grouped Category Blocks Grid (16px gap-4 between cards) */
          <div
            className={`grid grid-cols-1 gap-4 items-start ${
              groupedCategoryBlocks.length > 1 ? 'lg:grid-cols-2' : ''
            }`}
          >
            {groupedCategoryBlocks.map(({ category, items }) => (
              <CategoryPriceBlock
                key={category.id}
                category={category}
                items={items}
                shopName={activeSettings.shopName}
                zaloFooter={activeSettings.zaloFooter}
                isAdmin={isLoggedInAdmin}
                onQuickEdit={handleOpenQuickEdit}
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
              <strong className="text-slate-700 tabular-nums">
                {formatVietnameseDateTime(latestUpdatedAt)}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">{activeSettings.shopName}</span>
            {activeSettings.hotline && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{activeSettings.hotline}</span>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Admin Inline Quick Edit Modal */}
      {isLoggedInAdmin && editingTarget && (
        <QuickEditModal
          item={editingTarget.item}
          category={editingTarget.category}
          onSave={handleQuickSave}
          onDelete={handleQuickDelete}
          onClose={() => setEditingTarget(null)}
        />
      )}

      {/* Copy / Update Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate"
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
