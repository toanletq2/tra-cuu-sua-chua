export type CategoryColor =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'cyan'
  | 'rose'
  | 'slate';

export const CATEGORY_COLORS: CategoryColor[] = [
  'blue',
  'emerald',
  'amber',
  'violet',
  'cyan',
  'rose',
  'slate',
];

/**
 * Verbatim volumetric limits synchronized with firebase-blueprint.json & firestore.rules.
 */
export const VALIDATION_LIMITS = {
  SHOP_NAME_MAX: 80,
  HOTLINE_MAX: 30,
  ZALO_FOOTER_MAX: 200,
  CATEGORY_NAME_MAX: 60,
  CATEGORY_RAW_TEXT_MAX: 50000,
  CATEGORY_ITEM_COUNT_MAX: 1000,
  GROUP_NAME_MAX: 120,
  MODEL_NAME_MAX: 150,
  PRICE_RAW_MAX: 200,
  PRICE_TIER_MAX_LENGTH: 40,
  PRICE_TIERS_MAX_COUNT: 10,
  SORT_ORDER_MAX: 5000,
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
} as const;

export interface StoreSettings {
  shopName: string;
  hotline: string;
  zaloFooter: string;
  isPublic: boolean;
  updatedAt: Date | null;
  updatedBy?: string;
}

export interface Category {
  id: string;
  name: string;
  color: CategoryColor;
  sortOrder: number;
  rawText: string;
  itemCount: number;
  isPublic: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  updatedBy?: string;
}

export interface PriceItem {
  id: string;
  categoryId: string;
  groupName: string;
  modelName: string;
  priceRaw: string;
  prices: string[];
  sortOrder: number;
  isPublic: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  updatedBy?: string;
}

export interface ParsedPriceLine {
  groupName: string;
  modelName: string;
  priceRaw: string;
  prices: string[];
  lineNumber: number;
}

export interface SkippedLine {
  lineNumber: number;
  content: string;
  reason: string;
}

export interface ParseResult {
  items: ParsedPriceLine[];
  groups: string[];
  skipped: SkippedLine[];
}

// --- WHOLESALE (GIÁ SỈ MÀN HÌNH) TYPES ---

export type WholesaleBrand =
  | 'iPhone'
  | 'Samsung'
  | 'Oppo'
  | 'Xiaomi'
  | 'Realme'
  | 'Vivo'
  | 'Khác';

export const WHOLESALE_BRANDS: WholesaleBrand[] = [
  'iPhone',
  'Samsung',
  'Oppo',
  'Xiaomi',
  'Realme',
  'Vivo',
];

export type WholesalePartType = 'screen' | 'battery';

export type ScreenGrade = 'lcd' | 'oled' | 'zin' | 'other';
export type BatteryGrade = 'bat_std' | 'bat_dlc';
export type WholesaleGrade = ScreenGrade | BatteryGrade;

export const SCREEN_GRADE_ORDER: ScreenGrade[] = ['lcd', 'oled', 'zin', 'other'];
export const BATTERY_GRADE_ORDER: BatteryGrade[] = ['bat_std', 'bat_dlc'];

export const WHOLESALE_GRADE_META: Record<
  WholesaleGrade,
  {
    title: string;
    shortTitle: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
  }
> = {
  lcd: {
    title: 'Phôi Phổ Thông / LCD',
    shortTitle: 'LCD / Phổ thông',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-800',
    badgeBorder: 'border-sky-200',
  },
  oled: {
    title: 'Phôi OLED / IC',
    shortTitle: 'OLED / IC',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-800',
    badgeBorder: 'border-violet-200',
  },
  zin: {
    title: 'Màn Zin',
    shortTitle: 'Màn Zin',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-900',
    badgeBorder: 'border-amber-200',
  },
  other: {
    title: 'Phân loại khác',
    shortTitle: 'Khác',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-700',
    badgeBorder: 'border-slate-200',
  },
  bat_std: {
    title: 'Loại 1 (Pin Chuẩn / Thường)',
    shortTitle: 'Loại 1 · Pin Chuẩn',
    badgeBg: 'bg-teal-50',
    badgeText: 'text-teal-800',
    badgeBorder: 'border-teal-200',
  },
  bat_dlc: {
    title: 'Loại 2 (Pin DLC / Loại Tốt)',
    shortTitle: 'Loại 2 · Pin DLC',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-800',
    badgeBorder: 'border-emerald-200',
  },
};

