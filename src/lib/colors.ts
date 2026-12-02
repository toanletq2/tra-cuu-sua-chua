import {
  BatteryCharging,
  Camera,
  Layers,
  LucideIcon,
  PlugZap,
  Shield,
  Smartphone,
  Volume2,
  Wrench,
} from 'lucide-react';
import { CategoryColor } from '../types';
import { normalizeText } from './parser';

export interface CategoryColorTheme {
  label: string;
  badgeBg: string;
  badgeText: string;
  swatch: string;
  tabActiveBg: string;
  tabActiveText: string;
  ring: string;
  borderLeft: string;
  headerBg: string;
  headerBorder: string;
  headerText: string;
  iconBg: string;
  iconText: string;
  priceTagBg: string;
  priceTagBorder: string;
  priceTagText: string;
  priceTagHover: string;
}

export const CATEGORY_COLOR_MAP: Record<CategoryColor, CategoryColorTheme> = {
  blue: {
    label: 'Xanh dương',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    swatch: 'bg-blue-600',
    tabActiveBg: 'bg-blue-600',
    tabActiveText: 'text-white',
    ring: 'ring-blue-500',
    borderLeft: 'border-l-blue-600',
    headerBg: 'bg-blue-50/85',
    headerBorder: 'border-blue-100',
    headerText: 'text-blue-900',
    iconBg: 'bg-blue-600',
    iconText: 'text-white',
    priceTagBg: 'bg-blue-50/80',
    priceTagBorder: 'border-blue-200/80',
    priceTagText: 'text-blue-800',
    priceTagHover: 'hover:bg-blue-100 hover:border-blue-300',
  },
  emerald: {
    label: 'Xanh lá',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    swatch: 'bg-emerald-600',
    tabActiveBg: 'bg-emerald-600',
    tabActiveText: 'text-white',
    ring: 'ring-emerald-500',
    borderLeft: 'border-l-emerald-600',
    headerBg: 'bg-emerald-50/85',
    headerBorder: 'border-emerald-100',
    headerText: 'text-emerald-900',
    iconBg: 'bg-emerald-600',
    iconText: 'text-white',
    priceTagBg: 'bg-emerald-50/80',
    priceTagBorder: 'border-emerald-200/80',
    priceTagText: 'text-emerald-800',
    priceTagHover: 'hover:bg-emerald-100 hover:border-emerald-300',
  },
  amber: {
    label: 'Cam',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-800',
    swatch: 'bg-amber-500',
    tabActiveBg: 'bg-amber-600',
    tabActiveText: 'text-white',
    ring: 'ring-amber-500',
    borderLeft: 'border-l-amber-500',
    headerBg: 'bg-amber-50/90',
    headerBorder: 'border-amber-100',
    headerText: 'text-amber-950',
    iconBg: 'bg-amber-500',
    iconText: 'text-white',
    priceTagBg: 'bg-amber-50/80',
    priceTagBorder: 'border-amber-200/80',
    priceTagText: 'text-amber-900',
    priceTagHover: 'hover:bg-amber-100 hover:border-amber-300',
  },
  violet: {
    label: 'Tím',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-700',
    swatch: 'bg-violet-600',
    tabActiveBg: 'bg-violet-600',
    tabActiveText: 'text-white',
    ring: 'ring-violet-500',
    borderLeft: 'border-l-violet-600',
    headerBg: 'bg-violet-50/85',
    headerBorder: 'border-violet-100',
    headerText: 'text-violet-900',
    iconBg: 'bg-violet-600',
    iconText: 'text-white',
    priceTagBg: 'bg-violet-50/80',
    priceTagBorder: 'border-violet-200/80',
    priceTagText: 'text-violet-800',
    priceTagHover: 'hover:bg-violet-100 hover:border-violet-300',
  },
  cyan: {
    label: 'Xanh ngọc',
    badgeBg: 'bg-cyan-50',
    badgeText: 'text-cyan-800',
    swatch: 'bg-cyan-600',
    tabActiveBg: 'bg-cyan-600',
    tabActiveText: 'text-white',
    ring: 'ring-cyan-500',
    borderLeft: 'border-l-cyan-600',
    headerBg: 'bg-cyan-50/85',
    headerBorder: 'border-cyan-100',
    headerText: 'text-cyan-950',
    iconBg: 'bg-cyan-600',
    iconText: 'text-white',
    priceTagBg: 'bg-cyan-50/80',
    priceTagBorder: 'border-cyan-200/80',
    priceTagText: 'text-cyan-900',
    priceTagHover: 'hover:bg-cyan-100 hover:border-cyan-300',
  },
  rose: {
    label: 'Đỏ hồng',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    swatch: 'bg-rose-600',
    tabActiveBg: 'bg-rose-600',
    tabActiveText: 'text-white',
    ring: 'ring-rose-500',
    borderLeft: 'border-l-rose-600',
    headerBg: 'bg-rose-50/85',
    headerBorder: 'border-rose-100',
    headerText: 'text-rose-900',
    iconBg: 'bg-rose-600',
    iconText: 'text-white',
    priceTagBg: 'bg-rose-50/80',
    priceTagBorder: 'border-rose-200/80',
    priceTagText: 'text-rose-800',
    priceTagHover: 'hover:bg-rose-100 hover:border-rose-300',
  },
  slate: {
    label: 'Xám trung tính',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-700',
    swatch: 'bg-slate-600',
    tabActiveBg: 'bg-slate-800',
    tabActiveText: 'text-white',
    ring: 'ring-slate-500',
    borderLeft: 'border-l-slate-600',
    headerBg: 'bg-slate-100/90',
    headerBorder: 'border-slate-200/80',
    headerText: 'text-slate-900',
    iconBg: 'bg-slate-700',
    iconText: 'text-white',
    priceTagBg: 'bg-slate-100/90',
    priceTagBorder: 'border-slate-200',
    priceTagText: 'text-slate-800',
    priceTagHover: 'hover:bg-slate-200/80 hover:border-slate-300',
  },
};

