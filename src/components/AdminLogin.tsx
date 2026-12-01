import React, { useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Lock,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { auth, FIREBASE_PROJECT_ID, googleProvider } from '../lib/firebase';

interface AdminLoginProps {
  shopName: string;
  currentUser: User | null;
  isAuthorizedAdmin: boolean;
  checkingAdmin: boolean;
  onBackHome: () => void;
}

export const AdminLogin: React.FC<AdminLoginProps> = ({
  shopName,
  currentUser,
  isAuthorizedAdmin,
  checkingAdmin,
  onBackHome,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showEmailSetupTip, setShowEmailSetupTip] = useState(false);

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setShowEmailSetupTip(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Bạn đã đóng cửa sổ đăng nhập Google.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Trình duyệt đang chặn cửa sổ bật lên (popup). Vui lòng cho phép popup để đăng nhập.');
      } else {
        setErrorMsg('Không thể đăng nhập bằng Google. Vui lòng thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ email và mật khẩu quản trị.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setShowEmailSetupTip(false);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        setErrorMsg(
          'Phương thức Email/Mật khẩu chưa được bật trên Firebase Console. Bạn có thể đăng nhập ngay bằng nút Google ở trên hoặc bật Email/Password trong Firebase Console.'
        );
        setShowEmailSetupTip(true);
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        setErrorMsg('Email hoặc mật khẩu quản trị không đúng.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Thử đăng nhập quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.');
      } else {
        setErrorMsg('Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-700 hover:text-blue-700 transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Quay lại tra cứu giá
        </button>
        <span className="text-sm font-bold text-slate-900 truncate max-w-[180px]">
          {shopName}
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs">
          {currentUser && !checkingAdmin && !isAuthorizedAdmin ? (
            <div className="text-center">
              <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h1 className="text-xl font-bold text-slate-900 mb-2">
                Chưa có quyền quản trị
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-4">
                Tài khoản <strong className="text-slate-900">{currentUser.email}</strong>{' '}
                {currentUser.emailVerified
                  ? 'không nằm trong danh sách quản trị viên của cửa hàng.'
                  : 'chưa được xác minh email (email_verified).'}
              </p>
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Đăng xuất & đổi tài khoản
                </button>
                <button
                  type="button"
                  onClick={onBackHome}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition-colors"
                >
                  Về trang tra cứu
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mb-4">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Đăng nhập Quản trị
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Chỉ dành cho chủ cửa hàng hoặc nhân sự được cấp quyền cập nhật bảng giá.
                </p>
              </div>

              {errorMsg && (
                <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <div className="space-y-2">
                    <p>{errorMsg}</p>
                    {showEmailSetupTip && (
                      <p className="text-xs text-rose-700 leading-relaxed">
                        Cách bật Email/Mật khẩu: mở Firebase Console (project{' '}
                        <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span>) →{' '}
                        Authentication → Sign-in method → bật Email/Password và tạo tài khoản Admin tại tab Users.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Primary Google Admin Sign-in */}
              <button
                type="button"
                disabled={submitting || checkingAdmin}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[48px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2.5 active:scale-[0.99]"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.24-.92 2.29-1.96 2.99v2.48h3.17c1.86-1.71 2.93-4.23 2.93-7.21 0-.42-.04-.83-.23-1.24z"
                  />
                  <path
                    fill="currentColor"
                    d="M12.17 22c2.65 0 4.88-.88 6.51-2.38l-3.17-2.48c-.88.59-2.01.94-3.34.94-2.57 0-4.74-1.73-5.52-4.07H3.38v2.56C5 19.79 8.33 22 12.17 22z"
                  />
                  <path
                    fill="currentColor"
                    d="M6.65 14.01a5.88 5.88 0 0 1 0-3.78V7.67H3.38a9.87 9.87 0 0 0 0 8.9l3.27-2.56z"
                  />
                  <path
                    fill="currentColor"
                    d="M12.17 6.16c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 3.21 14.82 2.24 12.17 2.24 8.33 2.24 5 4.45 3.38 7.67l3.27 2.56c.78-2.34 2.95-4.07 5.52-4.07z"
                  />
                </svg>
                {submitting ? 'Đang xác thực...' : 'Đăng nhập bằng Google (Quản trị viên)'}
              </button>

              <div className="relative my-6">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-slate-500">
                    Hoặc đăng nhập bằng Email & Mật khẩu
                  </span>
                </div>
              </div>

              <form onSubmit={handleEmailSignIn} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="admin-email"
                    className="block text-sm font-semibold text-slate-700 mb-1.5"
                  >
                    Email quản trị
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@cuahang.vn"
                      className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="block text-sm font-semibold text-slate-700 mb-1.5"
                  >
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || checkingAdmin}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors active:scale-[0.99]"
                >
                  {submitting ? 'Đang đăng nhập...' : 'Đăng nhập bằng Email'}
                </button>
              </form>

              <p className="mt-5 text-xs text-slate-500 text-center">
                Hệ thống không hỗ trợ tự đăng ký tài khoản công khai để bảo vệ dữ liệu bảng giá.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
