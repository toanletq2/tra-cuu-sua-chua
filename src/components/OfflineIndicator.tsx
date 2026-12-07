import React from 'react';
import { Database, RefreshCw, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export type SyncIssueType = 'quota' | 'offline' | null;

interface OfflineIndicatorProps {
  syncIssue?: SyncIssueType;
  retrying?: boolean;
  hasBottomNav?: boolean;
  onRetrySync?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  syncIssue = null,
  retrying = false,
  hasBottomNav = false,
  onRetrySync,
}) => {
  const isOnline = useOnlineStatus();
  const bottomPositionClass = hasBottomNav
    ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]'
    : 'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))]';

  if (!isOnline || syncIssue === 'offline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`fixed left-3 sm:left-5 ${bottomPositionClass} z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg max-w-[92vw]`}
      >
        <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Đang ngoại tuyến — hiển thị dữ liệu đã lưu tạm</span>
      </div>
    );
  }

  if (syncIssue === 'quota') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`fixed left-3 sm:left-5 ${bottomPositionClass} z-50 flex items-center gap-2.5 rounded-xl bg-amber-700/95 backdrop-blur-xs px-3.5 py-2 text-xs font-semibold text-white shadow-lg max-w-[92vw]`}
      >
        <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="leading-snug">
          Tạm hết lượt đọc máy chủ — đang tra cứu dữ liệu lưu trên máy
        </span>
        {onRetrySync && (
          <button
            type="button"
            disabled={retrying}
            onClick={onRetrySync}
            className="inline-flex items-center gap-1 rounded-lg bg-white/20 hover:bg-white/30 disabled:opacity-60 px-2 py-1 text-[11px] font-bold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3 h-3 shrink-0 ${retrying ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{retrying ? 'Đang thử...' : 'Thử lại'}</span>
          </button>
        )}
      </div>
    );
  }

  return null;
};
