import React, {
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  User,
} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import packageJson from '../package.json';
import { AccessLockScreen } from './components/AccessLockScreen';
import {
  CategoryPriceBlock,
  CompactSearchResultCard,
} from './components/CategoryPriceBlock';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, SyncIssueType } from './components/OfflineIndicator';
import { IOS_EASE, SlideTransition } from './components/PageTransition';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickEditModal } from './components/QuickEditModal';
import { WholesaleLookupView } from './components/WholesaleLookupView';

// Code-split heavy Admin bundle so lookup screens load & parse much faster on mobile
const loadAdminDashboardModule = () =>
  import('./components/AdminDashboard').then((m) => ({
    default: m.AdminDashboard,
  }));
const AdminDashboard = React.lazy(loadAdminDashboardModule);
import {
  clearStoredPasswordSession,
  computeSubAdminKey,
  DEFAULT_ACCESS_SETTINGS,
  DEFAULT_SHARED_STAFF_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  loadStoredPasswordSession,
  saveStoredPasswordSession,
  setActiveSubAdminWriteKey,
  subscribeAccessSettings,
  validateStoredSessionAgainstConfig,
  verifyPasswordAgainstConfig,
} from './lib/accessService';
import {
  ACCESS_CONFIG_CACHE_KEY,
  CATALOG_CACHE_KEY,
  clearAdminUidCache,
  clearRecentSearches,
  derivePriceItemsFromCategories,
  deriveWholesaleItemsFromSuppliers,
  isCacheVersionFresh,
  loadAccessSettingsCache,
  loadCatalogCache,
  loadPrimaryAdminHint,
  loadRecentSearches,
  loadWholesaleCache,
  saveCatalogCache,
  savePrimaryAdminHint,
  saveRecentSearchTerm,
  saveWholesaleCache,
  subscribeCacheSync,
  updateCachedStoreSettings,
  WHOLESALE_CACHE_KEY,
} from './lib/cache';
import { getCategoryIcon, getCategoryTheme } from './lib/colors';
import {
  buildLocalFallbackCatalog,
  DEFAULT_STORE_SETTINGS,
} from './lib/defaultData';
import {
  auth,
  isFirestoreOfflineError,
  isFirestoreQuotaError,
} from './lib/firebase';
import {
  checkIsAdminUser,
  fetchRetailCatalogOnce,
  fetchStoreSettingsFromServer,
  quickDeletePriceItem,
  quickUpdatePriceItem,
  subscribeStoreSettings,
} from './lib/firestoreService';
import {
  cleanRetailModelDisplay,
  formatCombinedZaloQuote,
  normalizePricePortion,
  parseRawPriceTable,
  sanitizeUniformText,
  searchPriceItems,
  splitPriceTiers,
  syncRawTextOnItemDelete,
  syncRawTextOnItemUpdate,
} from './lib/parser';
import { fetchWholesaleCatalogOnce } from './lib/wholesaleService';
import {
  AccessSettingsConfig,
  Category,
  PriceItem,
  StaffPermissions,
  StoredPasswordSession,
  StoreSettings,
  VALIDATION_LIMITS,
  WholesaleItem,
  WholesaleSupplier,
} from './types';

const SEARCH_PAGE_SIZE = 30;
const HISTORY_IDLE_SAVE_MS = 1500;
const IDLE_LISTENER_PAUSE_MS = 3 * 60 * 1000; // Pause background listeners after 3 min hidden to save battery
const BG_WAKE_CHECK_MS = 15 * 1000; // Lightweight 1-doc server beacon check after >15s in mobile background
const CATEGORY_VIEW_MODE_KEY = 'pricecheck_category_view_mode_v1';
const APP_HEADER_TITLE = 'TQ2 - Tra cứu giá';
const APP_VERSION_LABEL = `Ver ${packageJson.version.replace(/\.0$/, '')}`;

type CategoryViewMode = 'list' | 'grid';

