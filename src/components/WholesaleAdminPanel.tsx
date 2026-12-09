import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Database,
  Eye,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Store,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  WHOLESALE_GRADE_META,
  WHOLESALE_LIMITS,
  WholesalePartType,
  WholesaleSupplier,
} from '../types';
import { formatFirestoreErrorMessage } from '../lib/firebase';
import { sanitizeUniformText } from '../lib/parser';
import {
  formatRelativeFreshness,
  normalizeWholesaleRawText,
  parseWholesaleRawTable,
} from '../lib/wholesaleParser';
import {
  createWholesaleSupplier,
  deleteWholesaleSupplierAndItems,
  saveWholesaleSupplierPriceSheet,
  seedDefaultWholesaleSuppliers,
  updateWholesaleSupplierMeta,
} from '../lib/wholesaleService';

interface WholesaleAdminPanelProps {
  suppliers: WholesaleSupplier[];
  onNotify: (msg: string) => void;
  onSuppliersMutated?: (
    updater: (prev: WholesaleSupplier[]) => WholesaleSupplier[]
  ) => void;
}

export const WholesaleAdminPanel: React.FC<WholesaleAdminPanelProps> = ({
  suppliers,
  onNotify,
  onSuppliersMutated,
}) => {
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const activePartTab: WholesalePartType = 'screen';
  const [screenDraft, setScreenDraft] = useState<string>('');
  const [autoNormalizeOnSave, setAutoNormalizeOnSave] = useState<boolean>(true);
  const [savingSheet, setSavingSheet] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Add / edit supplier inline form
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [supNameInput, setSupNameInput] = useState('');
  const [supNoteInput, setSupNoteInput] = useState('');
  const [supOrderInput, setSupOrderInput] = useState<number>(0);
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Inline delete confirmation (never window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingSupplier, setDeletingSupplier] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (suppliers.length === 0) {
      setSelectedSupplierId('');
      setScreenDraft('');
      return;
    }
    const exists = suppliers.some((s) => s.id === selectedSupplierId);
    if (!exists) {
      const first = suppliers[0];
      setSelectedSupplierId(first.id);
      setScreenDraft(first.rawText);
    }
  }, [suppliers, selectedSupplierId]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) || null,
    [suppliers, selectedSupplierId]
  );

  const handleSelectSupplier = (sup: WholesaleSupplier) => {
    setSelectedSupplierId(sup.id);
    setScreenDraft(sup.rawText);
    setActionError(null);
    setConfirmDeleteId(null);
  };

  const activeDraft = screenDraft;
  const setActiveDraft = (val: string) => {
    setScreenDraft(val);
  };

  const savedSourceForActiveTab = selectedSupplier ? selectedSupplier.rawText : '';

  const hasUnsavedChanges = selectedSupplier
    ? activeDraft !== savedSourceForActiveTab
    : false;

  const hasUnsavedScreen = hasUnsavedChanges;

  /**
   * Plain-text paste sanitizer:
   * Strictly reads text/plain from clipboard, strips rich Zalo/Notes/Word fonts & colors,
   * enforces uniform Be Vietnam Pro typography.
   */
  const handlePlainTextPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    const rawClipboard = e.clipboardData.getData('text/plain');
    if (!rawClipboard) return;

    const cleanPlainText = sanitizeUniformText(rawClipboard);
    const el = e.currentTarget;
    const start = el.selectionStart ?? activeDraft.length;
    const end = el.selectionEnd ?? activeDraft.length;

    const nextValue = (
      activeDraft.slice(0, start) +
      cleanPlainText +
      activeDraft.slice(end)
    ).slice(0, WHOLESALE_LIMITS.RAW_TEXT_MAX);

    setActiveDraft(nextValue);

    const nextCaret = Math.min(start + cleanPlainText.length, nextValue.length);
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = nextCaret;
        textareaRef.current.selectionEnd = nextCaret;
      }
    });
  };

  const normalizationPreview = useMemo(
    () => normalizeWholesaleRawText(activeDraft),
    [activeDraft]
  );

  const previewSourceText = autoNormalizeOnSave
    ? normalizationPreview.normalizedText
    : activeDraft;

  const parseResult = useMemo(
    () => parseWholesaleRawTable(previewSourceText, activePartTab),
    [previewSourceText, activePartTab]
  );

  const handleNormalizeNow = () => {
    if (normalizationPreview.changedLinesCount === 0) {
      onNotify('Tất cả tên máy đa hãng đã chuẩn hóa rồi');
      return;
    }
    setActiveDraft(normalizationPreview.normalizedText);
    onNotify(`Đã chuẩn hóa ${normalizationPreview.changedLinesCount} dòng tên máy`);
  };

  const handleSaveSheet = async () => {
    if (!selectedSupplier) return;
    setSavingSheet(true);
    setActionError(null);

    const finalText = autoNormalizeOnSave
      ? normalizationPreview.normalizedText
      : sanitizeUniformText(activeDraft);

    if (finalText !== activeDraft) {
      setActiveDraft(finalText);
    }

    try {
      const { savedCount, rawText: savedRawText } = await saveWholesaleSupplierPriceSheet(
        selectedSupplier.id,
        finalText
      );
      const now = new Date();
      onSuppliersMutated?.((prev) =>
        prev.map((s) =>
          s.id === selectedSupplier.id
            ? {
                ...s,
                rawText: savedRawText,
                itemCount: savedCount,
                screenUpdatedAt: now,
                updatedAt: now,
              }
            : s
        )
      );
      onNotify(
        `Đã lưu ${savedCount} dòng giá sỉ Màn hình cho "${selectedSupplier.name}"`
      );
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể lưu bảng giá nhà cung cấp.')
      );
    } finally {
      setSavingSheet(false);
    }
  };

  const handleSeedSamples = async () => {
    setSeeding(true);
    setActionError(null);
    try {
      await seedDefaultWholesaleSuppliers();
      onNotify('Đã khởi tạo 3 nhà cung cấp mẫu (đầy đủ bảng giá Màn hình)');
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể khởi tạo dữ liệu mẫu.')
      );
    } finally {
      setSeeding(false);
    }
  };

  const openAddSupplier = () => {
    setEditingSupplierId(null);
    setSupNameInput('');
    setSupNoteInput('');
    setSupOrderInput(suppliers.length);
    setShowSupplierForm(true);
    setActionError(null);
  };

  const openEditSupplier = (sup: WholesaleSupplier) => {
    setEditingSupplierId(sup.id);
    setSupNameInput(sup.name);
    setSupNoteInput(sup.note);
    setSupOrderInput(sup.sortOrder);
    setShowSupplierForm(true);
    setActionError(null);
  };

  const handleSubmitSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supNameInput.trim()) {
      setActionError('Vui lòng nhập tên nhà cung cấp.');
      return;
    }
    setSavingSupplier(true);
    setActionError(null);
    try {
      if (editingSupplierId) {
        const cleanName = sanitizeUniformText(supNameInput).trim();
        const cleanNote = sanitizeUniformText(supNoteInput).trim();
        const cleanOrder = Math.max(0, Math.min(999, Math.floor(supOrderInput)));
        await updateWholesaleSupplierMeta(editingSupplierId, {
          name: supNameInput,
          note: supNoteInput,
          sortOrder: supOrderInput,
        });
        const now = new Date();
        onSuppliersMutated?.((prev) =>
          prev
            .map((s) =>
              s.id === editingSupplierId
                ? {
                    ...s,
                    name: cleanName,
                    note: cleanNote,
                    sortOrder: cleanOrder,
                    updatedAt: now,
                  }
                : s
            )
            .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))
        );
        onNotify(`Đã cập nhật nhà cung cấp "${cleanName}"`);
      } else {
        const cleanName = sanitizeUniformText(supNameInput).trim();
        const cleanNote = sanitizeUniformText(supNoteInput).trim();
        const cleanOrder = Math.max(0, Math.min(999, Math.floor(supOrderInput)));
        const newId = await createWholesaleSupplier({
          name: supNameInput,
          note: supNoteInput,
          sortOrder: supOrderInput,
        });
        const now = new Date();
        onSuppliersMutated?.((prev) =>
          [
            ...prev,
            {
              id: newId,
              name: cleanName,
              note: cleanNote,
              sortOrder: cleanOrder,
              rawText: '',
              itemCount: 0,
              batteryRawText: '',
              batteryItemCount: 0,
              screenUpdatedAt: now,
              batteryUpdatedAt: null,
              createdAt: now,
              updatedAt: now,
            },
          ].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'))
        );
        setSelectedSupplierId(newId);
        setScreenDraft('');
        onNotify(`Đã thêm nhà cung cấp "${cleanName}"`);
      }
      setShowSupplierForm(false);
      setEditingSupplierId(null);
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể lưu nhà cung cấp.')
      );
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleDeleteSupplier = async (supplierId: string) => {
    setDeletingSupplier(true);
    setActionError(null);
    try {
      await deleteWholesaleSupplierAndItems(supplierId);
      onSuppliersMutated?.((prev) => prev.filter((s) => s.id !== supplierId));
      setConfirmDeleteId(null);
      onNotify('Đã xóa nhà cung cấp và toàn bộ bảng giá nhập liên quan');
    } catch (err) {
      setActionError(
        formatFirestoreErrorMessage(err, 'Không thể xóa nhà cung cấp.')
      );
    } finally {
      setDeletingSupplier(false);
    }
  };

  const pasteSampleSnippet = () => {
    const sample = `iPhone:
ip 12pm: 350k JK - 850k GX - 1400k Zin
ip 13pm: 450k JK - 1050k GX - 2600k Zin bóc máy

Samsung:
ss a50/a50s/a30s: 220 (qx) - 550 (ic) - 980 zin khung
ss s22 ultra: 3200k zin hãng

Oppo & Realme:
op a15 / rm c11 2021: 165k LK - 240k zin
rmn11: 260 qx, 590 ic, 1050 zin
vv y20/y20s: 175k incell - 260k zin`;

    setActiveDraft(activeDraft.trim() ? `${activeDraft.trim()}\n\n${sample}` : sample);
  };

  return (
    <div className="space-y-4">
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

      {/* First-time Sample Seed Banner for Wholesale */}
      {suppliers.length === 0 && (
        <section className="bg-emerald-50/75 rounded-[12px] border border-emerald-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Chưa có nhà cung cấp giá sỉ nào
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Bạn có thể khởi tạo nhanh 3 nhà cung cấp mẫu (<strong>LK Hùng Phong</strong>,{' '}
              <strong>NCC A Khải</strong>, <strong>LK Lê Tín</strong>) đầy đủ bảng giá Màn hình để dùng thử ngay.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedSamples}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Đang khởi tạo...' : 'Khởi tạo 3 NCC mẫu'}
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Suppliers List */}
        <aside className="lg:col-span-4 bg-white rounded-[12px] border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Nhà cung cấp (NCC)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Chọn NCC để dán bảng giá Màn hình
              </p>
            </div>
            <button
              type="button"
              onClick={openAddSupplier}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Thêm NCC
            </button>
          </div>

          {/* Inline Add / Edit Supplier Form */}
          {showSupplierForm && (
            <form
              onSubmit={handleSubmitSupplier}
              className="p-4 rounded-xl bg-[#F4F6F8] border border-slate-200 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  {editingSupplierId ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp mới'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowSupplierForm(false);
                    setEditingSupplierId(null);
                  }}
                  className="text-slate-400 hover:text-slate-700"
                  aria-label="Đóng biểu mẫu nhà cung cấp"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tên nhà cung cấp
                </label>
                <input
                  type="text"
                  maxLength={WHOLESALE_LIMITS.SUPPLIER_NAME_MAX}
                  value={supNameInput}
                  onChange={(e) => setSupNameInput(e.target.value)}
                  placeholder="VD: LK Hùng Phong, NCC A Khải..."
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ghi chú / SĐT Zalo (tuỳ chọn)
                </label>
                <input
                  type="text"
                  maxLength={WHOLESALE_LIMITS.SUPPLIER_NOTE_MAX}
                  value={supNoteInput}
                  onChange={(e) => setSupNoteInput(e.target.value)}
                  placeholder="VD: Ship nhanh Q10 · 0909..."
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Thứ tự hiển thị
                </label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={supOrderInput}
                  onChange={(e) => setSupOrderInput(Number(e.target.value) || 0)}
                  className="w-24 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowSupplierForm(false);
                    setEditingSupplierId(null);
                  }}
                  className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingSupplier}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingSupplier
                    ? 'Đang lưu...'
                    : editingSupplierId
                      ? 'Cập nhật'
                      : 'Tạo NCC'}
                </button>
              </div>
            </form>
          )}

          {/* Supplier Cards */}
          {suppliers.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500">
              Bấm <strong>Thêm NCC</strong> hoặc khởi tạo 3 NCC mẫu ở trên để bắt đầu.
            </div>
          ) : (
            <div className="space-y-2">
              {suppliers.map((sup) => {
                const isSelected = sup.id === selectedSupplierId;
                const isConfirming = confirmDeleteId === sup.id;
                const freshness = formatRelativeFreshness(sup.updatedAt);

                return (
                  <div
                    key={sup.id}
                    className={`rounded-xl border border-l-4 border-l-emerald-600 transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/55 border-emerald-300'
                        : 'bg-white border-slate-200/85 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 p-2.5">
                      <button
                        type="button"
                        onClick={() => handleSelectSupplier(sup)}
                        className="flex-1 flex items-center gap-2.5 min-h-[40px] text-left min-w-0"
                      >
                        <span
                          className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <Store className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {sanitizeUniformText(sup.name)}
                          </div>
                          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                            <span className="text-blue-700 font-semibold">
                              {sup.itemCount} màn
                            </span>
                            <span>·</span>
                            <span
                              className={`inline-flex items-center gap-0.5 ${
                                freshness.isStale ? 'text-amber-700 font-semibold' : ''
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              {freshness.text}
                            </span>
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditSupplier(sup)}
                          aria-label={`Sửa ${sup.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId(isConfirming ? null : sup.id)
                          }
                          aria-label={`Xóa ${sup.name}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="px-3 pb-3 pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2 bg-rose-50/60 rounded-b-xl">
                        <span className="text-xs font-medium text-rose-800">
                          Xóa "{sup.name}" và toàn bộ giá?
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
                            disabled={deletingSupplier}
                            onClick={() => handleDeleteSupplier(sup.id)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
                          >
                            {deletingSupplier ? 'Đang xóa...' : 'Xác nhận'}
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

        {/* RIGHT COLUMN: Supplier Independent Screen & Battery Editors + Live Preview */}
        <section className="lg:col-span-8 space-y-4">
          {!selectedSupplier ? (
            <div className="bg-white rounded-[12px] border border-slate-200 p-8 text-center">
              <p className="text-sm text-slate-600">
                Chọn hoặc thêm một nhà cung cấp bên trái để dán bảng giá sỉ Màn hình từ Zalo.
              </p>
            </div>
          ) : (
            <>
              {/* Screen Price Sheet Editor for Selected Supplier */}
              <div className="bg-white rounded-[12px] border border-slate-200 p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200">
                      <Store className="w-3.5 h-3.5" />
                      {sanitizeUniformText(selectedSupplier.name)}
                    </span>
                    {selectedSupplier.note && (
                      <span className="text-xs text-slate-500">
                        {selectedSupplier.note}
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200/80 text-blue-700 text-xs font-bold self-start sm:self-auto whitespace-nowrap">
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    <span>Bảng giá Màn hình · {selectedSupplier.itemCount} mã</span>
                    {hasUnsavedScreen && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-amber-500"
                        title="Có thay đổi chưa lưu"
                      />
                    )}
                  </span>
                </div>

                {/* Editor Heading & Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                      <span>Dán bảng giá sỉ Màn hình từ Zalo</span>
                      {hasUnsavedChanges && (
                        <span className="text-xs font-semibold text-amber-700">
                          · Chưa lưu
                        </span>
                      )}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tự động tách hãng, mã dùng chung qua dấu "/" và phân loại phôi LCD, OLED/IC, Màn Zin.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleNormalizeNow}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap active:scale-[0.98] ${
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
                        onClick={() => setActiveDraft(savedSourceForActiveTab)}
                        className="inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold whitespace-nowrap"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Hoàn tác
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={savingSheet}
                      onClick={handleSaveSheet}
                      className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 rounded-xl disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap active:scale-[0.98] bg-blue-600 hover:bg-blue-700"
                    >
                      <Save className="w-4 h-4" />
                      {savingSheet ? 'Đang lưu...' : 'Lưu bảng giá Màn hình'}
                    </button>
                  </div>
                </div>

                {/* Auto-normalize toggle + sample snippet */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600 bg-[#F4F6F8] rounded-xl px-3.5 py-2.5 border border-slate-200/70">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={autoNormalizeOnSave}
                      onChange={(e) => setAutoNormalizeOnSave(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>
                      Tự động chuẩn hóa tên máy đa hãng (vd:{' '}
                      <strong className="text-slate-900">
                        ip 12pm, ss a50/a50s, op a15 / rm c11, rmn11
                      </strong>
                      )
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={pasteSampleSnippet}
                    className="font-semibold underline underline-offset-2 whitespace-nowrap self-start sm:self-auto text-blue-700 hover:text-blue-800"
                  >
                    Chèn đoạn mẫu Màn hình
                  </button>
                </div>

                {/* Dedicated Raw Textarea with onPaste Plain-Text Sanitizer */}
                <div>
                  <textarea
                    ref={textareaRef}
                    value={activeDraft}
                    onChange={(e) => setActiveDraft(e.target.value)}
                    onPaste={handlePlainTextPaste}
                    maxLength={WHOLESALE_LIMITS.RAW_TEXT_MAX}
                    rows={12}
                    spellCheck={false}
                    placeholder={`ip 12pm: 350k JK - 850k GX - 1400k Zin\nss a50/a50s/a30s: 220 (qx) - 550 (ic) - 980 zin\nop a15 / rm c11 2021: 165k LK - 240k zin\nrmn11: 260 qx, 590 ic, 1050 zin`}
                    className="w-full rounded-xl border border-slate-300 bg-white p-4 text-sm leading-relaxed tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                    <span>
                      Nhận diện:{' '}
                      <strong className="text-slate-900">{parseResult.items.length}</strong>{' '}
                      mã Màn hình
                    </span>
                    <span>
                      {activeDraft.length.toLocaleString('vi-VN')} /{' '}
                      {WHOLESALE_LIMITS.RAW_TEXT_MAX.toLocaleString('vi-VN')} ký tự
                    </span>
                  </div>
                </div>
              </div>

              {/* Live Preview Card */}
              <div className="bg-white rounded-[12px] border border-slate-200 border-l-4 border-l-blue-600 overflow-hidden">
                <div className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 bg-blue-50/75 border-blue-200/80">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg text-white flex items-center justify-center shrink-0 bg-blue-600">
                      <Eye className="w-4 h-4" />
                    </span>
                    <h3 className="text-sm sm:text-base font-extrabold text-blue-950">
                      Xem trước tách hãng & phân loại Màn hình
                    </h3>
                  </div>
                  <span className="text-xs sm:text-sm font-bold tabular-nums text-blue-800">
                    {parseResult.items.length} mã hợp lệ
                  </span>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  {/* Normalizer Diff Suggestions */}
                  {normalizationPreview.changedLinesCount > 0 && (
                    <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/90 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                          <Wand2 className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span>
                            Chuẩn hóa tự động {normalizationPreview.changedLinesCount} dòng{' '}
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
                          Áp dụng ngay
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

                  {/* Skipped Line Warnings */}
                  {parseResult.skipped.length > 0 && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        Bỏ qua {parseResult.skipped.length} dòng chưa đúng định dạng:
                      </div>
                      <ul className="space-y-1 text-xs text-amber-800">
                        {parseResult.skipped.slice(0, 6).map((skip) => (
                          <li key={skip.lineNumber} className="tabular-nums">
                            <strong>Dòng {skip.lineNumber}:</strong> "{skip.content}" —{' '}
                            {skip.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Parsed Rows Preview */}
                  {parseResult.items.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500">
                      Chưa nhận diện được dòng giá Màn hình nào. Hãy dán theo dạng{' '}
                      <strong className="text-slate-700">
                        Tên máy: Giá 1 (Loại 1) - Giá 2 (Loại 2)
                      </strong>
                      .
                    </div>
                  ) : (
                    /* Screen Preview List */
                    <div className="max-h-[420px] overflow-y-auto divide-y divide-gray-100 -mx-1 px-1">
                      {parseResult.items.map((row, idx) => (
                        <div
                          key={`${row.lineNumber}-${idx}`}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center flex-wrap gap-1.5">
                              {row.brands.map((b) => (
                                <span
                                  key={b}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-bold"
                                >
                                  {b}
                                </span>
                              ))}
                              <span className="text-sm font-bold text-slate-900">
                                {row.displayModel}
                              </span>
                            </div>
                            {row.sharedModels.length > 1 && (
                              <div className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                <Layers className="w-3 h-3 shrink-0" />
                                <span>Dùng chung: {row.sharedModels.join(' · ')}</span>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {row.entries.map((entry, eIdx) => {
                              const meta = WHOLESALE_GRADE_META[entry.grade];
                              return (
                                <span
                                  key={`${entry.displayPrice}-${eIdx}`}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-bold tabular-nums ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`}
                                  title={meta.title}
                                >
                                  <span>{entry.displayPrice}</span>
                                  <span className="opacity-75 font-semibold text-[11px]">
                                    {entry.label}
                                  </span>
                                </span>
                              );
                            })}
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
  );
};
