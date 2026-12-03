import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'lock' | 'footer';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'footer',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Automatically hide once opened in standalone PWA mode
  if (isInstalled) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const buttonClasses =
    variant === 'lock'
      ? 'w-full min-h-[42px] px-3.5 rounded-xl bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] text-[#1D4ED8] text-xs sm:text-[13px] font-bold transition-colors flex items-center justify-center gap-2'
      : 'inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold transition-colors whitespace-nowrap shrink-0';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses}>
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {isInstallable ? 'Cài App vào điện thoại' : 'Cài thành App (ẩn thanh web)'}
        </span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-pwa-guide-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Solid Deep Blue Header */}
            <div className="bg-[#1D4ED8] px-4 py-3.5 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/apple-touch-icon.png"
                  alt="Icon Tra Cứu Giá"
                  className="w-9 h-9 rounded-xl shadow-xs shrink-0"
                />
                <div className="min-w-0">
                  <h3
                    id="ios-pwa-guide-title"
                    className="text-sm font-extrabold tracking-tight truncate"
                  >
                    Cài "Tra Cứu Giá" trên iPhone
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    Mở toàn màn hình, ẩn thanh địa chỉ Safari
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Đóng hướng dẫn"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-left">
              <ol className="space-y-2.5 text-[13px] text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Mở trang này bằng trình duyệt <strong>Safari</strong> trên iPhone.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Bấm nút <strong>Chia sẻ</strong>
                    <Share
                      className="w-3.5 h-3.5 text-[#1D4ED8] inline shrink-0"
                      aria-hidden="true"
                    />
                    ở thanh công cụ phía dưới màn hình.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Cuộn xuống chọn{' '}
                    <strong className="inline-flex items-center gap-1">
                      <PlusSquare
                        className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0"
                        aria-hidden="true"
                      />
                      Thêm vào MH chính
                    </strong>{' '}
                    rồi bấm <strong>Thêm</strong>.
                  </span>
                </li>
              </ol>

              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 leading-relaxed">
                Mẹo: Nếu trước đó bạn từng lưu biểu tượng cũ ra màn hình chính, hãy xóa icon cũ đi rồi thêm lại để cập nhật logo <strong>TQ</strong> và chế độ toàn màn hình.
              </p>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[42px] rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold transition-colors"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
