import { CategoryColor } from '../types';

export interface CategoryColorTheme {
  label: string;
  badgeBg: string;
  badgeText: string;
  swatch: string;
  tabActiveBg: string;
  tabActiveText: string;
  ring: string;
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
  },
  emerald: {
    label: 'Xanh lá',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    swatch: 'bg-emerald-600',
    tabActiveBg: 'bg-emerald-600',
    tabActiveText: 'text-white',
    ring: 'ring-emerald-500',
  },
  amber: {
    label: 'Cam',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-800',
    swatch: 'bg-amber-500',
    tabActiveBg: 'bg-amber-600',
    tabActiveText: 'text-white',
    ring: 'ring-amber-500',
  },
  violet: {
    label: 'Tím',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-700',
    swatch: 'bg-violet-600',
    tabActiveBg: 'bg-violet-600',
    tabActiveText: 'text-white',
    ring: 'ring-violet-500',
  },
  cyan: {
    label: 'Xanh ngọc',
    badgeBg: 'bg-cyan-50',
    badgeText: 'text-cyan-800',
    swatch: 'bg-cyan-600',
    tabActiveBg: 'bg-cyan-600',
    tabActiveText: 'text-white',
    ring: 'ring-cyan-500',
  },
  rose: {
    label: 'Đỏ hồng',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    swatch: 'bg-rose-600',
    tabActiveBg: 'bg-rose-600',
    tabActiveText: 'text-white',
    ring: 'ring-rose-500',
  },
  slate: {
    label: 'Xám trung tính',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-700',
    swatch: 'bg-slate-600',
    tabActiveBg: 'bg-slate-800',
    tabActiveText: 'text-white',
    ring: 'ring-slate-500',
  },
};

export function getCategoryTheme(color: CategoryColor | string): CategoryColorTheme {
  if (color in CATEGORY_COLOR_MAP) {
    return CATEGORY_COLOR_MAP[color as CategoryColor];
  }
  return CATEGORY_COLOR_MAP.blue;
}