export function getCategoryTheme(color: CategoryColor | string): CategoryColorTheme {
  if (color in CATEGORY_COLOR_MAP) {
    return CATEGORY_COLOR_MAP[color as CategoryColor];
  }
  return CATEGORY_COLOR_MAP.blue;
}

/**
 * Fixed icon mapping by service category name for instant visual recognition.
 */
export function getCategoryIcon(categoryName: string): LucideIcon {
  const norm = normalizeText(categoryName);
  if (norm.includes('man hinh') || norm.includes('man ') || norm === 'man') {
    return Smartphone;
  }
  if (norm.includes('pin')) {
    return BatteryCharging;
  }
  if (norm.includes('ep kinh') || norm.includes('kinh man') || norm.includes('mat kinh')) {
    return Layers;
  }
  if (norm.includes('sac') || norm.includes('chan sac') || norm.includes('cap sac')) {
    return PlugZap;
  }
  if (norm.includes('cam')) {
    return Camera;
  }
  if (norm.includes('loa') || norm.includes('mic') || norm.includes('am thanh')) {
    return Volume2;
  }
  if (norm.includes('lung') || norm.includes('vo') || norm.includes('suon')) {
    return Shield;
  }
  return Wrench;
}

/**
 * Exact 4px left-border color class per service category for Compact Horizontal Cards:
 * - Màn hình: #2563EB (blue)
 * - Pin Bison: #0284C7 (sky/cyan)
 * - Pin: #16A34A (green)
 * - Ép kính: #0D9488 (teal/emerald)
 * - Cụm sạc: #7C3AED (purple)
 * - Kính lưng: #334155 (dark slate)
 * - Camera: #D97706 (amber/orange)
 * - Loa / FaceID: #E11D48 (rose/crimson)
 */
export function getCompactCategoryBorderClass(
  categoryName: string,
  fallbackColor?: CategoryColor | string
): string {
  const norm = normalizeText(categoryName);
  if (norm.includes('man hinh') || norm.includes('man ') || norm === 'man') {
    return 'border-l-[#2563EB]';
  }
  if (norm.includes('bison')) {
    return 'border-l-[#0284C7]';
  }
  if (norm.includes('pin')) {
    return 'border-l-[#16A34A]';
  }
  if (norm.includes('ep kinh') || norm.includes('kinh man') || norm.includes('mat kinh')) {
    return 'border-l-[#0D9488]';
  }
  if (norm.includes('sac') || norm.includes('chan sac') || norm.includes('cap sac')) {
    return 'border-l-[#7C3AED]';
  }
  if (norm.includes('kinh lung') || norm.includes('lung') || norm.includes('vo') || norm.includes('suon')) {
    return 'border-l-[#334155]';
  }
  if (norm.includes('cam')) {
    return 'border-l-[#D97706]';
  }
  if (norm.includes('loa') || norm.includes('face') || norm.includes('mic') || norm.includes('am thanh')) {
    return 'border-l-[#E11D48]';
  }
  return getCategoryTheme(fallbackColor ?? 'blue').borderLeft;
}

/**
 * Exact high-contrast solid header background color per service category (tab IPHONE / Giá Lẻ):
 * - MÀN HÌNH: #2563EB (deep blue)
 * - PIN BISON / branded batteries (Pisen, Deji, EU, Ori, DLC...): #0284C7 (deep sky blue)
 * - PIN: #16A34A (deep green)
 * - ÉP KÍNH: #0D9488 (deep teal)
 * - CỤM SẠC: #7C3AED (deep purple)
 * - KÍNH LƯNG: #334155 (deep charcoal slate)
 * - CAMERA: #D97706 (deep amber/orange)
 * - LOA / FACEID / DỊCH VỤ KHÁC: #E11D48 (deep rose/crimson)
 */
export function getSolidCategoryHeaderBgClass(categoryName: string): string {
  const norm = normalizeText(categoryName);
  if (norm.includes('man hinh') || norm.includes('man ') || norm === 'man') {
    return 'bg-[#2563EB]';
  }
  if (
    norm.includes('bison') ||
    norm.includes('pisen') ||
    norm.includes('deji') ||
    norm.includes('vmas') ||
    norm.includes('eu') ||
    norm.includes('hang')
  ) {
    return 'bg-[#0284C7]';
  }
  if (norm.includes('pin')) {
    return 'bg-[#16A34A]';
  }
  if (norm.includes('ep kinh') || norm.includes('kinh man') || norm.includes('mat kinh')) {
    return 'bg-[#0D9488]';
  }
  if (norm.includes('sac') || norm.includes('chan sac') || norm.includes('cap sac')) {
    return 'bg-[#7C3AED]';
  }
  if (norm.includes('kinh lung') || norm.includes('lung') || norm.includes('vo') || norm.includes('suon')) {
    return 'bg-[#334155]';
  }
  if (norm.includes('cam')) {
    return 'bg-[#D97706]';
  }
  return 'bg-[#E11D48]';
}


