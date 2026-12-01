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
