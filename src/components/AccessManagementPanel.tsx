import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ACCESS_LIMITS,
  AccessSettingsConfig,
  StaffAccount,
  StaffPermissions,
  SubAdminAccount,
} from '../types';
import {
  createStaffAccountId,
  createSubAdminId,
  DEFAULT_SHARED_STAFF_PERMISSIONS,
  normalizeStaffPermissions,
  saveAccessSettings,
} from '../lib/accessService';
import { formatFirestoreErrorMessage } from '../lib/firebase';

interface AccessManagementPanelProps {
  accessSettings: AccessSettingsConfig;
  onNotify: (msg: string) => void;
}

const PERMISSION_PILLS: Array<{
  key: keyof StaffPermissions;
  label: string;
  shortLabel: string;
  activeClass: string;
  requiresAndroid?: boolean;
}> = [
  {
    key: 'canViewIphone',
    label: 'Xem Giá iPhone',
    shortLabel: 'Giá iPhone',
    activeClass: 'bg-[#EFF6FF] border-[#93C5FD] text-[#1D4ED8]',
  },
  {
    key: 'canViewAndroid',
    label: 'Xem Giá Android',
    shortLabel: 'Giá Android',
    activeClass: 'bg-[#ECFDF5] border-[#6EE7B7] text-[#047857]',
  },
  {
    key: 'canViewWholesaleCost',
    label: 'Xem giá gốc (vốn)',
    shortLabel: 'Giá gốc',
    activeClass: 'bg-amber-50 border-amber-300 text-amber-800',
    requiresAndroid: true,
  },
  {
    key: 'canViewSupplierName',
    label: 'Xem tên NCC',
    shortLabel: 'Tên NCC',
    activeClass: 'bg-violet-50 border-violet-300 text-violet-800',
    requiresAndroid: true,
  },
];

