import { Category, CategoryColor, PriceItem, StoreSettings } from '../types';
import { parseRawPriceTable } from './parser';

export interface DefaultCategorySeed {
  id: string;
  name: string;
  color: CategoryColor;
  sortOrder: number;
  rawText: string;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  shopName: 'Minh Tâm Mobile',
  hotline: '0909 123 456',
  zaloFooter: 'Bảo hành uy tín · Lấy liền trong ngày.',
  isPublic: true,
  updatedAt: new Date(),
};

export const DEFAULT_CATEGORY_SEEDS: DefaultCategorySeed[] = [
  {
    id: 'man-hinh',
    name: 'Màn hình',
    color: 'blue',
    sortOrder: 0,
    rawText: `Dòng iPhone 6 / 7 / 8:
• iPhone 6 / 6s: 370k – 530k
• iPhone 6 Plus: 450k – 850k
• iPhone 6s Plus: 450k – 850k
• iPhone 7 / 8: 420k – 750k
• iPhone 7 Plus / 8 Plus: 450k – 950k

Dòng iPhone X / 11 Series:
• iPhone X / XS: 750k – 1.250k – 1.750k
• iPhone XR / 11: 650k – 1.050k – 1.350k
• iPhone 11 Pro: 950k – 1.450k – 2.150k
• iPhone 11 Pro Max: 1.050k – 1.650k – 2.450k

Dòng iPhone 12 Series:
• iPhone 12 / 12 Pro: 850k – 1.400k – 1.550k – 2.500k
• iPhone 12 Pro Max: 950k – 1.650k – 2.100k – 3.900k

Dòng iPhone 13 / 14 / 15 Series:
• iPhone 13: 1.350k – 2.100k – 3.200k
• iPhone 13 Pro Max: 1.950k – 3.400k – 5.800k
• iPhone 14 Pro Max: 2.350k – 4.200k – 6.900k
• iPhone 15 Pro Max: 3.200k – 6.800k`,
  },
  {
    id: 'pin',
    name: 'Pin',
    color: 'emerald',
    sortOrder: 1,
    rawText: `Pin iPhone Phổ Thông (Pisen / Chính hãng):
• iPhone 6 / 6s: 200k – 280k
• iPhone 6s Plus: 250k – 350k
• iPhone 7 Plus / 8 Plus: 280k – 380k

Pin iPhone X / 11 / 12 Series:
• iPhone X / XS / XR: 380k – 520k
• iPhone 11: 420k – 580k
• iPhone 11 Pro: 450k – 650k
• iPhone 11 Pro Max: 480k – 680k
• iPhone 12 / 12 Pro: 480k – 690k
• iPhone 12 Pro Max: 550k – 780k

Pin iPhone 13 / 14 / 15 Series:
• iPhone 13 Pro Max: 650k – 920k
• iPhone 14 Pro Max: 750k – 1.050k
• iPhone 15 Pro Max: 950k – 1.350k`,
  },
  {
    id: 'ep-kinh',
    name: 'Ép kính',
    color: 'cyan',
    sortOrder: 2,
    rawText: `Ép kính iPhone (Màn zin không sọc mực):
• iPhone 6 / 6s / 7 / 8: 200k – 250k
• iPhone 7 Plus / 8 Plus: 250k – 300k
• iPhone X / XS / XR: 350k – 450k
• iPhone 11 / 11 Pro: 450k – 600k
• iPhone 11 Pro Max: 550k – 700k
• iPhone 12 / 12 Pro: 600k – 750k
• iPhone 12 Pro Max: 750k – 900k
• iPhone 13 Pro Max: 950k – 1.200k
• iPhone 14 Pro Max: 1.250k – 1.500k`,
  },
  {
    id: 'camera',
    name: 'Camera',
    color: 'amber',
    sortOrder: 3,
    rawText: `Thay Camera Sau Chính Hãng:
• iPhone X / XS Max: 550k – 750k
• iPhone 11 / 11 Pro: 750k – 1.150k
• iPhone 11 Pro Max: 1.050k – 1.350k
• iPhone 12 / 12 Pro: 950k – 1.450k
• iPhone 12 Pro Max: 1.350k – 1.750k
• iPhone 13 Pro Max: 1.850k – 2.300k
• iPhone 14 Pro Max: 2.200k – 2.800k`,
  },
  {
    id: 'cum-sac',
    name: 'Cụm sạc',
    color: 'violet',
    sortOrder: 4,
    rawText: `Thay Cụm Chân Sạc Zin:
• iPhone 6 / 6s / 7 / 8: 250k – 320k
• iPhone 7 Plus / 8 Plus: 300k – 380k
• iPhone X / XS / 11: 420k – 550k
• iPhone 11 Pro / 11 Pro Max: 550k – 680k
• iPhone 12 / 12 Pro / 12 Pro Max: 650k – 850k
• iPhone 13 Pro Max: 780k – 980k
• iPhone 14 Pro Max: 950k – 1.250k`,
  },
  {
    id: 'khac',
    name: 'Khác',
    color: 'slate',
    sortOrder: 5,
    rawText: `Thay Kính Lưng & Sửa Lỗi Khác:
• Kính lưng iPhone 11 / 11 Pro / 11 Pro Max: 350k – 450k
• Kính lưng iPhone 12 / 12 Pro / 12 Pro Max: 400k – 550k
• Kính lưng iPhone 13 / 14 Pro Max: 550k – 750k
• Thay loa trong / loa ngoài iPhone 11 Pro – 14 Pro Max: 350k – 650k
• Vệ sinh máy, thay ron chống nước: 100k – 150k`,
  },
];

export function buildLocalFallbackCatalog(): {
  categories: Category[];
  items: PriceItem[];
} {
  const now = new Date();
  const categories: Category[] = [];
  const items: PriceItem[] = [];

  for (const seed of DEFAULT_CATEGORY_SEEDS) {
    const parsed = parseRawPriceTable(seed.rawText);
    categories.push({
      id: seed.id,
      name: seed.name,
      color: seed.color,
      sortOrder: seed.sortOrder,
      rawText: seed.rawText,
      itemCount: parsed.items.length,
      isPublic: true,
      createdAt: now,
      updatedAt: now,
    });

    parsed.items.forEach((line, idx) => {
      items.push({
        id: `${seed.id}-${idx + 1}`,
        categoryId: seed.id,
        groupName: line.groupName,
        modelName: line.modelName,
        priceRaw: line.priceRaw,
        prices: line.prices,
        sortOrder: idx,
        isPublic: true,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  return { categories, items };
}
