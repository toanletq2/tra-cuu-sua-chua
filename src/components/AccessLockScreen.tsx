import React, { useState } from 'react';
import { signInWithPopup, signInWithRedirect, signOut, User } from 'firebase/auth';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  ShieldAlert,
} from 'lucide-react';
import { isIOSDevice, isStandaloneDisplayMode } from '../hooks/usePWAInstall';
import { auth, googleProvider } from '../lib/firebase';
import { sanitizeUniformText } from '../lib/parser';
import { PWAInstallButton } from './PWAInstallButton';

interface AccessLockScreenProps {
  shopName: string;
  currentUser: User | null;
  isAuthorizedAdmin: boolean;
  checkingAdmin: boolean;
  noticeMessage?: string | null;
  onSubmitPassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
}

export const AccessLockScreen: React.FC<AccessLockScreenProps> = ({
  shopName,
  currentUser,
  isAuthorizedAdmin,
  checkingAdmin,
  noticeMessage,
  onSubmitPassword,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [submittingGoogle, setSubmittingGoogle] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setGoogleError(null);

    if (!password.trim()) {
      setPasswordError('Mật khẩu không đúng');
      return;
    }

    setSubmittingPassword(true);
    try {
      const result = await onSubmitPassword(password);
      if (!result.ok) {
        setPasswordError(result.error || 'Mật khẩu không đúng');
      } else {
        setPassword('');
      }
    } finally {
      setSubmittingPassword(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSubmittingGoogle(true);
    setGoogleError(null);
    setPasswordError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        (isIOSDevice() && isStandaloneDisplayMode() && code !== 'auth/popup-closed-by-user')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setGoogleError(
            'Không thể mở trang đăng nhập Google trong chế độ App. Vui lòng thử lại.'
          );
          return;
        }
      }
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setGoogleError('Bạn đã đóng cửa sổ đăng nhập Google.');
      } else {
        setGoogleError('Không thể đăng nhập bằng Google. Vui lòng thử lại.');
      }
    } finally {
      setSubmittingGoogle(false);
    }
  };

  const handleSignOutUnauthorizedGoogle = async () => {
    setGoogleError(null);
    await signOut(auth);
  };

  const showUnauthorizedGoogleBox = Boolean(
    currentUser && !checkingAdmin && !isAuthorizedAdmin
  );

  return (
    <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[400px] bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-7">
        {/* Compact Header */}
        <div className="text-center mb-6">
          <img
            src="/apple-touch-icon.png"
            alt="Logo Tra Cứu Giá TQ"
            className="w-14 h-14 rounded-2xl shadow-sm mx-auto mb-3.5"
          />
          <h1 className="text-xl font-extrabold text-[#0F172A] tracking-tight">
            {sanitizeUniformText(shopName)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Nhập mật khẩu để vào tra cứu bảng giá
          </p>
        </div>

        {/* Revocation / Session Expiry Notice */}
        {noticeMessage && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs sm:text-[13px] flex items-start gap-2 leading-relaxed">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{noticeMessage}</span>
          </div>
        )}

        {/* Unauthorized Google Account Notice */}
        {showUnauthorizedGoogleBox && currentUser && (
          <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-[13px] space-y-2.5">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">
                Tài khoản <strong>{currentUser.email}</strong> không phải Admin chính của cửa hàng.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOutUnauthorizedGoogle}
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100/60 text-xs font-bold transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Đăng xuất Gmail này
            </button>
          </div>
        )}

        {/* Single Password Form (Auto-detects Nhân viên vs Admin phụ) */}
        <form onSubmit={handlePasswordSubmit} className="space-y-3" noValidate>
          <div>
            <label htmlFor="access-password-input" className="sr-only">
              Mật khẩu truy cập
            </label>
            <div className="relative">
              <Lock
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="access-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                enterKeyHint="go"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError(null);
                }}
                placeholder="Nhập mật khẩu..."
                className={`w-full min-h-[48px] pl-10 pr-11 rounded-xl border bg-[#F8FAFC] focus:bg-white text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                  passwordError
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
                    : 'border-slate-300 focus:border-[#1D4ED8] focus:ring-blue-500/20'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 transition-colors"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>

            {passwordError && (
              <p
                role="alert"
                className="mt-1.5 text-xs font-semibold text-rose-600 flex items-center gap-1"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{passwordError}</span>
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submittingPassword || submittingGoogle}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-[15px] font-bold shadow-xs transition-all active:scale-[0.99]"
          >
            {submittingPassword ? 'Đang kiểm tra...' : 'Vào tra cứu'}
          </button>
        </form>

        {/* Subtle Divider */}
        <div className="relative my-5">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <div className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-white px-3 text-slate-400 font-medium">hoặc</span>
          </div>
        </div>

        {/* Primary Admin Google / Gmail Sign-In */}
        <button
          type="button"
          disabled={submittingGoogle || checkingAdmin || submittingPassword}
          onClick={handleGoogleSignIn}
          className="w-full min-h-[46px] px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 hover:border-slate-400 disabled:opacity-60 text-slate-800 text-sm font-semibold transition-all flex items-center justify-center gap-2.5 active:scale-[0.99]"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.24-.92 2.29-1.96 2.99v2.48h3.17c1.86-1.71 2.93-4.23 2.93-7.21 0-.42-.04-.83-.23-1.24z"
            />
            <path
              fill="#34A853"
              d="M12.17 22c2.65 0 4.88-.88 6.51-2.38l-3.17-2.48c-.88.59-2.01.94-3.34.94-2.57 0-4.74-1.73-5.52-4.07H3.38v2.56C5 19.79 8.33 22 12.17 22z"
            />
            <path
              fill="#FBBC05"
              d="M6.65 14.01a5.88 5.88 0 0 1 0-3.78V7.67H3.38a9.87 9.87 0 0 0 0 8.9l3.27-2.56z"
            />
            <path
              fill="#EA4335"
              d="M12.17 6.16c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 3.21 14.82 2.24 12.17 2.24 8.33 2.24 5 4.45 3.38 7.67l3.27 2.56c.78-2.34 2.95-4.07 5.52-4.07z"
            />
          </svg>
          <span>
            {submittingGoogle || checkingAdmin
              ? 'Đang xác thực Gmail...'
              : 'Đăng nhập Admin chính (Gmail)'}
          </span>
        </button>

        {googleError && (
          <p
            role="alert"
            className="mt-2.5 text-xs font-medium text-rose-600 text-center"
          >
            {googleError}
          </p>
        )}

        {/* In-app PWA install prompt (automatically hides once opened as standalone App) */}
        <div className="mt-4 empty:hidden">
          <PWAInstallButton variant="lock" />
        </div>
      </div>
    </div>
  );
};
