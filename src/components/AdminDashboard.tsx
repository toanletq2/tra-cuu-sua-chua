import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Database,
  Eye,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Store,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AccessSettingsConfig,
  CATEGORY_COLORS,
  Category,
  CategoryColor,
  StoreSettings,
  VALIDATION_LIMITS,
  WholesaleSupplier,
} from '../types';
import { AccessManagementPanel } from './AccessManagementPanel';
import { ExpandCollapse, SlideTransition } from './PageTransition';
import { WholesaleAdminPanel } from './WholesaleAdminPanel';
import {
  CATEGORY_COLOR_MAP,
  getCategoryIcon,
  getCategoryTheme,
} from '../lib/colors';
import { formatFirestoreErrorMessage } from '../lib/firebase';
import {
  createCategory,
  deleteCategoryAndItems,
  saveCategoryPriceTable,
  saveStoreSettings,
  seedDefaultCatalogToFirestore,
  updateCategoryMeta,
} from '../lib/firestoreService';
import {
  normalizeRawPriceTableText,
  parseRawPriceTable,
  sanitizeUniformText,
} from '../lib/parser';

interface AdminDashboardProps {
  isPrimaryAdmin: boolean;
  accessRoleLabel: string;
  accessSettings: AccessSettingsConfig;
  categories: Category[];
  wholesaleSuppliers: WholesaleSupplier[];
  settings: StoreSettings | null;
  hasFirestoreData: boolean;
  initialTab?: 'retail' | 'wholesale';
  onBackHome: () => void;
  onSignOut: () => Promise<void> | void;
  onNotify: (msg: string) => void;
  onCategoriesMutated?: (updater: (prev: Category[]) => Category[]) => void;
  onSuppliersMutated?: (
    updater: (prev: WholesaleSupplier[]) => WholesaleSupplier[]
  ) => void;
  onSettingsMutated?: (patch: Partial<StoreSettings>) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  isPrimaryAdmin,
  accessRoleLabel,
  accessSettings,
  categories,
  wholesaleSuppliers,
  settings,
  hasFirestoreData,
  initialTab = 'retail',
  onBackHome,
  onSignOut,
  onNotify,
  onCategoriesMutated,
  onSuppliersMutated,
  onSettingsMutated,
}) => {
  const [activeTab, setActiveTab] = useState<'retail' | 'wholesale'>(initialTab);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [draftText, setDraftText] = useState<string>('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [autoNormalizeOnSave, setAutoNormalizeOnSave] = useState<boolean>(true);
  const [savingPrices, setSavingPrices] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Store settings form
  const [showStoreSettings, setShowStoreSettings] = useState(false);
  const [shopNameInput, setShopNameInput] = useState(settings?.shopName || 'Minh Tâm Mobile');
  const [hotlineInput, setHotlineInput] = useState(settings?.hotline || '');
  const [zaloFooterInput, setZaloFooterInput] = useState(settings?.zaloFooter || '');
  const [savingSettings, setSavingSettings] = useState(false);

  // Create / edit category form
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catNameInput, setCatNameInput] = useState('');
  const [catColorInput, setCatColorInput] = useState<CategoryColor>('blue');
  const [catOrderInput, setCatOrderInput] = useState<number>(0);
  const [savingCategory, setSavingCategory] = useState(false);

  // Delete confirmation (inline, never window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingCategory, setDeletingCategory] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setShopNameInput(settings.shopName);
      setHotlineInput(settings.hotline);
      setZaloFooterInput(settings.zaloFooter);
    }
  }, [settings]);

  useEffect(() => {
    if (categories.length === 0) {
      setSelectedCategoryId('');
      setDraftText('');
      return;
    }
    const exists = categories.some((c) => c.id === selectedCategoryId);
    if (!exists) {
      const first = categories[0];
      setSelectedCategoryId(first.id);
      setDraftText(first.rawText);
    }
  }, [categories, selectedCategoryId]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );

  const handleSelectCategory = (cat: Category) => {
    setSelectedCategoryId(cat.id);
    setDraftText(cat.rawText);
    setActionError(null);
    setConfirmDeleteId(null);
  };

  /**
   * Plain-text paste sanitizer:
   * Strictly reads text/plain from clipboard, removes rich HTML/font/color styles
   * and invisible zero-width or non-breaking space artifacts from Zalo, Notes, or Word.
   */
  const handlePlainTextPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    const rawClipboard = e.clipboardData.getData('text/plain');
    if (!rawClipboard) return;

    const cleanPlainText = sanitizeUniformText(rawClipboard);

    const el = e.currentTarget;
    const start = el.selectionStart ?? draftText.length;
    const end = el.selectionEnd ?? draftText.length;

    const nextValue = (
      draftText.slice(0, start) +
      cleanPlainText +
      draftText.slice(end)
    ).slice(0, VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX);

    setDraftText(nextValue);

    const nextCaret = Math.min(start + cleanPlainText.length, nextValue.length);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = nextCaret;
        textareaRef.current.selectionEnd = nextCaret;
      }
    });
  };

  const hasUnsavedChanges = selectedCategory ? draftText !== selectedCategory.rawText : false;

  const normalizationPreview = useMemo(
    () => normalizeRawPriceTableText(draftText),
    [draftText]
  );

  // Preview reflects the exact normalized output when autoNormalizeOnSave is enabled
  const previewSourceText = autoNormalizeOnSave
    ? normalizationPreview.normalizedText
    : draftText;

  const parseResult = useMemo(
    () => parseRawPriceTable(previewSourceText),
    [previewSourceText]
  );

  const handleNormalizeNow = () => {
    if (normalizationPreview.changedLinesCount === 0) {
      onNotify('Tất cả tên máy và định dạng giá đã chuẩn rồi');
      return;
    }
    setDraftText(normalizationPreview.normalizedText);
    onNotify(
      `Đã chuẩn hóa ${normalizationPreview.changedLinesCount} dòng tên máy & định dạng giá`
    );
  };

  const handleSavePrices = async () => {
    if (!selectedCategory) return;
    setSavingPrices(true);
    setActionError(null);
    const finalText = autoNormalizeOnSave
      ? normalizationPreview.normalizedText
      : sanitizeUniformText(draftText);

    if (finalText !== draftText) {
      setDraftText(finalText);
    }
    try {
      const { savedCount, rawText: savedRawText } = await saveCategoryPriceTable(
        selectedCategory.id,
        finalText,
        settings
      );
      const now = new Date();
      onCategoriesMutated?.((prev) =>
        prev.map((c) =>
          c.id === selectedCategory.id
            ? {
                ...c,
                rawText: savedRawText,
                itemCount: savedCount,
                updatedAt: now,
              }
            : c
        )
      );
      onNotify(`Đã lưu & cập nhật ${savedCount} model cho danh mục "${selectedCategory.name}"`);
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể lưu bảng giá. Vui lòng thử lại.')
      );
    } finally {
      setSavingPrices(false);
    }
  };

  const handleSeedDefault = async () => {
    setSeeding(true);
    setActionError(null);
    try {
      await seedDefaultCatalogToFirestore();
      onNotify('Đã khởi tạo 6 danh mục và bảng giá mẫu lên hệ thống');
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể khởi tạo dữ liệu mẫu.')
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setActionError(null);
    try {
      await saveStoreSettings({
        shopName: shopNameInput,
        hotline: hotlineInput,
        zaloFooter: zaloFooterInput,
      });
      onSettingsMutated?.({
        shopName: sanitizeUniformText(shopNameInput).trim() || 'Toàn Quốc 2 Mobile',
        hotline: sanitizeUniformText(hotlineInput).trim(),
        zaloFooter: sanitizeUniformText(zaloFooterInput).trim(),
        updatedAt: new Date(),
      });
      onNotify('Đã cập nhật thông tin cửa hàng');
      setShowStoreSettings(false);
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể lưu thông tin cửa hàng.')
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const openAddCategory = () => {
    setEditingCategoryId(null);
    setCatNameInput('');
    setCatColorInput('blue');
    setCatOrderInput(categories.length);
    setShowAddCategory(true);
    setActionError(null);
  };

  const openEditCategory = (cat: Category) => {
    setEditingCategoryId(cat.id);
    setCatNameInput(cat.name);
    setCatColorInput(cat.color);
    setCatOrderInput(cat.sortOrder);
    setShowAddCategory(true);
    setActionError(null);
  };

  const handleSubmitCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catNameInput.trim()) {
      setActionError('Vui lòng nhập tên danh mục.');
      return;
    }
    setSavingCategory(true);
    setActionError(null);
    try {
      if (editingCategoryId) {
        const cleanName = sanitizeUniformText(catNameInput).trim();
        const cleanOrder = Math.max(0, Math.min(999, Math.floor(catOrderInput)));
        await updateCategoryMeta(editingCategoryId, {
          name: catNameInput,
          color: catColorInput,
          sortOrder: catOrderInput,
        });
        const now = new Date();
        onCategoriesMutated?.((prev) =>
          prev
            .map((c) =>
              c.id === editingCategoryId
                ? {
                    ...c,
                    name: cleanName,
                    color: catColorInput,
                    sortOrder: cleanOrder,
                    updatedAt: now,
                  }
                : c
            )
            .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))
        );
        onNotify(`Đã cập nhật danh mục "${cleanName}"`);
      } else {
        const cleanName = sanitizeUniformText(catNameInput).trim();
        const cleanOrder = Math.max(0, Math.min(999, Math.floor(catOrderInput)));
        const newId = await createCategory({
          name: catNameInput,
          color: catColorInput,
          sortOrder: catOrderInput,
        });
        const now = new Date();
        onCategoriesMutated?.((prev) =>
          [
            ...prev,
            {
              id: newId,
              name: cleanName,
              color: catColorInput,
              sortOrder: cleanOrder,
              rawText: '',
              itemCount: 0,
              isPublic: true,
              createdAt: now,
              updatedAt: now,
            },
          ].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))
        );
        setSelectedCategoryId(newId);
        setDraftText('');
        onNotify(`Đã tạo danh mục mới "${cleanName}"`);
      }
      setShowAddCategory(false);
      setEditingCategoryId(null);
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err, 'Không thể lưu danh mục.'));
    } finally {
      setSavingCategory(false);
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    setDeletingCategory(true);
    setActionError(null);
    try {
      await deleteCategoryAndItems(categoryId, settings);
      onCategoriesMutated?.((prev) => prev.filter((c) => c.id !== categoryId));
      setConfirmDeleteId(null);
      onNotify('Đã xóa danh mục và các dòng giá liên quan');
    } catch (err) {
      setActionError(formatFirestoreErrorMessage(err, 'Không thể xóa danh mục.'));
    } finally {
      setDeletingCategory(false);
    }
  };

  const handleSignOut = async () => {
    await onSignOut();
  };

  const pasteSampleSnippet = () => {
    const sample = `Dòng iPhone 6 / 7 / 8:
• iPhone 6 / 6s: 370k – 530k
• iPhone 6 Plus: 450k – 850k
• iPhone 7 Plus / 8 Plus: 450k – 950k

Dòng iPhone 12 Series:
• iPhone 12 / 12 Pro: 850k – 1.400k – 1.550k – 2.500k
• iPhone 12 Pro Max: 950k – 1.650k – 2.100k – 3.900k`;
    setDraftText((prev) => (prev.trim() ? `${prev.trim()}\n\n${sample}` : sample));
  };

  const selectedTheme = selectedCategory
    ? getCategoryTheme(selectedCategory.color)
    : null;
  const SelectedIcon = selectedCategory
    ? getCategoryIcon(selectedCategory.name)
    : null;

  return (
    <div className="min-h-screen bg-[#F4F6F8] flex flex-col">
      {/* Compact Sticky Admin Header */}
      <header className="sticky sticky-safe-top z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Trang tra cứu</span>
            </button>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <h1 className="text-base font-bold text-slate-900 truncate">
              Quản trị bảng giá
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs font-medium text-slate-500 truncate max-w-[220px]">
              {accessRoleLabel}
            </span>
            <button
              type="button"
              onClick={() => setShowStoreSettings((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap ${
                showStoreSettings
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Cửa hàng</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {/* Primary Admin ONLY: 3-Tier Password & Sub-Admin Management Card */}
        {isPrimaryAdmin && (
          <AccessManagementPanel
            accessSettings={accessSettings}
            onNotify={onNotify}
          />
        )}

        {actionError && (
          <div className="p-4 rounded-[12px] bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-rose-600 hover:text-rose-800"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Store Settings Panel (smooth expand/collapse) */}
        <ExpandCollapse open={showStoreSettings}>
          <section className="bg-white rounded-[12px] border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Thông tin cửa hàng</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Hiển thị trên tiêu đề trang tra cứu và tự động chèn vào tin nhắn Copy báo giá Zalo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStoreSettings(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Đóng cài đặt cửa hàng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tên cửa hàng
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.SHOP_NAME_MAX}
                  value={shopNameInput}
                  onChange={(e) => setShopNameInput(e.target.value)}
                  placeholder="VD: Minh Tâm Mobile"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Hotline / Zalo (tuỳ chọn)
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.HOTLINE_MAX}
                  value={hotlineInput}
                  onChange={(e) => setHotlineInput(e.target.value)}
                  placeholder="VD: 0909 123 456"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Địa chỉ cửa hàng / Ghi chú cuối trang &amp; Zalo
                </label>
                <input
                  type="text"
                  maxLength={VALIDATION_LIMITS.ZALO_FOOTER_MAX}
                  value={zaloFooterInput}
                  onChange={(e) => setZaloFooterInput(e.target.value)}
                  placeholder="VD: 123 Nguyễn Trãi, Q.1 · Bảo hành uy tín"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="md:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                >
                  <Save className="w-4 h-4" />
                  {savingSettings ? 'Đang lưu...' : 'Lưu thông tin cửa hàng'}
                </button>
              </div>
            </form>
          </section>
        </ExpandCollapse>

        {/* Top Admin Section Switcher: Retail vs Wholesale */}
        <div
          role="tablist"
          aria-label="Phân khu quản trị bảng giá"
          className="inline-flex items-center p-1 rounded-xl bg-white border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'retail'}
            onClick={() => setActiveTab('retail')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              activeTab === 'retail'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Tag className="w-4 h-4 shrink-0" />
            <span>Bảng Giá Lẻ</span>
            <span
              className={`text-[11px] tabular-nums ${
                activeTab === 'retail' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {categories.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'wholesale'}
            onClick={() => setActiveTab('wholesale')}
            className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
              activeTab === 'wholesale'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Store className="w-4 h-4 shrink-0" />
            <span>Bảng Giá Sỉ (NCC)</span>
            <span
              className={`text-[11px] tabular-nums ${
                activeTab === 'wholesale' ? 'text-emerald-100' : 'text-slate-400'
              }`}
            >
              {wholesaleSuppliers.length}
            </span>
          </button>
        </div>

        <SlideTransition
          viewKey={activeTab}
          direction={activeTab === 'wholesale' ? 1 : -1}
        >
        {activeTab === 'wholesale' ? (
          <WholesaleAdminPanel
            suppliers={wholesaleSuppliers}
            onNotify={onNotify}
            onSuppliersMutated={onSuppliersMutated}
          />
        ) : (
          <div className="space-y-5">
        {/* First-time Database Seed Banner */}
        {!hasFirestoreData && (
          <section className="bg-blue-50/70 rounded-[12px] border border-blue-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Cơ sở dữ liệu chưa có bảng giá nào
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Bạn có thể khởi tạo nhanh 6 danh mục phổ biến (Màn hình, Pin, Ép kính, Camera, Cụm sạc, Khác) kèm bảng giá mẫu để chỉnh sửa ngay.
              </p>
            </div>
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDefault}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Đang khởi tạo...' : 'Khởi tạo bảng giá mẫu'}
            </button>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT COLUMN: Category Management */}
          <aside className="lg:col-span-4 bg-white rounded-[12px] border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">Danh mục dịch vụ</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chọn danh mục để sửa bảng giá
                </p>
              </div>
              <button
                type="button"
                onClick={openAddCategory}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Thêm mới
              </button>
            </div>

            {/* Inline Create / Edit Category Form */}
            {showAddCategory && (
              <form
                onSubmit={handleSubmitCategory}
                className="p-4 rounded-xl bg-[#F4F6F8] border border-slate-200 space-y-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">
                    {editingCategoryId ? 'Sửa danh mục' : 'Tạo danh mục mới'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCategory(false);
                      setEditingCategoryId(null);
                    }}
                    className="text-slate-400 hover:text-slate-700"
                    aria-label="Đóng biểu mẫu danh mục"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tên danh mục
                  </label>
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.CATEGORY_NAME_MAX}
                    value={catNameInput}
                    onChange={(e) => setCatNameInput(e.target.value)}
                    placeholder="VD: Màn hình, Pin, Ép kính..."
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Màu nhận diện khối giá
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {CATEGORY_COLORS.map((colorKey) => {
                      const theme = CATEGORY_COLOR_MAP[colorKey];
                      const active = catColorInput === colorKey;
                      return (
                        <button
                          key={colorKey}
                          type="button"
                          onClick={() => setCatColorInput(colorKey)}
                          className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                            active
                              ? `${theme.badgeBg} ${theme.badgeText} border-current`
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`w-2.5 h-2.5 rounded-xs ${theme.swatch}`} />
                          {theme.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Thứ tự hiển thị (số nhỏ lên trước)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={catOrderInput}
                    onChange={(e) => setCatOrderInput(Number(e.target.value) || 0)}
                    className="w-28 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCategory(false);
                      setEditingCategoryId(null);
                    }}
                    className="min-h-[40px] px-3.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingCategory}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingCategory ? 'Đang lưu...' : editingCategoryId ? 'Cập nhật' : 'Tạo danh mục'}
                  </button>
                </div>
              </form>
            )}

            {/* Category List */}
            {categories.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                Chưa có danh mục nào. Hãy bấm <strong>Thêm mới</strong> hoặc khởi tạo bảng giá mẫu ở trên.
              </div>
            ) : (
              <div className="space-y-2">
                {categories.map((cat) => {
                  const theme = getCategoryTheme(cat.color);
                  const CatIcon = getCategoryIcon(cat.name);
                  const isSelected = cat.id === selectedCategoryId;
                  const isConfirmingDelete = confirmDeleteId === cat.id;

                  return (
                    <div
                      key={cat.id}
                      className={`rounded-xl border border-l-4 ${theme.borderLeft} transition-colors ${
                        isSelected
                          ? 'bg-blue-50/55 border-blue-300'
                          : 'bg-white border-slate-200/85 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 p-2.5">
                        <button
                          type="button"
                          onClick={() => handleSelectCategory(cat)}
                          className="flex-1 flex items-center gap-2.5 min-h-[40px] text-left min-w-0"
                        >
                          <span
                            className={`w-8 h-8 rounded-lg ${theme.iconBg} ${theme.iconText} flex items-center justify-center shrink-0`}
                            aria-hidden="true"
                          >
                            <CatIcon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">
                              {cat.name}
                            </div>
                            <div className="text-xs text-slate-500 tabular-nums">
                              {cat.itemCount} dòng máy
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditCategory(cat)}
                            aria-label={`Sửa danh mục ${cat.name}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteId(isConfirmingDelete ? null : cat.id)
                            }
                            aria-label={`Xóa danh mục ${cat.name}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {isConfirmingDelete && (
                        <div className="px-3 pb-3 pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2 bg-rose-50/60 rounded-b-xl">
                          <span className="text-xs font-medium text-rose-800">
                            Xóa "{cat.name}" và toàn bộ giá?
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              disabled={deletingCategory}
                              onClick={() => handleDeleteCategory(cat.id)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
                            >
                              {deletingCategory ? 'Đang xóa...' : 'Xác nhận xóa'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* RIGHT COLUMN: Smart Text Price Editor & Live Preview */}
          <section className="lg:col-span-8 space-y-4">
            {!selectedCategory || !selectedTheme || !SelectedIcon ? (
              <div className="bg-white rounded-[12px] border border-slate-200 p-8 text-center">
                <p className="text-sm text-slate-600">
                  Hãy chọn hoặc tạo một danh mục dịch vụ bên trái để dán và cập nhật bảng giá.
                </p>
              </div>
            ) : (
              <>
                {/* Editor Card */}
                <div className="bg-white rounded-[12px] border border-slate-200 p-4 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-bold ${selectedTheme.badgeBg} ${selectedTheme.badgeText}`}
                        >
                          <SelectedIcon className="w-3.5 h-3.5" />
                          {selectedCategory.name}
                        </span>
                        {hasUnsavedChanges && (
                          <span className="text-xs font-semibold text-amber-700">
                            · Có thay đổi chưa lưu
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 mt-1">
                        Dán bảng giá dạng văn bản thô
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleNormalizeNow}
                        className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap active:scale-[0.98] ${
                          normalizationPreview.changedLinesCount > 0
                            ? 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Wand2 className="w-4 h-4" />
                        <span>Chuẩn hóa tên máy</span>
                        {normalizationPreview.changedLinesCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-bold tabular-nums leading-none">
                            {normalizationPreview.changedLinesCount}
                          </span>
                        )}
                      </button>

                      {hasUnsavedChanges && (
                        <button
                          type="button"
                          onClick={() => setDraftText(selectedCategory.rawText)}
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition-colors whitespace-nowrap"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Hoàn tác
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingPrices}
                        onClick={handleSavePrices}
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap active:scale-[0.98]"
                      >
                        <Save className="w-4 h-4" />
                        {savingPrices ? 'Đang lưu...' : 'Lưu & Cập nhật'}
                      </button>
                    </div>
                  </div>

                  {/* Format Hint & Auto-normalize Toggle */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 bg-[#F4F6F8] rounded-xl px-3.5 py-2.5 border border-slate-200/70">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={autoNormalizeOnSave}
                        onChange={(e) => setAutoNormalizeOnSave(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>
                        Tự động chuẩn hóa tên iPhone (vd: <strong className="text-slate-900">12pm → iPhone 12 Pro Max</strong>, giữ nguyên hãng khác)
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={pasteSampleSnippet}
                      className="text-blue-700 hover:text-blue-800 font-semibold underline underline-offset-2 whitespace-nowrap self-start sm:self-auto"
                    >
                      Chèn đoạn mẫu
                    </button>
                  </div>

                  {/* Large Raw Textarea with onPaste plain-text sanitizer */}
                  <div>
                    <textarea
                      ref={textareaRef}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      onPaste={handlePlainTextPaste}
                      maxLength={VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX}
                      rows={13}
                      spellCheck={false}
                      placeholder={`Dòng iPhone 6 / 7 / 8:\n• iPhone 6 / 6s: 370k – 530k\n• iPhone 6 Plus: 450k – 850k\n\nDòng iPhone 12 Series:\n• iPhone 12 / 12 Pro: 850k – 1.400k – 1.550k – 2.500k\n• iPhone 12 Pro Max: 950k – 1.650k – 2.100k – 3.900k`}
                      className="w-full rounded-xl border border-slate-300 bg-white p-4 text-sm leading-relaxed tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                      <span>
                        Nhận diện: <strong className="text-slate-900">{parseResult.items.length}</strong> model
                        {parseResult.groups.length > 0 && ` · ${parseResult.groups.length} nhóm`}
                      </span>
                      <span>
                        {draftText.length.toLocaleString('vi-VN')} /{' '}
                        {VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX.toLocaleString('vi-VN')} ký tự
                      </span>
                    </div>
                  </div>
                </div>

                {/* Live Smart Parser Preview Panel (mirrors the homepage CategoryPriceBlock style) */}
                <div
                  className={`bg-white rounded-[12px] border border-slate-200 border-l-4 ${selectedTheme.borderLeft} overflow-hidden`}
                >
                  <div
                    className={`px-4 py-3 ${selectedTheme.headerBg} border-b ${selectedTheme.headerBorder} flex flex-wrap items-center justify-between gap-2`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-7 h-7 rounded-lg ${selectedTheme.iconBg} ${selectedTheme.iconText} flex items-center justify-center shrink-0`}
                      >
                        <Eye className="w-4 h-4" />
                      </span>
                      <h3 className={`text-sm sm:text-base font-extrabold ${selectedTheme.headerText}`}>
                        Xem trước: {selectedCategory.name}
                      </h3>
                    </div>
                    <div className={`text-xs sm:text-sm font-bold tabular-nums ${selectedTheme.headerText}`}>
                      Đã nhận diện {parseResult.items.length} model máy
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    {/* Live Normalizer Changes Preview */}
                    {normalizationPreview.changedLinesCount > 0 && (
                      <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/90 p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                            <Wand2 className="w-4 h-4 text-indigo-600 shrink-0" />
                            <span>
                              Gợi ý chuẩn hóa {normalizationPreview.changedLinesCount} dòng{' '}
                              {autoNormalizeOnSave
                                ? '(sẽ tự áp dụng khi Lưu)'
                                : '(bấm "Chuẩn hóa tên máy" để áp dụng)'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleNormalizeNow}
                            className="text-xs font-bold text-indigo-700 hover:text-indigo-900 underline underline-offset-2"
                          >
                            Áp dụng ngay vào ô nhập
                          </button>
                        </div>
                        <ul className="space-y-1 text-xs text-indigo-900/90">
                          {normalizationPreview.changes.slice(0, 6).map((ch) => (
                            <li key={ch.lineNumber} className="tabular-nums truncate">
                              <span className="text-indigo-500 font-semibold">
                                Dòng {ch.lineNumber}:
                              </span>{' '}
                              <span className="line-through opacity-70">{ch.before}</span>{' '}
                              <span aria-hidden="true">→</span>{' '}
                              <strong className="text-indigo-950">{ch.after}</strong>
                            </li>
                          ))}
                          {normalizationPreview.changes.length > 6 && (
                            <li className="text-indigo-700">
                              ...và {normalizationPreview.changes.length - 6} dòng khác.
                            </li>
                          )}
                        </ul>
                      </div>
                    )}

                    {/* Skipped lines warning */}
                    {parseResult.skipped.length > 0 && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          Bỏ qua {parseResult.skipped.length} dòng chưa đúng định dạng:
                        </div>
                        <ul className="space-y-1 text-xs text-amber-800">
                          {parseResult.skipped.slice(0, 8).map((skip) => (
                            <li key={skip.lineNumber} className="tabular-nums">
                              <strong>Dòng {skip.lineNumber}:</strong> "{skip.content}" —{' '}
                              <span>{skip.reason}</span>
                            </li>
                          ))}
                          {parseResult.skipped.length > 8 && (
                            <li className="text-amber-700">
                              ...và {parseResult.skipped.length - 8} dòng khác.
                            </li>
                          )}
                        </ul>
                      </div>
                    )}

                    {parseResult.items.length === 0 ? (
                      <div className="py-8 text-center text-sm text-slate-500">
                        Chưa nhận diện được dòng giá nào. Hãy dán danh sách theo định dạng{' '}
                        <strong className="text-slate-700">Tên máy: Giá 1 – Giá 2</strong> ở ô trên.
                      </div>
                    ) : (
                      <div className="max-h-[420px] overflow-y-auto divide-y divide-gray-100 -mx-1 px-1">
                        {parseResult.items.map((row, idx) => (
                          <div
                            key={`${row.lineNumber}-${idx}`}
                            className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              {row.groupName && (
                                <div className="text-[11px] font-semibold text-slate-400 truncate">
                                  {row.groupName}
                                </div>
                              )}
                              <div className="text-sm font-bold text-slate-900">
                                {row.modelName}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {row.prices.map((price, pIdx) => (
                                <span
                                  key={`${price}-${pIdx}`}
                                  className={`px-2.5 py-0.5 rounded-full border text-xs font-bold tabular-nums ${selectedTheme.priceTagBg} ${selectedTheme.priceTagBorder} ${selectedTheme.priceTagText}`}
                                >
                                  {price}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
          </div>
        )}
        </SlideTransition>
      </main>
    </div>
  );
};