export const AccessManagementPanel: React.FC<AccessManagementPanelProps> = ({
  accessSettings,
  onNotify,
}) => {
  const [expanded, setExpanded] = useState(true);

  // Section 1: Shared Staff password (basic default view)
  const [showCurrentStaffPw, setShowCurrentStaffPw] = useState(true);
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [savingStaffPw, setSavingStaffPw] = useState(false);

  // Section 2: Named Staff Accounts with Granular Permissions
  const [staffName, setStaffName] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [showNewStaffAccountPw, setShowNewStaffAccountPw] = useState(false);
  const [newStaffPerms, setNewStaffPerms] = useState<StaffPermissions>(() => ({
    ...DEFAULT_SHARED_STAFF_PERMISSIONS,
  }));
  const [savingStaffAccount, setSavingStaffAccount] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editingStaffPw, setEditingStaffPw] = useState('');
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);

  // Section 3: Add Sub-Admin
  const [subName, setSubName] = useState('');
  const [subPassword, setSubPassword] = useState('');
  const [showNewSubPw, setShowNewSubPw] = useState(false);
  const [savingSubAdmin, setSavingSubAdmin] = useState(false);

  // Per-row visibility, inline password edit, and inline delete confirmation
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editingSubPw, setEditingSubPw] = useState('');
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const staffAccounts = accessSettings.staff_accounts ?? [];

  const toggleRevealRow = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyPermissionToggle = (
    current: StaffPermissions,
    key: keyof StaffPermissions
  ): StaffPermissions => {
    const nextValue = !current[key];
    const next: StaffPermissions = { ...current, [key]: nextValue };
    if (key === 'canViewAndroid' && !nextValue) {
      next.canViewWholesaleCost = false;
      next.canViewSupplierName = false;
    }
    return normalizeStaffPermissions(next);
  };

  const findPasswordCollision = (
    candidatePw: string,
    ignore?: { kind: 'shared' | 'staff' | 'sub'; id?: string }
  ): string | null => {
    if (ignore?.kind !== 'shared' && candidatePw === accessSettings.staff_password) {
      return 'Mật khẩu này đang trùng với mật khẩu Nhân viên chung.';
    }
    const collidedStaff = staffAccounts.find(
      (stf) => !(ignore?.kind === 'staff' && stf.id === ignore.id) && stf.password === candidatePw
    );
    if (collidedStaff) {
      return `Mật khẩu này đang trùng với nhân viên "${collidedStaff.name}".`;
    }
    const collidedSub = accessSettings.sub_admins.find(
      (sub) => !(ignore?.kind === 'sub' && sub.id === ignore.id) && sub.password === candidatePw
    );
    if (collidedSub) {
      return `Mật khẩu này đang trùng với Admin phụ "${collidedSub.name}".`;
    }
    return null;
  };

  // --- SECTION 1 HANDLER: SHARED STAFF PASSWORD ---
  const handleUpdateStaffPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = newStaffPassword.trim();

    if (
      trimmed.length < ACCESS_LIMITS.PASSWORD_MIN ||
      trimmed.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      setErrorMsg(
        `Mật khẩu Nhân viên phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
      return;
    }

    const collision = findPasswordCollision(trimmed, { kind: 'shared' });
    if (collision) {
      setErrorMsg(`${collision} Vui lòng chọn mật khẩu khác.`);
      return;
    }

    setSavingStaffPw(true);
    try {
      await saveAccessSettings({
        staff_password: trimmed,
        sub_admins: accessSettings.sub_admins,
        staff_accounts: staffAccounts,
      });
      setNewStaffPassword('');
      onNotify('Đã cập nhật mật khẩu Nhân viên chung');
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể cập nhật mật khẩu Nhân viên.')
      );
    } finally {
      setSavingStaffPw(false);
    }
  };

  // --- SECTION 2 HANDLERS: MULTI-STAFF ACCOUNTS WITH PERMISSIONS ---
  const handleAddStaffAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = staffName.trim().slice(0, ACCESS_LIMITS.STAFF_NAME_MAX);
    const cleanPw = staffPassword.trim();

    if (!cleanName) {
      setErrorMsg('Vui lòng nhập tên nhân viên.');
      return;
    }
    if (
      cleanPw.length < ACCESS_LIMITS.PASSWORD_MIN ||
      cleanPw.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      setErrorMsg(
        `Mật khẩu nhân viên phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
      return;
    }
    if (staffAccounts.length >= ACCESS_LIMITS.STAFF_ACCOUNTS_MAX) {
      setErrorMsg(`Đã đạt giới hạn tối đa ${ACCESS_LIMITS.STAFF_ACCOUNTS_MAX} tài khoản Nhân viên.`);
      return;
    }

    const collision = findPasswordCollision(cleanPw);
    if (collision) {
      setErrorMsg(collision);
      return;
    }

    const normalizedPerms = normalizeStaffPermissions(newStaffPerms);
    if (!normalizedPerms.canViewIphone && !normalizedPerms.canViewAndroid) {
      setErrorMsg('Vui lòng bật ít nhất 1 quyền xem bảng giá (iPhone hoặc Android).');
      return;
    }

    const nextStaffList: StaffAccount[] = [
      ...staffAccounts,
      {
        id: createStaffAccountId(),
        name: cleanName,
        password: cleanPw,
        permissions: normalizedPerms,
      },
    ];

    setSavingStaffAccount(true);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: accessSettings.sub_admins,
        staff_accounts: nextStaffList,
      });
      setStaffName('');
      setStaffPassword('');
      setNewStaffPerms({ ...DEFAULT_SHARED_STAFF_PERMISSIONS });
      onNotify(`Đã tạo tài khoản nhân viên "${cleanName}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể tạo tài khoản nhân viên.')
      );
    } finally {
      setSavingStaffAccount(false);
    }
  };

  const handleToggleStaffPermission = async (
    account: StaffAccount,
    permKey: keyof StaffPermissions
  ) => {
    setErrorMsg(null);
    const nextPerms = applyPermissionToggle(account.permissions, permKey);
    const nextStaffList = staffAccounts.map((item) =>
      item.id === account.id ? { ...item, permissions: nextPerms } : item
    );

    setRowBusyId(account.id);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: accessSettings.sub_admins,
        staff_accounts: nextStaffList,
      });
      onNotify(`Đã cập nhật quyền cho "${account.name}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể cập nhật phân quyền nhân viên.')
      );
    } finally {
      setRowBusyId(null);
    }
  };

  const startEditStaffPassword = (account: StaffAccount) => {
    setErrorMsg(null);
    setConfirmDeleteStaffId(null);
    setEditingStaffId(account.id);
    setEditingStaffPw(account.password);
  };

  const handleSaveStaffPassword = async (account: StaffAccount) => {
    setErrorMsg(null);
    const cleanPw = editingStaffPw.trim();
    if (
      cleanPw.length < ACCESS_LIMITS.PASSWORD_MIN ||
      cleanPw.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      setErrorMsg(
        `Mật khẩu mới phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
      return;
    }
    const collision = findPasswordCollision(cleanPw, { kind: 'staff', id: account.id });
    if (collision) {
      setErrorMsg(collision);
      return;
    }

    const nextStaffList = staffAccounts.map((item) =>
      item.id === account.id ? { ...item, password: cleanPw } : item
    );

    setRowBusyId(account.id);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: accessSettings.sub_admins,
        staff_accounts: nextStaffList,
      });
      setEditingStaffId(null);
      setEditingStaffPw('');
      onNotify(`Đã đổi mật khẩu cho nhân viên "${account.name}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể đổi mật khẩu nhân viên.')
      );
    } finally {
      setRowBusyId(null);
    }
  };

  const handleDeleteStaffAccount = async (account: StaffAccount) => {
    setErrorMsg(null);
    const nextStaffList = staffAccounts.filter((item) => item.id !== account.id);

    setRowBusyId(account.id);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: accessSettings.sub_admins,
        staff_accounts: nextStaffList,
      });
      setConfirmDeleteStaffId(null);
      if (editingStaffId === account.id) {
        setEditingStaffId(null);
      }
      onNotify(`Đã xóa tài khoản nhân viên "${account.name}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể xóa tài khoản nhân viên.')
      );
    } finally {
      setRowBusyId(null);
    }
  };

  // --- SECTION 3 HANDLERS: SUB-ADMINS ---
  const handleAddSubAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = subName.trim().slice(0, ACCESS_LIMITS.SUB_ADMIN_NAME_MAX);
    const cleanPw = subPassword.trim();

    if (!cleanName) {
      setErrorMsg('Vui lòng nhập tên gợi nhớ cho Admin phụ.');
      return;
    }
    if (
      cleanPw.length < ACCESS_LIMITS.PASSWORD_MIN ||
      cleanPw.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      setErrorMsg(
        `Mật khẩu Admin phụ phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
      return;
    }
    if (accessSettings.sub_admins.length >= ACCESS_LIMITS.SUB_ADMINS_MAX) {
      setErrorMsg(`Đã đạt giới hạn tối đa ${ACCESS_LIMITS.SUB_ADMINS_MAX} tài khoản Admin phụ.`);
      return;
    }
    const collision = findPasswordCollision(cleanPw);
    if (collision) {
      setErrorMsg(collision);
      return;
    }

    const nextList: SubAdminAccount[] = [
      ...accessSettings.sub_admins,
      {
        id: createSubAdminId(),
        name: cleanName,
        password: cleanPw,
      },
    ];

    setSavingSubAdmin(true);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: nextList,
        staff_accounts: staffAccounts,
      });
      setSubName('');
      setSubPassword('');
      onNotify(`Đã thêm Admin phụ "${cleanName}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể thêm tài khoản Admin phụ.')
      );
    } finally {
      setSavingSubAdmin(false);
    }
  };

  const startEditSubPassword = (sub: SubAdminAccount) => {
    setErrorMsg(null);
    setConfirmDeleteSubId(null);
    setEditingSubId(sub.id);
    setEditingSubPw(sub.password);
  };

  const handleSaveSubPassword = async (sub: SubAdminAccount) => {
    setErrorMsg(null);
    const cleanPw = editingSubPw.trim();

    if (
      cleanPw.length < ACCESS_LIMITS.PASSWORD_MIN ||
      cleanPw.length > ACCESS_LIMITS.PASSWORD_MAX
    ) {
      setErrorMsg(
        `Mật khẩu mới phải từ ${ACCESS_LIMITS.PASSWORD_MIN} đến ${ACCESS_LIMITS.PASSWORD_MAX} ký tự.`
      );
      return;
    }
    const collision = findPasswordCollision(cleanPw, { kind: 'sub', id: sub.id });
    if (collision) {
      setErrorMsg(collision);
      return;
    }

    const nextList = accessSettings.sub_admins.map((item) =>
      item.id === sub.id ? { ...item, password: cleanPw } : item
    );

    setRowBusyId(sub.id);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: nextList,
        staff_accounts: staffAccounts,
      });
      setEditingSubId(null);
      setEditingSubPw('');
      onNotify(`Đã đổi mật khẩu cho "${sub.name}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể đổi mật khẩu Admin phụ.')
      );
    } finally {
      setRowBusyId(null);
    }
  };

  const handleDeleteSubAdmin = async (sub: SubAdminAccount) => {
    setErrorMsg(null);
    const nextList = accessSettings.sub_admins.filter((item) => item.id !== sub.id);

    setRowBusyId(sub.id);
    try {
      await saveAccessSettings({
        staff_password: accessSettings.staff_password,
        sub_admins: nextList,
        staff_accounts: staffAccounts,
      });
      setConfirmDeleteSubId(null);
      if (editingSubId === sub.id) {
        setEditingSubId(null);
      }
      onNotify(`Đã xóa Admin phụ "${sub.name}"`);
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Không thể xóa tài khoản Admin phụ.')
      );
    } finally {
      setRowBusyId(null);
    }
  };

  return (
    <section
      aria-label="Quản lý Mật khẩu, Nhân viên và Admin phụ"
      className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs"
    >
      {/* Solid High-Contrast Header Bar */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-4 py-3 bg-[#0F172A] hover:bg-slate-800 text-white flex items-center justify-between gap-3 transition-colors text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4 text-white" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-[15px] font-bold tracking-wide text-white truncate">
              Phân quyền Nhân viên &amp; Admin phụ
            </h2>
            <p className="text-[11px] text-slate-300 truncate">
              Chỉ hiển thị với Admin chính (Gmail) · Đổi quyền hoặc mật khẩu có hiệu lực ngay
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/15 text-xs font-medium text-white tabular-nums">
            {staffAccounts.length} NV · {accessSettings.sub_admins.length} Admin phụ
          </span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-slate-300" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-300" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="p-4 sm:p-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start justify-between gap-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-rose-500 hover:text-rose-700"
                aria-label="Đóng lỗi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Mục 1 — Mật khẩu Nhân viên chung (mặc định cơ bản) */}
          <div className="rounded-xl border border-slate-200/90 bg-[#F8FAFC] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Mục 1 · Mật khẩu Nhân viên chung (cơ bản)
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mặc định xem Giá iPhone &amp; Giá Android · Ẩn giá gốc và hiển thị NCC 1 / NCC 2...
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-slate-500">Hiện tại:</span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-bold text-[#1D4ED8] tabular-nums">
                  <span>
                    {showCurrentStaffPw ? accessSettings.staff_password : '••••••'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCurrentStaffPw((v) => !v)}
                    aria-label={
                      showCurrentStaffPw
                        ? 'Ẩn mật khẩu nhân viên chung'
                        : 'Hiện mật khẩu nhân viên chung'
                    }
                    className="text-blue-500 hover:text-blue-700"
                  >
                    {showCurrentStaffPw ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </span>
                {!accessSettings.existsInDb && (
                  <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    Mặc định · Nên đổi
                  </span>
                )}
              </div>
            </div>

            <form
              onSubmit={handleUpdateStaffPassword}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              <input
                type="text"
                maxLength={ACCESS_LIMITS.PASSWORD_MAX}
                value={newStaffPassword}
                onChange={(e) => setNewStaffPassword(e.target.value)}
                placeholder="Nhập mật khẩu nhân viên chung mới (tối thiểu 3 ký tự)..."
                aria-label="Mật khẩu nhân viên chung mới"
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={savingStaffPw || !newStaffPassword.trim()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <Check className="w-4 h-4" />
                {savingStaffPw ? 'Đang lưu...' : 'Cập nhật MK chung'}
              </button>
            </form>
          </div>

          {/* Mục 2 — Tài khoản Nhân viên phân quyền riêng */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <SlidersHorizontal
                    className="w-4 h-4 text-[#1D4ED8] shrink-0"
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-bold text-slate-900">
                    Mục 2 · Tài khoản Nhân viên phân quyền riêng
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tạo mật khẩu riêng cho từng nhân viên và bật/tắt quyền xem Giá iPhone, Giá Android, Giá gốc, Tên NCC.
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                {staffAccounts.length}/{ACCESS_LIMITS.STAFF_ACCOUNTS_MAX} NV
              </span>
            </div>

            {/* Add Named Staff Form */}
            <form
              onSubmit={handleAddStaffAccount}
              className="bg-[#F8FAFC] p-3.5 rounded-xl border border-slate-200/80 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Tên nhân viên
                  </label>
                  <input
                    type="text"
                    maxLength={ACCESS_LIMITS.STAFF_NAME_MAX}
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="VD: Nam kỹ thuật, Lan bán hàng"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Mật khẩu riêng
                  </label>
                  <div className="relative">
                    <input
                      type={showNewStaffAccountPw ? 'text' : 'password'}
                      maxLength={ACCESS_LIMITS.PASSWORD_MAX}
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                      placeholder="Nhập mật khẩu riêng..."
                      className="w-full min-h-[40px] pl-3 pr-9 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewStaffAccountPw((v) => !v)}
                      aria-label={showNewStaffAccountPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                    >
                      {showNewStaffAccountPw ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-3 flex items-end">
                  <button
                    type="submit"
                    disabled={savingStaffAccount || !staffName.trim() || !staffPassword.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>{savingStaffAccount ? 'Đang thêm...' : 'Thêm nhân viên'}</span>
                  </button>
                </div>
              </div>

              {/* Permission Toggle Pills for New Staff */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-semibold text-slate-500">Quyền xem:</span>
                {PERMISSION_PILLS.map((pill) => {
                  const enabled = newStaffPerms[pill.key];
                  const disabled = Boolean(pill.requiresAndroid && !newStaffPerms.canViewAndroid);
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        setNewStaffPerms((prev) => applyPermissionToggle(prev, pill.key))
                      }
                      aria-pressed={enabled}
                      className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap ${
                        disabled
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                          : enabled
                            ? pill.activeClass
                            : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full flex items-center justify-center border ${
                          enabled && !disabled
                            ? 'bg-current border-current'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {enabled && !disabled && (
                          <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                        )}
                      </span>
                      <span>{pill.label}</span>
                    </button>
                  );
                })}
              </div>
            </form>

            {/* Staff Accounts List */}
            {staffAccounts.length === 0 ? (
              <div className="text-center py-5 px-3 rounded-xl border border-dashed border-slate-200 text-xs sm:text-sm text-slate-500 flex flex-col items-center gap-1.5">
                <UserPlus className="w-5 h-5 text-slate-400" aria-hidden="true" />
                <span>Chưa có tài khoản nhân viên riêng nào.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {staffAccounts.map((stf) => {
                  const isRevealed = revealedIds.has(stf.id);
                  const isEditing = editingStaffId === stf.id;
                  const isConfirmDelete = confirmDeleteStaffId === stf.id;
                  const isBusy = rowBusyId === stf.id;

                  return (
                    <div
                      key={stf.id}
                      className="px-3.5 py-3 bg-white space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-[#0F172A] truncate">
                            {stf.name}
                          </div>

                          {isEditing ? (
                            <div className="mt-1.5 flex items-center gap-1.5 max-w-xs">
                              <input
                                type="text"
                                maxLength={ACCESS_LIMITS.PASSWORD_MAX}
                                value={editingStaffPw}
                                onChange={(e) => setEditingStaffPw(e.target.value)}
                                placeholder="Mật khẩu mới..."
                                aria-label={`Mật khẩu mới cho ${stf.name}`}
                                className="flex-1 min-h-[34px] px-2.5 rounded-lg border border-blue-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveStaffPassword(stf)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap"
                              >
                                Lưu
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingStaffId(null);
                                  setEditingStaffPw('');
                                }}
                                className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                              <span>MK:</span>
                              <span className="font-mono font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                                {isRevealed ? stf.password : '••••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleRevealRow(stf.id)}
                                aria-label={
                                  isRevealed
                                    ? `Ẩn mật khẩu ${stf.name}`
                                    : `Hiện mật khẩu ${stf.name}`
                                }
                                className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                              >
                                {isRevealed ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isConfirmDelete ? (
                            <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                              <span className="text-xs font-semibold text-rose-700 whitespace-nowrap">
                                Xóa?
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteStaffAccount(stf)}
                                className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold"
                              >
                                {isBusy ? '...' : 'Xác nhận'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteStaffId(null)}
                                className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-600 text-xs font-semibold"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEditStaffPassword(stf)}
                                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:border-blue-300 hover:text-blue-700 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                Đổi MK
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingStaffId(null);
                                  setConfirmDeleteStaffId(stf.id);
                                }}
                                className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-rose-200 bg-rose-50/60 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Xóa</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Live One-Tap Granular Permission Pills */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {PERMISSION_PILLS.map((pill) => {
                          const enabled = stf.permissions[pill.key];
                          const disabled =
                            isBusy ||
                            Boolean(pill.requiresAndroid && !stf.permissions.canViewAndroid);
                          return (
                            <button
                              key={pill.key}
                              type="button"
                              disabled={disabled}
                              onClick={() => handleToggleStaffPermission(stf, pill.key)}
                              aria-pressed={enabled}
                              title={`Bấm để ${enabled ? 'tắt' : 'bật'} quyền ${pill.label}`}
                              className={`inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-full border text-[11px] font-bold transition-all whitespace-nowrap ${
                                disabled
                                  ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                                  : enabled
                                    ? pill.activeClass
                                    : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-600 hover:border-slate-300'
                              }`}
                            >
                              {enabled && !disabled ? (
                                <Check className="w-3 h-3 shrink-0 stroke-[2.75]" />
                              ) : (
                                <X className="w-3 h-3 shrink-0 opacity-60" />
                              )}
                              <span>{pill.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Mục 3 — Danh sách Admin phụ */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className="w-4 h-4 text-[#059669] shrink-0"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-bold text-slate-900">
                  Mục 3 · Danh sách Admin phụ (Sửa được bảng giá)
                </h3>
              </div>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {accessSettings.sub_admins.length}/{ACCESS_LIMITS.SUB_ADMINS_MAX} tài khoản
              </span>
            </div>

            {/* Compact Add Sub-Admin Form */}
            <form
              onSubmit={handleAddSubAdmin}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-[#F8FAFC] p-3 rounded-xl border border-slate-200/80"
            >
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tên gợi nhớ
                </label>
                <input
                  type="text"
                  maxLength={ACCESS_LIMITS.SUB_ADMIN_NAME_MAX}
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="VD: Quản lý 2, Kỹ thuật trưởng"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Mật khẩu riêng
                </label>
                <div className="relative">
                  <input
                    type={showNewSubPw ? 'text' : 'password'}
                    maxLength={ACCESS_LIMITS.PASSWORD_MAX}
                    value={subPassword}
                    onChange={(e) => setSubPassword(e.target.value)}
                    placeholder="Nhập mật khẩu riêng..."
                    className="w-full min-h-[40px] pl-3 pr-9 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewSubPw((v) => !v)}
                    aria-label={showNewSubPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                  >
                    {showNewSubPw ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={savingSubAdmin || !subName.trim() || !subPassword.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{savingSubAdmin ? 'Đang thêm...' : 'Thêm Admin phụ'}</span>
                </button>
              </div>
            </form>

            {/* Sub-Admin Accounts List */}
            {accessSettings.sub_admins.length === 0 ? (
              <div className="text-center py-5 px-3 rounded-xl border border-dashed border-slate-200 text-xs sm:text-sm text-slate-500 flex flex-col items-center gap-1.5">
                <UserPlus className="w-5 h-5 text-slate-400" aria-hidden="true" />
                <span>Chưa có tài khoản Admin phụ nào.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {accessSettings.sub_admins.map((sub) => {
                  const isRevealed = revealedIds.has(sub.id);
                  const isEditing = editingSubId === sub.id;
                  const isConfirmDelete = confirmDeleteSubId === sub.id;
                  const isBusy = rowBusyId === sub.id;

                  return (
                    <div
                      key={sub.id}
                      className="px-3.5 py-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-[#0F172A] truncate">
                          {sub.name}
                        </div>

                        {isEditing ? (
                          <div className="mt-1.5 flex items-center gap-1.5 max-w-xs">
                            <input
                              type="text"
                              maxLength={ACCESS_LIMITS.PASSWORD_MAX}
                              value={editingSubPw}
                              onChange={(e) => setEditingSubPw(e.target.value)}
                              placeholder="Mật khẩu mới..."
                              aria-label={`Mật khẩu mới cho ${sub.name}`}
                              className="flex-1 min-h-[34px] px-2.5 rounded-lg border border-blue-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSaveSubPassword(sub)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap"
                            >
                              Lưu
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingSubId(null);
                                setEditingSubPw('');
                              }}
                              className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                            <span>MK:</span>
                            <span className="font-mono font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                              {isRevealed ? sub.password : '••••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleRevealRow(sub.id)}
                              aria-label={
                                isRevealed
                                  ? `Ẩn mật khẩu ${sub.name}`
                                  : `Hiện mật khẩu ${sub.name}`
                              }
                              className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                            >
                              {isRevealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Actions: Đổi MK & Xóa (with inline confirmation) */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isConfirmDelete ? (
                          <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                            <span className="text-xs font-semibold text-rose-700 whitespace-nowrap">
                              Xóa?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteSubAdmin(sub)}
                              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold"
                            >
                              {isBusy ? '...' : 'Xác nhận'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteSubId(null)}
                              className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-600 text-xs font-semibold"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => startEditSubPassword(sub)}
                              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:border-blue-300 hover:text-blue-700 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
                            >
                              Đổi MK
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingSubId(null);
                                setConfirmDeleteSubId(sub.id);
                              }}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-rose-200 bg-rose-50/60 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Xóa</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