function loadCategoryViewMode(): CategoryViewMode {
  if (typeof window === 'undefined') return 'list';
  try {
    const saved = window.localStorage.getItem(CATEGORY_VIEW_MODE_KEY);
    return saved === 'grid' || saved === 'list' ? saved : 'list';
  } catch {
    return 'list';
  }
}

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

  // Primary Admin (Google / Gmail) Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);

  // Zero-read startup: synchronously hydrate access config, primary-admin hint & retail cache.
  // Wholesale cache is hydrated lazily on idle or immediately when switching to Android / Admin!
  const initialAccessCache = useMemo(() => loadAccessSettingsCache(), []);
  const initialPrimaryAdminHint = useMemo(() => loadPrimaryAdminHint(), []);
  const initialCache = useMemo(() => loadCatalogCache(), []);
  const initialWholesaleCache = useMemo(
    () => (routeIsAdmin ? loadWholesaleCache() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // 3-Tier Access Control state (Firestore access_settings/config + localStorage cache & password session)
  const [accessSettings, setAccessSettings] = useState<AccessSettingsConfig>(
    () => initialAccessCache ?? DEFAULT_ACCESS_SETTINGS
  );
  // Instant unlock when cached access config exists; still listens live for immediate password revocation
  const [accessSettingsLoaded, setAccessSettingsLoaded] = useState<boolean>(() =>
    Boolean(initialAccessCache)
  );
  const [accessSettingsVerifiedFromServer, setAccessSettingsVerifiedFromServer] =
    useState<boolean>(false);
  const [passwordSession, setPasswordSession] = useState<StoredPasswordSession | null>(() =>
    loadStoredPasswordSession()
  );
  const [lockNotice, setLockNotice] = useState<string | null>(null);

  const [dbSettings, setDbSettings] = useState<StoreSettings | null>(
    () => initialCache?.settings ?? null
  );
  const [storeSettingsLoaded, setStoreSettingsLoaded] = useState(false);
  const [storeSettingsFromServer, setStoreSettingsFromServer] = useState(false);
  const [dbCategories, setDbCategories] = useState<Category[]>(
    () => initialCache?.categories ?? []
  );
  const [dbItems, setDbItems] = useState<PriceItem[]>(
    () => initialCache?.items ?? []
  );
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(
    () => !(initialCache && initialCache.categories.length > 0)
  );
  // Non-blocking sync issue indicator (allows full lookup from local cache even when Firestore quota is exhausted)
  const [syncIssue, setSyncIssue] = useState<SyncIssueType>(null);
  const [syncAttemptKey, setSyncAttemptKey] = useState<number>(0);
  const [retryingSync, setRetryingSync] = useState<boolean>(false);
  // Smart idle pause: keeps realtime instant while active, sleeps listeners if app is hidden >3 min
  const [listenersActive, setListenersActive] = useState<boolean>(true);
  const listenersActiveRef = useRef<boolean>(true);
  listenersActiveRef.current = listenersActive;
  const hiddenSinceRef = useRef<number | null>(null);

  // Search-First state: activeCategoryId === null & empty query shows landing grid/list (not full list)
  const [categoryViewMode, setCategoryViewMode] = useState<CategoryViewMode>(() =>
    loadCategoryViewMode()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDeferredValue(searchQuery);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(SEARCH_PAGE_SIZE);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentSearches()
  );

  const handleChangeCategoryViewMode = useCallback((mode: CategoryViewMode) => {
    setCategoryViewModeDirection(mode === 'grid' ? 1 : -1);
    setCategoryViewMode(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(CATEGORY_VIEW_MODE_KEY, mode);
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  // Directional transition states (+1: forward right-to-left, -1: back left-to-right)
  const [homeModeDirection, setHomeModeDirection] = useState<number>(1);
  const [retailLayerDirection, setRetailLayerDirection] = useState<number>(1);
  const [retailCategoryDirection, setRetailCategoryDirection] = useState<number>(1);
  const [categoryViewModeDirection, setCategoryViewModeDirection] = useState<number>(1);
  const prevScreenRankRef = useRef<number>(1);
  const screenDirectionRef = useRef<number>(1);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedCombined, setCopiedCombined] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);

  // Show circular Back-to-Top button once the page scrolls past 350px
  useEffect(() => {
    const onScroll = () => {
      setShowBackToTop(window.scrollY > 350);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Admin quick inline edit state
  const [editingTarget, setEditingTarget] = useState<{
    item: PriceItem;
    category: Category;
  } | null>(null);

  // IPHONE (retail) ⇄ ANDROID (wholesale) lookup mode (lazy-loaded + version-cached)
  const [homeMode, setHomeMode] = useState<'retail' | 'wholesale'>('retail');
  const [wholesaleSearchQuery, setWholesaleSearchQuery] = useState('');
  const [wholesaleSubmitSignal, setWholesaleSubmitSignal] = useState(0);
  const [adminInitialTab, setAdminInitialTab] = useState<'retail' | 'wholesale'>('retail');
  const [wholesaleSuppliers, setWholesaleSuppliers] = useState<WholesaleSupplier[]>(
    () => initialWholesaleCache?.suppliers ?? []
  );
  const [wholesaleItems, setWholesaleItems] = useState<WholesaleItem[]>(
    () => initialWholesaleCache?.items ?? []
  );
  const [loadingWholesale, setLoadingWholesale] = useState<boolean>(
    () => !(initialWholesaleCache && initialWholesaleCache.suppliers.length > 0)
  );
  const wholesaleCacheHydratedRef = useRef<boolean>(Boolean(initialWholesaleCache));

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  // Tracks queries already recorded (e.g. via Enter or Copy) to prevent duplicate idle recording
  const recordedQueryRef = useRef<string>('');
  // Version refs track which settings/store.updatedAt timestamp each cache was synced against
  const dbSettingsRef = useRef<StoreSettings | null>(dbSettings);
  dbSettingsRef.current = dbSettings;
  const dbCategoriesRef = useRef<Category[]>(dbCategories);
  dbCategoriesRef.current = dbCategories;
  const dbItemsRef = useRef<PriceItem[]>(dbItems);
  dbItemsRef.current = dbItems;
  const dbCategoriesCountRef = useRef<number>(dbCategories.length);
  dbCategoriesCountRef.current = dbCategories.length;
  const wholesaleSuppliersRef = useRef<WholesaleSupplier[]>(wholesaleSuppliers);
  wholesaleSuppliersRef.current = wholesaleSuppliers;
  const wholesaleItemsRef = useRef<WholesaleItem[]>(wholesaleItems);
  wholesaleItemsRef.current = wholesaleItems;
  const wholesaleSuppliersCountRef = useRef<number>(wholesaleSuppliers.length);
  wholesaleSuppliersCountRef.current = wholesaleSuppliers.length;
  const retailSyncedVersionRef = useRef<number | null>(
    initialCache?.syncedVersionMs ?? null
  );
  const retailFetchedNullOnceRef = useRef<boolean>(false);
  const wholesaleSyncedVersionRef = useRef<number | null>(
    initialWholesaleCache?.syncedVersionMs ?? null
  );
  const wholesaleFetchedNullOnceRef = useRef<boolean>(false);
  // Suppress redundant getDocsFromServer echo on the SAME browser tab that just applied an optimistic write
  const pendingOwnWriteUntilRef = useRef<number>(0);

  // Lazy-hydrate wholesale cache from localStorage on demand or browser idle (0ms startup cost on iPhone tab)
  const ensureWholesaleCacheHydrated = useCallback(() => {
    if (wholesaleCacheHydratedRef.current) return;
    wholesaleCacheHydratedRef.current = true;
    const cached = loadWholesaleCache();
    if (cached && cached.suppliers.length > 0) {
      if (wholesaleSuppliersRef.current.length === 0) {
        setWholesaleSuppliers(cached.suppliers);
        setWholesaleItems(cached.items);
        wholesaleSyncedVersionRef.current = cached.syncedVersionMs;
        setLoadingWholesale(false);
      }
    }
  }, []);

  useEffect(() => {
    if (wholesaleCacheHydratedRef.current) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => ensureWholesaleCacheHydrated(), {
        timeout: 1200,
      });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => ensureWholesaleCacheHydrated(), 450);
    return () => window.clearTimeout(timer);
  }, [ensureWholesaleCacheHydrated]);

  // 0ms Optimistic Mutation Helpers (instant UI + localStorage + BroadcastChannel sync)
  const applyOptimisticRetailCategories = useCallback(
    (updater: (prev: Category[]) => Category[]) => {
      const prevCategories = dbCategoriesRef.current;
      const prevItems = dbItemsRef.current;
      const prevSettings = dbSettingsRef.current;
      const prevSyncedVersionMs = retailSyncedVersionRef.current;

      const nextCategories = updater(prevCategories);
      const nextItems = derivePriceItemsFromCategories(nextCategories);
      const now = new Date();
      const nextVersionMs = now.getTime();
      const nextSettings: StoreSettings = {
        ...(prevSettings ?? DEFAULT_STORE_SETTINGS),
        updatedAt: now,
      };

      pendingOwnWriteUntilRef.current = Date.now() + 8000;
      retailSyncedVersionRef.current = nextVersionMs;
      setDbCategories(nextCategories);
      setDbItems(nextItems);
      setDbSettings(nextSettings);
      setLoadingCatalog(false);
      saveCatalogCache({
        settings: nextSettings,
        categories: nextCategories,
        items: nextItems,
        syncedVersionMs: nextVersionMs,
      });

      return {
        rollback: () => {
          pendingOwnWriteUntilRef.current = 0;
          retailSyncedVersionRef.current = prevSyncedVersionMs;
          setDbCategories(prevCategories);
          setDbItems(prevItems);
          setDbSettings(prevSettings);
          saveCatalogCache({
            settings: prevSettings,
            categories: prevCategories,
            items: prevItems,
            syncedVersionMs: prevSyncedVersionMs,
          });
        },
      };
    },
    []
  );

  const applyOptimisticWholesaleSuppliers = useCallback(
    (updater: (prev: WholesaleSupplier[]) => WholesaleSupplier[]) => {
      ensureWholesaleCacheHydrated();
      const prevSuppliers = wholesaleSuppliersRef.current;
      const prevItems = wholesaleItemsRef.current;
      const prevSettings = dbSettingsRef.current;
      const prevSyncedVersionMs = wholesaleSyncedVersionRef.current;

      const nextSuppliers = updater(prevSuppliers);
      const nextItems = deriveWholesaleItemsFromSuppliers(nextSuppliers);
      const now = new Date();
      const nextVersionMs = now.getTime();
      const nextSettings: StoreSettings = {
        ...(prevSettings ?? DEFAULT_STORE_SETTINGS),
        updatedAt: now,
      };

      pendingOwnWriteUntilRef.current = Date.now() + 8000;
      wholesaleSyncedVersionRef.current = nextVersionMs;
      setWholesaleSuppliers(nextSuppliers);
      setWholesaleItems(nextItems);
      setDbSettings(nextSettings);
      setLoadingWholesale(false);
      saveWholesaleCache({
        suppliers: nextSuppliers,
        items: nextItems,
        syncedVersionMs: nextVersionMs,
      });
      updateCachedStoreSettings(nextSettings);

      return {
        rollback: () => {
          pendingOwnWriteUntilRef.current = 0;
          wholesaleSyncedVersionRef.current = prevSyncedVersionMs;
          setWholesaleSuppliers(prevSuppliers);
          setWholesaleItems(prevItems);
          setDbSettings(prevSettings);
          saveWholesaleCache({
            suppliers: prevSuppliers,
            items: prevItems,
            syncedVersionMs: prevSyncedVersionMs,
          });
        },
      };
    },
    [ensureWholesaleCacheHydrated]
  );

  const applyOptimisticStoreSettings = useCallback(
    (patch: Partial<StoreSettings>) => {
      const now = new Date();
      const nextSettings: StoreSettings = {
        ...(dbSettingsRef.current ?? DEFAULT_STORE_SETTINGS),
        ...patch,
        updatedAt: patch.updatedAt ?? now,
      };
      pendingOwnWriteUntilRef.current = Date.now() + 8000;
      setDbSettings(nextSettings);
      updateCachedStoreSettings(nextSettings);
    },
    []
  );

  const handleRetrySync = useCallback(() => {
    setRetryingSync(true);
    setSyncIssue(null);
    setSyncAttemptKey((prev) => prev + 1);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2400);
  }, []);

  // Reset pagination limit whenever query or category changes
  useEffect(() => {
    setVisibleLimit(SEARCH_PAGE_SIZE);
  }, [debouncedQuery, activeCategoryId]);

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

  const navigateTo = useCallback(
    (toAdmin: boolean, tab?: 'retail' | 'wholesale') => {
      const targetPath = toAdmin ? '/admin' : '/';
      try {
        window.history.pushState({}, '', targetPath);
      } catch {
        window.location.hash = toAdmin ? '#admin' : '';
      }
      if (toAdmin) {
        ensureWholesaleCacheHydrated();
        if (tab) {
          setAdminInitialTab(tab);
        }
      }
      setRouteIsAdmin(toAdmin);
      if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    []
  );

  // Firebase Auth listener (+ complete any pending iOS PWA redirect login)
  useEffect(() => {
    getRedirectResult(auth).catch(() => {
      // Ignore redirect-check errors; onAuthStateChanged handles signed-in state
    });
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setIsAuthorizedAdmin(false);
        setCheckingAdmin(false);
        savePrimaryAdminHint(null);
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
        savePrimaryAdminHint(ok ? nextUser.email ?? 'admin' : null);
      } catch {
        setIsAuthorizedAdmin(false);
      } finally {
        setCheckingAdmin(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // Keep ONLY 2 lightweight live listeners while app is active:
  // settings/store (version beacon) & access_settings/config (instant revocation).
  // Automatically sleeps after 3 min hidden and wakes instantly on return!
  useEffect(() => {
    if (!listenersActive) return;

    const unsubSettings = subscribeStoreSettings(
      (s, meta) => {
        const fromCache = Boolean(meta?.fromCache);
        const incomingMs = s?.updatedAt ? s.updatedAt.getTime() : null;
        const currentMs = dbSettingsRef.current?.updatedAt
          ? dbSettingsRef.current.updatedAt.getTime()
          : null;

        // If this exact browser tab just committed an optimistic write, advance synced version refs
        // to the authoritative server timestamp without triggering a redundant getDocsFromServer echo!
        if (
          !fromCache &&
          incomingMs !== null &&
          Date.now() < pendingOwnWriteUntilRef.current
        ) {
          pendingOwnWriteUntilRef.current = 0;
          if (dbCategoriesRef.current.length > 0) {
            retailSyncedVersionRef.current = incomingMs;
            saveCatalogCache({
              settings: s,
              categories: dbCategoriesRef.current,
              items: dbItemsRef.current,
              syncedVersionMs: incomingMs,
            });
          }
          if (wholesaleSuppliersRef.current.length > 0) {
            wholesaleSyncedVersionRef.current = incomingMs;
            saveWholesaleCache({
              suppliers: wholesaleSuppliersRef.current,
              items: wholesaleItemsRef.current,
              syncedVersionMs: incomingMs,
            });
          }
        }

        // Avoid downgrading a newer localStorage cache with an older IndexedDB snapshot
        if (
          !fromCache ||
          !dbSettingsRef.current ||
          (incomingMs !== null && (currentMs === null || incomingMs >= currentMs))
        ) {
          setDbSettings(s);
          if (s) {
            updateCachedStoreSettings(s);
          }
        }
        setStoreSettingsLoaded(true);
        if (!fromCache) {
          setStoreSettingsFromServer(true);
          setSyncIssue(null);
          setRetryingSync(false);
        }
      },
      (err) => {
        setStoreSettingsLoaded(true);
        setLoadingCatalog(false);
        setLoadingWholesale(false);
        setRetryingSync(false);
        if (isFirestoreQuotaError(err)) {
          setSyncIssue('quota');
        } else if (isFirestoreOfflineError(err)) {
          setSyncIssue('offline');
        }
      }
    );

    const unsubAccess = subscribeAccessSettings(
      (cfg, meta) => {
        setAccessSettings(cfg);
        setAccessSettingsLoaded(true);
        if (!meta?.fromCache) {
          setAccessSettingsVerifiedFromServer(true);
          setRetryingSync(false);
          setSyncIssue((prev) => (prev === 'quota' || prev === 'offline' ? null : prev));
        }
      },
      (err) => {
        // Never wipe cached accessSettings or kick out existing sessions when quota is exhausted / offline
        setAccessSettingsLoaded(true);
        setRetryingSync(false);
        if (isFirestoreQuotaError(err)) {
          setSyncIssue('quota');
        } else if (isFirestoreOfflineError(err)) {
          setSyncIssue('offline');
        }
      }
    );

    return () => {
      unsubSettings();
      unsubAccess();
    };
  }, [syncAttemptKey, listenersActive]);

  // Smart visibility/idle controller:
  // - Sleeps listeners after 3 min in background to save battery & sockets
  // - Wakes listeners immediately on return, or pings 1-doc server beacon after >15s background (iOS PWA / TQ2 Hub resilience)
  useEffect(() => {
    let pauseTimer: number | null = null;

    const checkBeaconOnWake = () => {
      if (syncIssue === 'quota') return;
      fetchStoreSettingsFromServer()
        .then((fresh) => {
          if (!fresh) return;
          setDbSettings(fresh);
          updateCachedStoreSettings(fresh);
          setStoreSettingsLoaded(true);
          setStoreSettingsFromServer(true);
          setSyncIssue(null);
        })
        .catch(() => {
          // Ignore silent wake-check failures; active onSnapshot handles steady state
        });
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenSinceRef.current = Date.now();
        if (pauseTimer) window.clearTimeout(pauseTimer);
        pauseTimer = window.setTimeout(() => {
          setListenersActive(false);
        }, IDLE_LISTENER_PAUSE_MS);
        return;
      }

      if (pauseTimer) {
        window.clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      const hiddenDuration = hiddenSinceRef.current
        ? Date.now() - hiddenSinceRef.current
        : 0;
      hiddenSinceRef.current = null;

      if (!listenersActiveRef.current) {
        setListenersActive(true);
      } else if (hiddenDuration >= BG_WAKE_CHECK_MS) {
        checkBeaconOnWake();
      }
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        if (!listenersActiveRef.current) {
          setListenersActive(true);
        } else {
          checkBeaconOnWake();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      if (pauseTimer) window.clearTimeout(pauseTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [syncIssue]);

  // Safety timeout on first-ever visit so slow/offline networks never trap the user on the loading screen
  useEffect(() => {
    if (accessSettingsLoaded) return;
    const timer = window.setTimeout(() => {
      setAccessSettingsLoaded(true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [accessSettingsLoaded]);

  // Auto-reconnect listeners when transitioning from offline back to online (never spams while quota-exhausted)
  useEffect(() => {
    const handleOnline = () => {
      if (!listenersActiveRef.current) {
        setListenersActive(true);
      }
      if (syncIssue === 'offline') {
        setSyncAttemptKey((prev) => prev + 1);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [syncIssue]);

  // Zero-read cross-tab cache sync (BroadcastChannel + storage event) in 0ms
  useEffect(() => {
    const syncFromStorageTopic = (topic: 'retail' | 'wholesale' | 'access' | 'settings') => {
      if (topic === 'retail' || topic === 'settings') {
        const latest = loadCatalogCache();
        if (latest) {
          if (latest.settings) setDbSettings(latest.settings);
          if (topic === 'retail') {
            setDbCategories(latest.categories);
            setDbItems(latest.items);
            retailSyncedVersionRef.current = latest.syncedVersionMs;
            setLoadingCatalog(false);
          }
        }
      } else if (topic === 'wholesale') {
        const latest = loadWholesaleCache();
        if (latest) {
          wholesaleCacheHydratedRef.current = true;
          setWholesaleSuppliers(latest.suppliers);
          setWholesaleItems(latest.items);
          wholesaleSyncedVersionRef.current = latest.syncedVersionMs;
          setLoadingWholesale(false);
        }
      } else if (topic === 'access') {
        const latest = loadAccessSettingsCache();
        if (latest) {
          setAccessSettings(latest);
          setAccessSettingsLoaded(true);
        }
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === CATALOG_CACHE_KEY) {
        syncFromStorageTopic('retail');
      } else if (e.key === WHOLESALE_CACHE_KEY) {
        syncFromStorageTopic('wholesale');
      } else if (e.key === ACCESS_CONFIG_CACHE_KEY) {
        syncFromStorageTopic('access');
      }
    };

    window.addEventListener('storage', handleStorage);
    const unsubBroadcast = subscribeCacheSync(syncFromStorageTopic);
    return () => {
      window.removeEventListener('storage', handleStorage);
      unsubBroadcast();
    };
  }, []);

  const isOptimisticPrimaryAdmin =
    (!authReady || checkingAdmin) && Boolean(initialPrimaryAdminHint);
  const isPrimaryAdmin = Boolean(user && isAuthorizedAdmin) || isOptimisticPrimaryAdmin;

  const sessionValidation = useMemo(
    () => validateStoredSessionAgainstConfig(passwordSession, accessSettings),
    [passwordSession, accessSettings]
  );

  const trustOfflineLegacySession =
    !accessSettingsVerifiedFromServer &&
    !initialAccessCache &&
    syncIssue !== null &&
    Boolean(passwordSession);

  const isSubAdmin =
    !isPrimaryAdmin &&
    accessSettingsLoaded &&
    passwordSession?.role === 'sub_admin' &&
    (sessionValidation.valid || trustOfflineLegacySession);

  const isStaff =
    !isPrimaryAdmin &&
    accessSettingsLoaded &&
    passwordSession?.role === 'staff' &&
    (sessionValidation.valid || trustOfflineLegacySession);

  const canAdminister = isPrimaryAdmin || isSubAdmin;
  const isUnlocked = isPrimaryAdmin || isSubAdmin || isStaff;

  const effectivePermissions = useMemo<StaffPermissions>(() => {
    if (canAdminister) {
      return FULL_ADMIN_PERMISSIONS;
    }
    if (sessionValidation.valid && sessionValidation.staffAccount) {
      return sessionValidation.staffAccount.permissions;
    }
    if (passwordSession?.role === 'staff' && passwordSession.staffAccountId) {
      const cachedMatch = accessSettings.staff_accounts?.find(
        (stf) => stf.id === passwordSession.staffAccountId
      );
      if (cachedMatch) {
        return cachedMatch.permissions;
      }
    }
    return DEFAULT_SHARED_STAFF_PERMISSIONS;
  }, [canAdminister, sessionValidation, passwordSession, accessSettings.staff_accounts]);

  const canViewAnyCatalog =
    effectivePermissions.canViewIphone || effectivePermissions.canViewAndroid;
  const showModeTabBar =
    effectivePermissions.canViewIphone && effectivePermissions.canViewAndroid;

  // Keep homeMode aligned with staff permissions (instant realtime enforcement when Admin edits permissions)
  useEffect(() => {
    if (!isUnlocked) return;
    if (
      homeMode === 'retail' &&
      !effectivePermissions.canViewIphone &&
      effectivePermissions.canViewAndroid
    ) {
      ensureWholesaleCacheHydrated();
      setHomeModeDirection(1);
      setHomeMode('wholesale');
    } else if (
      homeMode === 'wholesale' &&
      !effectivePermissions.canViewAndroid &&
      effectivePermissions.canViewIphone
    ) {
      setHomeModeDirection(-1);
      setHomeMode('retail');
    }
  }, [
    isUnlocked,
    homeMode,
    effectivePermissions.canViewIphone,
    effectivePermissions.canViewAndroid,
    ensureWholesaleCacheHydrated,
  ]);

  // Auto-revoke Staff / Sub-Admin session immediately when Primary Admin changes or deletes password
  useEffect(() => {
    let cancelled = false;

    if (isPrimaryAdmin) {
      setActiveSubAdminWriteKey(null);
      setLockNotice(null);
      if (user && isAuthorizedAdmin && passwordSession) {
        clearStoredPasswordSession();
        setPasswordSession(null);
      }
      return;
    }

    if (!accessSettingsLoaded) return;

    if (!passwordSession) {
      setActiveSubAdminWriteKey(null);
      return;
    }

    if (!sessionValidation.valid) {
      // Only revoke a stored session when accessSettings came from a real server sync or previously synced cache.
      // Never lock out users just because Firestore quota was exhausted before initial config could load.
      if (!accessSettingsVerifiedFromServer && !initialAccessCache) {
        return;
      }
      setActiveSubAdminWriteKey(null);
      clearStoredPasswordSession();
      setPasswordSession(null);
      setEditingTarget(null);
      if (sessionValidation.reason) {
        setLockNotice(sessionValidation.reason);
      }
      if (routeIsAdmin) {
        navigateTo(false);
      }
      return;
    }

    if (passwordSession.role === 'sub_admin' && sessionValidation.subAdmin) {
      const sub = sessionValidation.subAdmin;
      computeSubAdminKey(sub.id, sub.password).then((key) => {
        if (!cancelled) {
          setActiveSubAdminWriteKey(key);
        }
      });
    } else {
      setActiveSubAdminWriteKey(null);
    }

    return () => {
      cancelled = true;
    };
  }, [
    isPrimaryAdmin,
    accessSettingsLoaded,
    accessSettingsVerifiedFromServer,
    initialAccessCache,
    passwordSession,
    sessionValidation,
    routeIsAdmin,
    navigateTo,
  ]);

  // Prevent Staff from accessing /admin route directly
  useEffect(() => {
    if (isUnlocked && routeIsAdmin && !canAdminister) {
      navigateTo(false);
    }
  }, [isUnlocked, routeIsAdmin, canAdminister, navigateTo]);

  const serverVersionMs = dbSettings?.updatedAt
    ? dbSettings.updatedAt.getTime()
    : null;

  // Version-synced Retail (IPHONE) fetch:
  // 1) Skips Firestore reads completely (0 reads) whenever local cache is already at or ahead of settings/store.updatedAt.
  // 2) When a price changes, fetches ONLY the ~6-15 lightweight `categories` docs (0 `priceItems` reads) & re-parses locally.
  // 3) If Firestore quota is exhausted or offline, keeps showing cached data without crashing.
  useEffect(() => {
    if (!isUnlocked || !storeSettingsLoaded) return;

    if (isCacheVersionFresh(retailSyncedVersionRef.current, serverVersionMs)) {
      setLoadingCatalog(false);
      return;
    }

    if (serverVersionMs === null && retailFetchedNullOnceRef.current) {
      setLoadingCatalog(false);
      return;
    }

    // If quota is already exhausted or we only have an IndexedDB snapshot while local cache is populated, avoid doomed reads
    if (
      dbCategoriesCountRef.current > 0 &&
      (syncIssue === 'quota' || !storeSettingsFromServer)
    ) {
      setLoadingCatalog(false);
      return;
    }

    let cancelled = false;
    const prevVersionMs = retailSyncedVersionRef.current;

    fetchRetailCatalogOnce()
      .then(({ categories, items }) => {
        if (cancelled) return;
        setDbCategories(categories);
        setDbItems(items);
        setLoadingCatalog(false);
        setSyncIssue(null);
        retailSyncedVersionRef.current = serverVersionMs;
        if (serverVersionMs === null) {
          retailFetchedNullOnceRef.current = true;
        }
        saveCatalogCache({
          settings: dbSettingsRef.current,
          categories,
          items,
          syncedVersionMs: serverVersionMs,
        });
        if (
          prevVersionMs !== null &&
          serverVersionMs !== null &&
          serverVersionMs > prevVersionMs
        ) {
          showToast('Đã đồng bộ bảng giá mới nhất');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadingCatalog(false);
        if (isFirestoreQuotaError(err)) {
          setSyncIssue('quota');
        } else if (isFirestoreOfflineError(err)) {
          setSyncIssue('offline');
        } else if (dbCategoriesCountRef.current === 0) {
          showToast('Không thể tải bảng giá từ máy chủ — đang hiển thị dữ liệu tạm.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isUnlocked,
    storeSettingsLoaded,
    storeSettingsFromServer,
    serverVersionMs,
    syncIssue,
    syncAttemptKey,
    showToast,
  ]);

  const needsWholesaleData =
    (homeMode === 'wholesale' && effectivePermissions.canViewAndroid) || routeIsAdmin;

  // Lazy + version-synced Wholesale (ANDROID) fetch:
  // 1) Never queries wholesale collections while user stays on IPHONE tab.
  // 2) When switching to ANDROID or Admin, skips Firestore reads if local cache matches settings/store.updatedAt.
  // 3) When updated, fetches ONLY the ~3-10 `wholesaleSuppliers` docs (0 `wholesaleItems` reads) & re-parses locally.
  useEffect(() => {
    if (!isUnlocked || !storeSettingsLoaded || !needsWholesaleData) return;

    if (isCacheVersionFresh(wholesaleSyncedVersionRef.current, serverVersionMs)) {
      setLoadingWholesale(false);
      return;
    }

    if (serverVersionMs === null && wholesaleFetchedNullOnceRef.current) {
      setLoadingWholesale(false);
      return;
    }

    if (
      wholesaleSuppliersCountRef.current > 0 &&
      (syncIssue === 'quota' || !storeSettingsFromServer)
    ) {
      setLoadingWholesale(false);
      return;
    }

    let cancelled = false;
    const prevVersionMs = wholesaleSyncedVersionRef.current;
    if (wholesaleSuppliersCountRef.current === 0) {
      setLoadingWholesale(true);
    }

    fetchWholesaleCatalogOnce()
      .then(({ suppliers, items }) => {
        if (cancelled) return;
        setWholesaleSuppliers(suppliers);
        setWholesaleItems(items);
        setLoadingWholesale(false);
        setSyncIssue(null);
        wholesaleSyncedVersionRef.current = serverVersionMs;
        if (serverVersionMs === null) {
          wholesaleFetchedNullOnceRef.current = true;
        }
        saveWholesaleCache({
          suppliers,
          items,
          syncedVersionMs: serverVersionMs,
        });
        if (
          prevVersionMs !== null &&
          serverVersionMs !== null &&
          serverVersionMs > prevVersionMs
        ) {
          showToast('Đã đồng bộ bảng giá sỉ mới nhất');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadingWholesale(false);
        if (isFirestoreQuotaError(err)) {
          setSyncIssue('quota');
        } else if (isFirestoreOfflineError(err)) {
          setSyncIssue('offline');
        } else if (wholesaleSuppliersCountRef.current === 0) {
          showToast('Không thể tải dữ liệu bảng giá màn hình — đang dùng dữ liệu đã lưu.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isUnlocked,
    storeSettingsLoaded,
    storeSettingsFromServer,
    needsWholesaleData,
    serverVersionMs,
    syncIssue,
    syncAttemptKey,
    showToast,
  ]);

  // Lazy local sample fallback ONLY when Firestore (and cache) has no categories yet (0ms CPU when real data exists)
  const hasFirestoreData = dbCategories.length > 0;
  const fallbackCatalog = useMemo(
    () => (hasFirestoreData ? null : buildLocalFallbackCatalog()),
    [hasFirestoreData]
  );

  const activeSettings = dbSettings ?? DEFAULT_STORE_SETTINGS;
  const activeCategories = hasFirestoreData
    ? dbCategories
    : (fallbackCatalog?.categories ?? []);
  const activeItems = hasFirestoreData
    ? dbItems
    : (fallbackCatalog?.items ?? []);

  useEffect(() => {
    document.title = APP_HEADER_TITLE;
  }, []);

  const categoriesMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of activeCategories) {
      map.set(c.id, c);
    }
    return map;
  }, [activeCategories]);

  useEffect(() => {
    if (activeCategoryId && !categoriesMap.has(activeCategoryId)) {
      setActiveCategoryId(null);
    }
  }, [activeCategoryId, categoriesMap]);

  // Item count per category (used on landing category cards)
  const totalCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of activeItems) {
      counts.set(item.categoryId, (counts.get(item.categoryId) || 0) + 1);
    }
    return counts;
  }, [activeItems]);

  const isSearching = debouncedQuery.trim().length > 0;
  const isShowingResults = isSearching || activeCategoryId !== null;

  // Only compute search results when user is actively searching or selected a category
  const searchResults = useMemo(() => {
    if (!isShowingResults) return [];
    const filterCatId = activeCategoryId ?? 'all';
    return searchPriceItems(activeItems, categoriesMap, debouncedQuery, filterCatId);
  }, [isShowingResults, activeItems, categoriesMap, debouncedQuery, activeCategoryId]);

  // Slice to visibleLimit (max 30 initially during search, expandable via "Xem thêm")
  const visibleResults = useMemo(() => {
    if (!isSearching) {
      return searchResults;
    }
    return searchResults.slice(0, visibleLimit);
  }, [isSearching, searchResults, visibleLimit]);

  const remainingResultsCount = isSearching
    ? Math.max(0, searchResults.length - visibleResults.length)
    : 0;

  // Group visible results by Category into distinct colored blocks
  const groupedCategoryBlocks = useMemo(() => {
    const groups = new Map<string, { category: Category; items: PriceItem[] }>();
    for (const entry of visibleResults) {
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
  }, [visibleResults]);

  // Match counts per category when searching (for quick filter pills above search results)
  const searchMatchCountByCategory = useMemo(() => {
    if (!isSearching) return null;
    const allMatches = searchPriceItems(activeItems, categoriesMap, debouncedQuery, 'all');
    const counts = new Map<string, number>();
    counts.set('all', allMatches.length);
    for (const entry of allMatches) {
      counts.set(entry.category.id, (counts.get(entry.category.id) || 0) + 1);
    }
    return counts;
  }, [isSearching, activeItems, categoriesMap, debouncedQuery]);

  const latestUpdatedAt = useMemo(() => {
    const dates: number[] = [];
    if (activeSettings.updatedAt) dates.push(activeSettings.updatedAt.getTime());
    for (const c of activeCategories) {
      if (c.updatedAt) dates.push(c.updatedAt.getTime());
    }
    if (dates.length === 0) return null;
    return new Date(Math.max(...dates));
  }, [activeSettings, activeCategories]);

  const recordSearchHistory = useCallback((term: string, markQuery?: string) => {
    const clean = sanitizeUniformText(term).trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => saveRecentSearchTerm(prev, clean));
    if (markQuery !== undefined) {
      recordedQueryRef.current = markQuery.trim();
    }
  }, []);

  // Condition 3: Record only after 1.5s typing pause AND at least 1 matching result
  useEffect(() => {
    const trimmedInput = searchQuery.trim();
    const trimmedDebounced = debouncedQuery.trim();
    if (
      trimmedInput.length < 2 ||
      trimmedInput !== trimmedDebounced ||
      searchResults.length === 0 ||
      recordedQueryRef.current === trimmedInput
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      // If all matched entries belong to one exact model name, prefer saving that clean model name
      const uniqueModels = new Set(
        searchResults.map((r) => sanitizeUniformText(r.item.modelName).trim())
      );
      const termToSave =
        uniqueModels.size === 1 ? Array.from(uniqueModels)[0] : trimmedInput;
      recordSearchHistory(termToSave, trimmedInput);
    }, HISTORY_IDLE_SAVE_MS);

    return () => window.clearTimeout(timer);
  }, [searchQuery, debouncedQuery, searchResults, recordSearchHistory]);

  const handleSwitchHomeMode = useCallback(
    (targetMode: 'retail' | 'wholesale') => {
      if (targetMode === 'wholesale') {
        ensureWholesaleCacheHydrated();
      }
      if (homeMode !== targetMode) {
        setHomeModeDirection(targetMode === 'wholesale' ? 1 : -1);
        setHomeMode(targetMode);
      }

      // Synchronously focus the persistent search input inside the user's click gesture
      // so PC, Android, AND iOS Safari immediately show the cursor/keyboard ready to type!
      const input = searchInputRef.current;
      if (input) {
        input.focus({ preventScroll: true });
        window.requestAnimationFrame(() => {
          if (document.activeElement === input && input.value.length > 0) {
            input.select();
          }
        });
      }

      if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [homeMode, ensureWholesaleCacheHydrated]
  );

  // Condition 1: Record when user submits via Enter / Mobile keyboard Search button
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (homeMode === 'wholesale') {
      setWholesaleSubmitSignal((prev) => prev + 1);
      searchInputRef.current?.blur();
      return;
    }

    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    const immediateMatches = searchPriceItems(
      activeItems,
      categoriesMap,
      trimmed,
      activeCategoryId ?? 'all'
    );
    if (immediateMatches.length > 0) {
      const uniqueModels = new Set(
        immediateMatches.map((r) => sanitizeUniformText(r.item.modelName).trim())
      );
      const termToSave =
        uniqueModels.size === 1 ? Array.from(uniqueModels)[0] : trimmed;
      recordSearchHistory(termToSave, trimmed);
    } else if (trimmed.length >= 2) {
      recordSearchHistory(trimmed, trimmed);
    }
    searchInputRef.current?.blur();
  };

  // Condition 2: Record exact canonical model name when user taps Copy or a model row
  // Detect if all search matches belong to 1 single canonical model (e.g. "iPhone 12 Pro Max")
  const unifiedSearchModelTitle = useMemo(() => {
    if (!isSearching || searchResults.length === 0) return null;
    const uniqueBaseModels = new Map<string, string>();
    for (const entry of searchResults) {
      const cleaned = cleanRetailModelDisplay(entry.item.modelName);
      const normKey = cleaned.baseModel.toLowerCase().replace(/\s+/g, ' ').trim();
      if (normKey && !uniqueBaseModels.has(normKey)) {
        uniqueBaseModels.set(normKey, cleaned.baseModel);
      }
      if (uniqueBaseModels.size > 1) return null;
    }
    return uniqueBaseModels.size === 1
      ? Array.from(uniqueBaseModels.values())[0]
      : null;
  }, [isSearching, searchResults]);

  const handleItemInteracted = useCallback(
    (item: PriceItem) => {
      const canonicalName = cleanRetailModelDisplay(item.modelName).baseModel;
      if (!canonicalName) return;
      recordSearchHistory(canonicalName, searchQuery.trim());
    },
    [recordSearchHistory, searchQuery]
  );

  const handleSelectCategory = useCallback(
    (nextCatId: string | null) => {
      if (!isShowingResults && nextCatId !== null) {
        setRetailLayerDirection(1);
        setRetailCategoryDirection(1);
      } else {
        const prevIdx =
          activeCategoryId === null
            ? -1
            : activeCategories.findIndex((c) => c.id === activeCategoryId);
        const nextIdx =
          nextCatId === null
            ? -1
            : activeCategories.findIndex((c) => c.id === nextCatId);
        setRetailCategoryDirection(nextIdx >= prevIdx ? 1 : -1);
      }
      setActiveCategoryId(nextCatId);
    },
    [isShowingResults, activeCategoryId, activeCategories]
  );

  const handleQuickPickModel = (model: string) => {
    if (!isShowingResults) {
      setRetailLayerDirection(1);
    }
    setActiveCategoryId(null);
    setSearchQuery(model);
    recordSearchHistory(model, model);
  };

  const handleClearHistory = () => {
    setRecentSearches(clearRecentSearches());
    recordedQueryRef.current = '';
    showToast('Đã xóa lịch sử tra cứu');
  };

  const handleReturnToLanding = () => {
    setRetailLayerDirection(-1);
    setSearchQuery('');
    setActiveCategoryId(null);
    recordedQueryRef.current = '';
    if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCopyAllMatches = async () => {
    if (searchResults.length === 0) return;
    const label =
      unifiedSearchModelTitle ||
      debouncedQuery.trim() ||
      (activeCategoryId ? categoriesMap.get(activeCategoryId)?.name : '') ||
      'Sửa chữa';
    const text = formatCombinedZaloQuote(
      searchResults,
      label,
      activeSettings.shopName,
      activeSettings.zaloFooter
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCombined(true);
      showToast(`Đã copy tổng hợp ${Math.min(searchResults.length, 15)} dòng báo giá`);
      window.setTimeout(() => setCopiedCombined(false), 1800);
    } catch {
      showToast('Không thể truy cập bộ nhớ tạm trên thiết bị này');
    }
  };

  const handleSubmitLockPassword = async (
    enteredPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const matched = verifyPasswordAgainstConfig(enteredPassword, accessSettings);
    if (!matched) {
      return { ok: false, error: 'Mật khẩu không đúng' };
    }

    setLockNotice(null);
    if (matched.role === 'staff') {
      setActiveSubAdminWriteKey(null);
      const nextSession: StoredPasswordSession = {
        role: 'staff',
        password: matched.password,
        ...(matched.staffAccount
          ? {
              staffAccountId: matched.staffAccount.id,
              staffAccountName: matched.staffAccount.name,
            }
          : {}),
      };
      saveStoredPasswordSession(nextSession);
      setPasswordSession(nextSession);
      if (routeIsAdmin) navigateTo(false);
      showToast(
        matched.staffAccount
          ? `Đã đăng nhập Nhân viên · ${matched.staffAccount.name}`
          : 'Đã đăng nhập chế độ Nhân viên'
      );
      return { ok: true };
    }

    const writeKey = await computeSubAdminKey(
      matched.subAdmin.id,
      matched.subAdmin.password
    );
    setActiveSubAdminWriteKey(writeKey);
    const nextSession: StoredPasswordSession = {
      role: 'sub_admin',
      subAdminId: matched.subAdmin.id,
      subAdminName: matched.subAdmin.name,
      password: matched.subAdmin.password,
    };
    saveStoredPasswordSession(nextSession);
    setPasswordSession(nextSession);
    showToast(`Đã đăng nhập Admin phụ · ${matched.subAdmin.name}`);
    return { ok: true };
  };

  const handleSignOutAll = useCallback(async () => {
    setEditingTarget(null);
    setActiveSubAdminWriteKey(null);
    clearStoredPasswordSession();
    clearAdminUidCache();
    setPasswordSession(null);
    setLockNotice(null);
    if (auth.currentUser) {
      await signOut(auth);
    }
    if (routeIsAdmin) {
      navigateTo(false);
    }
    showToast('Đã đăng xuất');
  }, [routeIsAdmin, navigateTo, showToast]);

  const handleOpenQuickEdit = (item: PriceItem, category: Category) => {
    if (!canAdminister) return;
    if (!hasFirestoreData) {
      showToast('Hãy vào trang Quản trị để khởi tạo bảng giá trước khi sửa trực tiếp');
      return;
    }
    setEditingTarget({ item, category });
  };

  const handleQuickSave = async (newModelName: string, newPriceRaw: string) => {
    if (!editingTarget) return;
    const { item, category } = editingTarget;
    const allCategoryItems = dbItems.filter((it) => it.categoryId === category.id);

    // 0ms Optimistic update: reflect new price immediately before Firestore round-trip finishes
    const cleanModel = sanitizeUniformText(newModelName)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, VALIDATION_LIMITS.MODEL_NAME_MAX);
    const cleanPriceRaw = normalizePricePortion(newPriceRaw).slice(
      0,
      VALIDATION_LIMITS.PRICE_RAW_MAX
    );
    const cleanPrices = splitPriceTiers(cleanPriceRaw);

    if (!cleanModel) {
      throw new Error('Tên model không được để trống.');
    }
    if (!cleanPriceRaw || cleanPrices.length === 0) {
      throw new Error('Mức giá không được để trống.');
    }

    const updatedCategoryItems = allCategoryItems.map((it) =>
      it.id === item.id
        ? { ...it, modelName: cleanModel, priceRaw: cleanPriceRaw, prices: cleanPrices }
        : it
    );
    const optimisticRawText = syncRawTextOnItemUpdate(
      category.rawText,
      item,
      cleanModel,
      cleanPriceRaw,
      updatedCategoryItems
    );
    const optimisticCount = Math.min(
      parseRawPriceTable(optimisticRawText).items.length,
      VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX
    );
    const now = new Date();

    const optimisticHandle = applyOptimisticRetailCategories((prev) =>
      prev.map((c) =>
        c.id === category.id
          ? { ...c, rawText: optimisticRawText, itemCount: optimisticCount, updatedAt: now }
          : c
      )
    );

    try {
      await quickUpdatePriceItem({
        item,
        category,
        allCategoryItems,
        newModelName,
        newPriceRaw,
        currentSettings: dbSettingsRef.current,
      });
      setEditingTarget(null);
      showToast('Đã cập nhật giá thành công');
    } catch (err) {
      optimisticHandle.rollback();
      throw err;
    }
  };

  const handleQuickDelete = async () => {
    if (!editingTarget) return;
    const { item, category } = editingTarget;
    const allCategoryItems = dbItems.filter((it) => it.categoryId === category.id);
    const remainingItems = allCategoryItems.filter((it) => it.id !== item.id);
    const optimisticRawText = syncRawTextOnItemDelete(
      category.rawText,
      item,
      remainingItems
    );
    const optimisticCount = Math.min(
      parseRawPriceTable(optimisticRawText).items.length,
      VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX
    );
    const now = new Date();

    const optimisticHandle = applyOptimisticRetailCategories((prev) =>
      prev.map((c) =>
        c.id === category.id
          ? { ...c, rawText: optimisticRawText, itemCount: optimisticCount, updatedAt: now }
          : c
      )
    );

    try {
      await quickDeletePriceItem({
        item,
        category,
        allCategoryItems,
        currentSettings: dbSettingsRef.current,
      });
      setEditingTarget(null);
      showToast('Đã xóa dòng giá thành công');
    } catch (err) {
      optimisticHandle.rollback();
      throw err;
    }
  };

  // Instant 0ms boot: never stall returning users on Firebase Auth/Firestore init when local session cache is valid
  const screenKey: 'loading' | 'lock' | 'home' | 'admin' =
    !accessSettingsLoaded && !isUnlocked
      ? 'loading'
      : !isUnlocked
        ? 'lock'
        : routeIsAdmin && canAdminister
          ? 'admin'
          : 'home';

  const screenRankMap: Record<typeof screenKey, number> = {
    loading: 0,
    lock: 1,
    home: 2,
    admin: 3,
  };
  const currentScreenRank = screenRankMap[screenKey];
  if (currentScreenRank !== prevScreenRankRef.current) {
    screenDirectionRef.current = currentScreenRank > prevScreenRankRef.current ? 1 : -1;
    prevScreenRankRef.current = currentScreenRank;
  }
  const screenDirection = screenDirectionRef.current;

  const accessRoleLabel = isPrimaryAdmin
    ? `Admin chính · ${user?.email ?? initialPrimaryAdminHint?.email ?? ''}`
    : `Admin phụ · ${
        (sessionValidation.valid ? sessionValidation.subAdmin?.name : undefined) ||
        (passwordSession?.role === 'sub_admin' ? passwordSession.subAdminName : 'Quản lý')
      }`;

  return (
    <div className="min-h-screen bg-[#F1F5F9]">
      <SlideTransition viewKey={screenKey} direction={screenDirection} className="min-h-screen">
        {screenKey === 'loading' ? (
          <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-4">
            <div className="text-sm font-semibold text-slate-600">
              Đang kiểm tra phiên đăng nhập...
            </div>
          </div>
        ) : screenKey === 'lock' ? (
          <AccessLockScreen
            shopName={APP_HEADER_TITLE}
            currentUser={user}
            isAuthorizedAdmin={isAuthorizedAdmin}
            checkingAdmin={checkingAdmin}
            noticeMessage={lockNotice}
            onSubmitPassword={handleSubmitLockPassword}
          />
        ) : screenKey === 'admin' ? (
          <Suspense
            fallback={
              <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-4">
                <div className="text-sm font-semibold text-slate-600">
                  Đang mở trang quản trị...
                </div>
              </div>
            }
          >
            <AdminDashboard
              isPrimaryAdmin={isPrimaryAdmin}
              accessRoleLabel={accessRoleLabel}
              accessSettings={accessSettings}
              categories={dbCategories}
              wholesaleSuppliers={wholesaleSuppliers}
              settings={dbSettings}
              hasFirestoreData={hasFirestoreData}
              initialTab={adminInitialTab}
              onBackHome={() => navigateTo(false)}
              onSignOut={handleSignOutAll}
              onNotify={showToast}
              onCategoriesMutated={(updater) => {
                applyOptimisticRetailCategories(updater);
              }}
              onSuppliersMutated={(updater) => {
                applyOptimisticWholesaleSuppliers(updater);
              }}
              onSettingsMutated={applyOptimisticStoreSettings}
            />
          </Suspense>
        ) : (
          /* --- PUBLIC PRICE LOOKUP ROUTE (SEARCH-FIRST) --- */
          <div className="min-h-screen bg-[#F1F5F9] flex flex-col">
            {/* Compact Sticky Header + Live Search */}
            <header className="sticky sticky-safe-top z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
              <div className="max-w-7xl mx-auto px-4 sm:px-6">
                {/* Single-Row Top Bar */}
                <div className="h-12 sm:h-14 flex items-center justify-between gap-2">
                  <a
                    href="/"
                    onClick={(e) => {
                      e.preventDefault();
                      if (homeMode !== 'retail' && effectivePermissions.canViewIphone) {
                        setHomeModeDirection(-1);
                        setHomeMode('retail');
                      }
                      handleReturnToLanding();
                    }}
                    className="text-[17px] sm:text-xl font-extrabold tracking-tight text-slate-900 truncate min-w-0"
                  >
                    {APP_HEADER_TITLE}
                  </a>

                  <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    {activeSettings.hotline && (
                      <a
                        href={`tel:${activeSettings.hotline.replace(/\s+/g, '')}`}
                        className="hidden md:inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 tabular-nums"
                      >
                        <Phone className="w-3.5 h-3.5 text-blue-600" />
                        {activeSettings.hotline}
                      </a>
                    )}

                    <a
                      href="https://tq2hub.vercel.app/"
                      title="Quay về cổng ứng dụng TQ2 Hub"
                      aria-label="Về TQ2 Hub"
                      className="inline-flex items-center gap-1 min-h-[36px] px-2 sm:px-2.5 rounded-lg text-xs sm:text-sm font-semibold text-blue-700 bg-blue-50/90 hover:bg-blue-100 border border-blue-200/70 transition-colors whitespace-nowrap shrink-0"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">TQ2 Hub</span>
                    </a>

                    {/* Quản trị button: strictly hidden for Nhân viên; shown for Admin phụ & Admin chính */}
                    {canAdminister && (
                      <button
                        type="button"
                        onPointerEnter={() => {
                          void loadAdminDashboardModule();
                        }}
                        onTouchStart={() => {
                          void loadAdminDashboardModule();
                        }}
                        onClick={() =>
                          navigateTo(true, homeMode === 'wholesale' ? 'wholesale' : 'retail')
                        }
                        aria-label="Mở trang quản trị"
                        className="inline-flex items-center gap-1 min-h-[36px] px-2 sm:px-2.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-700 hover:text-blue-700 hover:bg-blue-50/70 transition-colors whitespace-nowrap shrink-0"
                      >
                        <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>Quản trị</span>
                      </button>
                    )}

                    {/* Universal Đăng xuất button for all 3 access tiers */}
                    <button
                      type="button"
                      onClick={handleSignOutAll}
                      aria-label="Đăng xuất tài khoản"
                      className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg text-xs sm:text-sm font-semibold text-slate-600 hover:text-rose-600 hover:bg-rose-50/70 transition-colors whitespace-nowrap shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Đăng xuất</span>
                    </button>
                  </div>
                </div>

                {/* Segmented 2-Tab Bar: Giá iPhone · Giá Android (placed under title, directly above unified search bar) */}
                {showModeTabBar && (
                  <nav
                    aria-label="Chuyển đổi bảng giá iPhone và Android"
                    className="pb-2.5"
                  >
                    <div className="p-1 rounded-xl bg-slate-100 border border-slate-200/80 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSwitchHomeMode('retail')}
                        aria-current={homeMode === 'retail' ? 'page' : undefined}
                        className={`min-h-[40px] px-3 rounded-lg flex items-center justify-center gap-2 text-sm font-extrabold tracking-tight transition-all active:scale-[0.98] ${
                          homeMode === 'retail'
                            ? 'bg-[#1D4ED8] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          className="w-4 h-4 shrink-0"
                          aria-hidden="true"
                        >
                          <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
                        </svg>
                        <span>Giá iPhone</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSwitchHomeMode('wholesale')}
                        aria-current={homeMode === 'wholesale' ? 'page' : undefined}
                        className={`min-h-[40px] px-3 rounded-lg flex items-center justify-center gap-2 text-sm font-extrabold tracking-tight transition-all active:scale-[0.98] ${
                          homeMode === 'wholesale'
                            ? 'bg-[#059669] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Giá Android</span>
                      </button>
                    </div>
                  </nav>
                )}

                {/* Persistent Unified Live Search Bar (always mounted so tab clicks auto-focus & open keyboard on iOS/Android/PC) */}
                {canViewAnyCatalog && (
                  <form onSubmit={handleSearchSubmit} className="pb-2.5">
                    <div className="relative">
                      <Search
                        className={`w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                          homeMode === 'wholesale' ? 'text-emerald-600' : 'text-blue-600'
                        }`}
                        aria-hidden="true"
                      />
                      <input
                        ref={searchInputRef}
                        type="search"
                        enterKeyHint="search"
                        value={
                          homeMode === 'wholesale' ? wholesaleSearchQuery : searchQuery
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (homeMode === 'wholesale') {
                            setWholesaleSearchQuery(val);
                            return;
                          }
                          if (!isShowingResults && val.trim()) {
                            setRetailLayerDirection(1);
                          } else if (
                            isShowingResults &&
                            !val.trim() &&
                            activeCategoryId === null
                          ) {
                            setRetailLayerDirection(-1);
                          }
                          setSearchQuery(val);
                        }}
                        placeholder={
                          homeMode === 'wholesale'
                            ? 'Tìm mã máy so giá màn hình... VD: a51, note 11'
                            : 'Nhập tên máy cần tra giá... VD: 12 pm, 6s, 11 pro'
                        }
                        aria-label={
                          homeMode === 'wholesale'
                            ? 'Tìm kiếm giá màn hình Android'
                            : 'Tìm kiếm giá sửa chữa iPhone'
                        }
                        className={`w-full min-h-[48px] pl-11 pr-11 rounded-xl border border-slate-300 bg-[#F4F6F8]/80 focus:bg-white text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                          homeMode === 'wholesale'
                            ? 'focus:ring-emerald-500 focus:border-emerald-500'
                            : 'focus:ring-blue-500 focus:border-blue-500'
                        }`}
                      />
                      {(homeMode === 'wholesale'
                        ? wholesaleSearchQuery
                        : searchQuery) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (homeMode === 'wholesale') {
                              setWholesaleSearchQuery('');
                            } else {
                              if (activeCategoryId === null) {
                                setRetailLayerDirection(-1);
                              }
                              setSearchQuery('');
                              recordedQueryRef.current = '';
                            }
                            searchInputRef.current?.focus();
                          }}
                          aria-label="Xóa từ khóa tìm kiếm"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </div>
            </header>

            <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 pb-10">
              {!canViewAnyCatalog ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto mt-10 space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                    <Lock className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <h2 className="text-base font-bold text-slate-900">
                    Chưa được cấp quyền xem bảng giá
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Tài khoản của bạn hiện chưa được bật quyền xem bảng giá iPhone hoặc Android. Vui lòng liên hệ Admin chính để cấp quyền.
                  </p>
                </div>
              ) : (
              <SlideTransition viewKey={homeMode} direction={homeModeDirection}>
                {homeMode === 'wholesale' && effectivePermissions.canViewAndroid ? (
                  <WholesaleLookupView
                    suppliers={wholesaleSuppliers}
                    items={wholesaleItems}
                    loading={loadingWholesale}
                    isAdmin={canAdminister}
                    canViewWholesaleCost={effectivePermissions.canViewWholesaleCost}
                    canViewSupplierName={effectivePermissions.canViewSupplierName}
                    searchQuery={wholesaleSearchQuery}
                    onSearchQueryChange={setWholesaleSearchQuery}
                    submitSignal={wholesaleSubmitSignal}
                    onNotify={showToast}
                    onOptimisticSuppliersUpdate={applyOptimisticWholesaleSuppliers}
                  />
                ) : (
                  <SlideTransition
                    viewKey={isShowingResults ? 'retail-results' : 'retail-landing'}
                    direction={retailLayerDirection}
                  >
                    {!isShowingResults ? (
                      /* ================= SEARCH-FIRST LANDING VIEW ================= */
                      <div className="space-y-3">
            {/* Ultra-Compact Single-Row Horizontal Recent Searches (shown only when search input is empty) */}
            {!searchQuery.trim() && recentSearches.length > 0 && (
              <section
                aria-label="Tra cứu gần đây"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap my-2 -mx-4 px-4 sm:mx-0 sm:px-0"
              >
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6B7280] shrink-0">
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Gần đây:</span>
                </span>
                {recentSearches.slice(0, 10).map((model) => (
                  <button
                    key={model}
                    type="button"
                    onClick={() => handleQuickPickModel(model)}
                    className="inline-flex items-center px-2.5 py-1 rounded-full bg-white border border-[#E5E7EB] text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 hover:bg-blue-50/40 active:scale-[0.97] transition-colors shrink-0"
                  >
                    {model}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="text-xs font-medium text-gray-400 hover:text-red-500 px-1.5 py-1 transition-colors shrink-0"
                >
                  Xóa
                </button>
              </section>
            )}

            {/* Service Categories Section with List / Grid Display Switcher */}
            <section aria-label="Danh mục dịch vụ sửa chữa">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h1 className="text-[16px] sm:text-lg font-bold text-slate-900 leading-tight">
                    Danh mục dịch vụ
                  </h1>
                  <p className="text-[12px] sm:text-[13px] font-medium text-slate-500 tabular-nums mt-0.5">
                    {activeCategories.length} danh mục · {activeItems.length} mức giá
                  </p>
                </div>

                {/* Compact Segmented List / Grid Switcher */}
                <div
                  role="group"
                  aria-label="Kiểu hiển thị danh mục"
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 border border-slate-200 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => handleChangeCategoryViewMode('list')}
                    aria-pressed={categoryViewMode === 'list'}
                    className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-md text-[13px] font-semibold transition-all whitespace-nowrap ${
                      categoryViewMode === 'list'
                        ? 'bg-white text-blue-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Danh sách</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeCategoryViewMode('grid')}
                    aria-pressed={categoryViewMode === 'grid'}
                    className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-md text-[13px] font-semibold transition-all whitespace-nowrap ${
                      categoryViewMode === 'grid'
                        ? 'bg-white text-blue-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Lưới</span>
                  </button>
                </div>
              </div>

              <SlideTransition
                viewKey={loadingCatalog ? `skeleton-${categoryViewMode}` : categoryViewMode}
                direction={categoryViewModeDirection}
              >
              {loadingCatalog ? (
                categoryViewMode === 'list' ? (
                  <div className="bg-white rounded-xl border border-slate-200/85 divide-y divide-slate-100 overflow-hidden shadow-xs">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div
                        key={i}
                        className="px-4 py-3.5 flex items-center justify-between gap-3 animate-pulse"
                      >
                        <div className="flex items-center gap-3.5">
                          <div className="w-10 h-10 rounded-xl bg-slate-100" />
                          <div className="h-5 w-36 bg-slate-100 rounded" />
                        </div>
                        <div className="h-4 w-16 bg-slate-100 rounded" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div
                        key={i}
                        className="bg-white rounded-[12px] border border-slate-200/85 border-l-4 border-l-slate-300 p-4 space-y-3 animate-pulse"
                      >
                        <div className="w-10 h-10 rounded-xl bg-slate-100" />
                        <div className="h-5 w-24 bg-slate-100 rounded" />
                        <div className="h-3.5 w-16 bg-slate-100 rounded" />
                      </div>
                    ))}
                  </div>
                )
              ) : categoryViewMode === 'list' ? (
                /* Clean KiotViet-Style List View: Large crisp title, generous row height, zero visual clutter */
                <div className="bg-white rounded-xl border border-slate-200/85 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden divide-y divide-slate-100">
                  {activeCategories.map((cat) => {
                    const theme = getCategoryTheme(cat.color);
                    const Icon = getCategoryIcon(cat.name);
                    const count = totalCountByCategory.get(cat.id) ?? cat.itemCount ?? 0;

                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleSelectCategory(cat.id)}
                        className="group w-full min-h-[62px] px-3.5 sm:px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-blue-50/40 active:bg-blue-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          <span
                            className={`w-10 h-10 rounded-xl ${theme.iconBg} ${theme.iconText} flex items-center justify-center shrink-0`}
                            aria-hidden="true"
                          >
                            <Icon className="w-5 h-5" />
                          </span>
                          <span className="text-[17px] sm:text-lg font-bold text-slate-900 leading-snug truncate">
                            {sanitizeUniformText(cat.name)}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] sm:text-sm font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                            {count} dòng
                          </span>
                          <ChevronRight
                            className="w-5 h-5 text-slate-300 group-hover:text-blue-600 transition-colors shrink-0"
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                /* Classic 2-Column / 3-Column Card Grid View */
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                  {activeCategories.map((cat) => {
                    const theme = getCategoryTheme(cat.color);
                    const Icon = getCategoryIcon(cat.name);
                    const count = totalCountByCategory.get(cat.id) ?? cat.itemCount ?? 0;

                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleSelectCategory(cat.id)}
                        className={`group bg-white rounded-[12px] border border-slate-200/85 border-l-4 ${theme.borderLeft} p-4 text-left hover:border-blue-300 hover:shadow-sm active:scale-[0.98] transition-all flex flex-col justify-between min-h-[120px] shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span
                            className={`w-10 h-10 rounded-xl ${theme.iconBg} ${theme.iconText} flex items-center justify-center shrink-0 shadow-2xs`}
                            aria-hidden="true"
                          >
                            <Icon className="w-5 h-5" />
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-colors shrink-0" />
                        </div>

                        <div className="mt-3">
                          <div className="text-[16px] sm:text-[17px] font-bold text-slate-900 leading-snug">
                            {sanitizeUniformText(cat.name)}
                          </div>
                          <div className="text-[13px] font-semibold text-slate-500 tabular-nums mt-0.5">
                            {count} dòng máy
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              </SlideTransition>
            </section>
          </div>
        ) : (
          /* ================= ACTIVE SEARCH / CATEGORY RESULTS VIEW ================= */
          <div>
            {/* Back Button + Horizontal Quick Category Switcher */}
            <nav
              aria-label="Điều hướng danh mục"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-3 -mx-4 px-4 sm:mx-0 sm:px-0"
            >
              <button
                type="button"
                onClick={handleReturnToLanding}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98]"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Quay lại</span>
              </button>

              {isSearching && (
                <button
                  type="button"
                  onClick={() => handleSelectCategory(null)}
                  className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
                    activeCategoryId === null
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-700'
                  }`}
                >
                  <span>Tất cả</span>
                  <span
                    className={`text-xs tabular-nums ${
                      activeCategoryId === null ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {searchMatchCountByCategory?.get('all') ?? 0}
                  </span>
                </button>
              )}

              {activeCategories.map((cat) => {
                const isActive = activeCategoryId === cat.id;
                const theme = getCategoryTheme(cat.color);
                const Icon = getCategoryIcon(cat.name);
                const count = isSearching
                  ? (searchMatchCountByCategory?.get(cat.id) ?? 0)
                  : (totalCountByCategory.get(cat.id) ?? cat.itemCount ?? 0);

                // During search, hide categories with 0 matches unless currently selected
                if (isSearching && count === 0 && !isActive) return null;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] ${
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

            <SlideTransition
              viewKey={
                isSearching
                  ? `search-${activeCategoryId ?? 'all'}`
                  : `cat-${activeCategoryId ?? 'none'}`
              }
              direction={retailCategoryDirection}
            >

            {/* Results Summary / Unified Single-Model Header & Quick Combined Quote Copy */}
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 mb-1.5">
              {isSearching && unifiedSearchModelTitle ? (
                <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 min-w-0">
                  <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A] tracking-tight leading-snug">
                    {unifiedSearchModelTitle}
                  </h1>
                  <span className="text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
                    {groupedCategoryBlocks.length} danh mục
                  </span>
                </div>
              ) : (
                <div className="text-xs sm:text-sm text-slate-600 flex items-center flex-wrap gap-x-2 gap-y-1">
                  <span>
                    Tìm thấy{' '}
                    <strong className="text-slate-900 tabular-nums">
                      {searchResults.length}
                    </strong>{' '}
                    mục giá
                    {isSearching && visibleResults.length < searchResults.length && (
                      <span className="text-slate-500">
                        {' '}
                        (đang hiện {visibleResults.length})
                      </span>
                    )}
                  </span>
                  {isSearching && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Từ khóa:{' '}
                        <strong className="text-blue-700">"{debouncedQuery.trim()}"</strong>
                      </span>
                    </>
                  )}
                </div>
              )}

              {isSearching && searchResults.length >= 2 && (
                <button
                  type="button"
                  onClick={handleCopyAllMatches}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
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

            {groupedCategoryBlocks.length === 0 ? (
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
                  <strong className="text-slate-900">11 pro</strong> hoặc quay lại chọn danh mục.
                </p>
                <div className="mt-5 flex items-center justify-center gap-2.5 flex-wrap">
                  {activeCategoryId !== null && isSearching && (
                    <button
                      type="button"
                      onClick={() => setActiveCategoryId(null)}
                      className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                    >
                      Tìm trên tất cả danh mục
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReturnToLanding}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition-colors"
                  >
                    Quay lại trang chủ
                  </button>
                </div>
              </div>
            ) : (
              <>
                {isSearching ? (
                  /* High-Contrast Service Cards for Search Results (space-y-3 on #F1F5F9) */
                  <div className="space-y-3">
                    {groupedCategoryBlocks.map(({ category, items }) => (
                      <CompactSearchResultCard
                        key={category.id}
                        category={category}
                        items={items}
                        shopName={activeSettings.shopName}
                        zaloFooter={activeSettings.zaloFooter}
                        isAdmin={canAdminister}
                        onQuickEdit={handleOpenQuickEdit}
                        onItemInteracted={handleItemInteracted}
                        onCopied={showToast}
                      />
                    ))}
                  </div>
                ) : (
                  /* Grouped Category Blocks Grid (when browsing a category directly) */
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
                        isAdmin={canAdminister}
                        onQuickEdit={handleOpenQuickEdit}
                        onItemInteracted={handleItemInteracted}
                        onCopied={showToast}
                      />
                    ))}
                  </div>
                )}

                {/* Load More Button when Search Results > 30 */}
                {remainingResultsCount > 0 && (
                  <div className="mt-6 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((prev) => prev + SEARCH_PAGE_SIZE)}
                      className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 rounded-xl bg-white border border-slate-300 hover:border-blue-400 hover:text-blue-700 text-slate-800 text-sm font-bold transition-colors shadow-2xs active:scale-[0.98]"
                    >
                      <ChevronDown className="w-4 h-4" />
                      <span>
                        Xem thêm ({remainingResultsCount} kết quả còn lại)
                      </span>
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
              </SlideTransition>
              )}
            </main>

      {/* Clean Footer with Latest Price Update Timestamp, Store Info & App Version */}
      <footer className="bg-white border-t border-slate-200/90 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col gap-2 text-xs text-slate-500">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>
                Cập nhật bảng giá gần nhất:{' '}
                <strong className="text-slate-700 tabular-nums">
                  {formatVietnameseDateTime(latestUpdatedAt)}
                </strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-slate-800">
                {sanitizeUniformText(activeSettings.shopName)}
              </span>
              {activeSettings.hotline && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={`tel:${activeSettings.hotline.replace(/\s+/g, '')}`}
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-blue-700 tabular-nums transition-colors"
                  >
                    <Phone className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>{activeSettings.hotline}</span>
                  </a>
                </>
              )}
              <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200/80 px-1.5 py-0.5 rounded">
                {APP_VERSION_LABEL}
              </span>
              <PWAInstallButton variant="footer" />
            </div>
          </div>

          {activeSettings.zaloFooter && activeSettings.zaloFooter.trim() && (
            <div className="flex items-start gap-1.5 text-slate-500 pt-1 border-t border-slate-100">
              <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
              <span className="leading-relaxed">
                {sanitizeUniformText(activeSettings.zaloFooter)}
              </span>
            </div>
          )}
        </div>
      </footer>
          </div>
        )}
      </SlideTransition>

      {/* Admin Inline Quick Edit Modal (smooth iOS backdrop + sheet animation) */}
      <AnimatePresence>
        {canAdminister && editingTarget && (
          <QuickEditModal
            key={editingTarget.item.id}
            item={editingTarget.item}
            category={editingTarget.category}
            onSave={handleQuickSave}
            onDelete={handleQuickDelete}
            onClose={() => setEditingTarget(null)}
          />
        )}
      </AnimatePresence>

      {/* Floating Circular Back-to-Top Button (Style A) */}
      <AnimatePresence>
        {showBackToTop && isUnlocked && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.85, y: 12 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: { duration: 0.22, ease: IOS_EASE },
            }}
            exit={{
              opacity: 0,
              scale: 0.85,
              y: 12,
              transition: { duration: 0.16, ease: IOS_EASE },
            }}
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="Cuộn lên đầu trang"
            title="Lên đầu trang"
            className={`fixed right-4 sm:right-6 ${
              toastMessage
                ? 'bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))]'
                : 'bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))]'
            } z-40 w-11 h-11 rounded-full text-white shadow-lg flex items-center justify-center transition-colors active:scale-[0.94] ${
              routeIsAdmin
                ? 'bg-slate-800/95 hover:bg-slate-900'
                : homeMode === 'wholesale'
                  ? 'bg-[#059669]/95 hover:bg-[#047857]'
                  : 'bg-[#1D4ED8]/95 hover:bg-[#1E40AF]'
            }`}
          >
            <ArrowUp className="w-5 h-5 stroke-[2.5]" aria-hidden="true" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Copy / Update Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] right-4 sm:right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-medium shadow-lg max-w-[92vw] sm:max-w-lg leading-snug break-words"
        >
          {toastMessage}
        </div>
      )}

      <OfflineIndicator
        syncIssue={syncIssue}
        retrying={retryingSync}
        onRetrySync={handleRetrySync}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <div className="pwa-status-bar" aria-hidden="true" />
        <PriceLookupApp />
      </MotionConfig>
    </ErrorBoundary>
  );
}