export const SCREEN_GRADE_META = WHOLESALE_GRADE_META;

export const WHOLESALE_LIMITS = {
  SUPPLIER_NAME_MAX: 80,
  SUPPLIER_NOTE_MAX: 160,
  RAW_TEXT_MAX: 50000,
  ITEM_COUNT_MAX: 2000,
  PRIMARY_MODEL_MAX: 150,
  DISPLAY_MODEL_MAX: 200,
  SHARED_MODELS_MAX: 12,
  SHARED_MODEL_ITEM_MAX: 100,
  PRICE_RAW_MAX: 240,
  ENTRIES_MAX: 12,
  ENTRY_LABEL_MAX: 40,
  ENTRY_PRICE_MAX: 30,
  BRANDS_MAX: 6,
} as const;

export interface WholesalePriceEntry {
  amount: number; // Normalized price in thousands VND (e.g. 220 = 220k, 1450 = 1.450k)
  displayPrice: string; // e.g. "220k", "1.450k"
  label: string; // e.g. "QX", "IC", "GX", "Pin Chuẩn", "Pin DLC", "Pisen"
  grade: WholesaleGrade;
}

export interface WholesaleSupplier {
  id: string;
  name: string;
  note: string;
  sortOrder: number;
  rawText: string; // Screen raw text
  itemCount: number; // Screen item count
  batteryRawText: string; // Battery raw text
  batteryItemCount: number; // Battery item count
  screenUpdatedAt?: Date | null;
  batteryUpdatedAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  updatedBy?: string;
}

export interface WholesaleItem {
  id: string;
  supplierId: string;
  partType: WholesalePartType;
  brand: WholesaleBrand;
  brands: WholesaleBrand[];
  primaryModel: string;
  displayModel: string;
  sharedModels: string[];
  groupName: string;
  priceRaw: string;
  entries: WholesalePriceEntry[];
  sortOrder: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  updatedBy?: string;
}

export interface ParsedWholesaleLine {
  partType: WholesalePartType;
  brand: WholesaleBrand;
  brands: WholesaleBrand[];
  primaryModel: string;
  displayModel: string;
  sharedModels: string[];
  groupName: string;
  priceRaw: string;
  entries: WholesalePriceEntry[];
  lineNumber: number;
}

export interface WholesaleParseResult {
  items: ParsedWholesaleLine[];
  groups: string[];
  skipped: SkippedLine[];
}

// --- 3-TIER ACCESS CONTROL (NHÂN VIÊN / ADMIN PHỤ / ADMIN CHÍNH) ---

export type AccessRole = 'staff' | 'sub_admin' | 'primary_admin';

export const ACCESS_LIMITS = {
  PASSWORD_MIN: 3,
  PASSWORD_MAX: 60,
  SUB_ADMIN_NAME_MAX: 60,
  SUB_ADMINS_MAX: 20,
  STAFF_NAME_MAX: 60,
  STAFF_ACCOUNTS_MAX: 50,
} as const;

export interface SubAdminAccount {
  id: string;
  name: string;
  password: string;
}

export interface StaffPermissions {
  canViewIphone: boolean;
  canViewAndroid: boolean;
  canViewWholesaleCost: boolean;
  canViewSupplierName: boolean;
}

export interface StaffAccount {
  id: string;
  name: string;
  password: string;
  permissions: StaffPermissions;
}

export interface AccessSettingsConfig {
  staff_password: string;
  sub_admins: SubAdminAccount[];
  sub_admin_keys: string[];
  staff_accounts: StaffAccount[];
  updatedAt: Date | null;
  updatedBy?: string;
  existsInDb: boolean;
}

export type StoredPasswordSession =
  | {
      role: 'staff';
      password: string;
      staffAccountId?: string;
      staffAccountName?: string;
    }
  | {
      role: 'sub_admin';
      subAdminId: string;
      subAdminName: string;
      password: string;
    };

