import {
  Category,
  ParsedPriceLine,
  ParseResult,
  PriceItem,
  SkippedLine,
  VALIDATION_LIMITS,
} from '../types';

/**
 * Strip Vietnamese diacritics, normalize spacing and special characters to ASCII lowercase.
 */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9+/\s.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Split raw price text (e.g. "850k – 1.400k – 1.550k – 2.500k") into discrete price tiers.
 */
export function splitPriceTiers(priceRaw: string): string[] {
  const parts = priceRaw
    .split(/\s*[–—-]\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .slice(0, VALIDATION_LIMITS.PRICE_TIERS_MAX_COUNT)
    .map((p) => p.slice(0, VALIDATION_LIMITS.PRICE_TIER_MAX_LENGTH));

  if (parts.length === 0) {
    const fallback = priceRaw.trim().slice(0, VALIDATION_LIMITS.PRICE_TIER_MAX_LENGTH);
    return fallback ? [fallback] : [];
  }
  return parts;
}

/**
 * Normalize text so fancy Unicode mathematical bold/italic characters (e.g. from Zalo/Facebook),
 * fullwidth characters, zero-width marks, and decomposed Vietnamese NFD accents all become
 * clean canonical NFC text that renders uniformly in Be Vietnam Pro.
 */
export function sanitizeUniformText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');
}

/**
 * Smart Raw Text Parser:
 * - Ignores blank lines.
 * - Normalizes fancy Unicode characters & NFD accents into clean uniform text.
 * - Strips leading list markers: •, ◦, ▪, ▫, ●, ○, -, –, —, *, +, or "o " (only followed by whitespace).
 * - Detects group headers: lines ending with ":" with nothing after ":".
 * - Parses "Model Name: Price" lines into structured records within Firestore limits.
 */
export function parseRawPriceTable(rawText: string): ParseResult {
  const cleanRawText = sanitizeUniformText(rawText);
  const lines = cleanRawText.split('\n');
  const items: ParsedPriceLine[] = [];
  const groupsSet = new Set<string>();
  const skipped: SkippedLine[] = [];
  let currentGroup = '';

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // Strip leading bullets without accidentally trimming words like "Oppo"
    const cleaned = rawLine
      .replace(/^[•◦▪▫●○►▶➤\-–—*+]\s*/, '')
      .replace(/^o\s+/i, '')
      .trim();

    if (!cleaned) continue;

    const colonIndex = cleaned.indexOf(':');
    if (colonIndex === -1) {
      skipped.push({
        lineNumber,
        content: rawLine,
        reason: 'Thiếu dấu ":" ngăn cách tên máy và giá',
      });
      continue;
    }

    const beforeColon = cleaned.slice(0, colonIndex).trim();
    const afterColon = cleaned.slice(colonIndex + 1).trim();

    // Group header line: ends with ":" and has no price after ":"
    if (beforeColon.length > 0 && afterColon.length === 0) {
      currentGroup = beforeColon.slice(0, VALIDATION_LIMITS.GROUP_NAME_MAX);
      groupsSet.add(currentGroup);
      continue;
    }

    if (beforeColon.length === 0) {
      skipped.push({
        lineNumber,
        content: rawLine,
        reason: 'Thiếu tên model máy trước dấu ":"',
      });
      continue;
    }

    const modelName = beforeColon.slice(0, VALIDATION_LIMITS.MODEL_NAME_MAX);
    const priceRaw = afterColon.slice(0, VALIDATION_LIMITS.PRICE_RAW_MAX);
    const prices = splitPriceTiers(priceRaw);

    if (prices.length === 0) {
      skipped.push({
        lineNumber,
        content: rawLine,
        reason: 'Không tìm thấy mức giá hợp lệ sau dấu ":"',
      });
      continue;
    }

    if (items.length >= VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX) {
      skipped.push({
        lineNumber,
        content: rawLine,
        reason: `Vượt quá giới hạn ${VALIDATION_LIMITS.CATEGORY_ITEM_COUNT_MAX} model mỗi danh mục`,
      });
      continue;
    }

    items.push({
      groupName: currentGroup,
      modelName,
      priceRaw,
      prices,
      lineNumber,
    });
  }

  return {
    items,
    groups: Array.from(groupsSet),
    skipped,
  };
}

/**
 * Expand common Vietnamese phone-repair shorthand in search queries.
 * Examples:
 * - "12 pm" / "12pm" / "12 prm" -> ["12", "pro", "max"]
 * - "ip 11 pro" / "ip11pro" -> ["iphone", "11", "pro"]
 * - "7+" / "7pl" -> ["7", "plus"]
 * - "xsm" -> ["xs", "max"]
 * - "ss s23u" -> ["samsung", "s23", "ultra"]
 */
export function expandQueryTokens(rawQuery: string): string[] {
  let q = normalizeText(rawQuery);
  if (!q) return [];

  // Replace standalone or attached '+' with ' plus '
  q = q.replace(/\+/g, ' plus ');

  // Separate known attached shorthand patterns
  q = q
    .replace(/\bip(?=\d)/g, 'iphone ')
    .replace(/\bss(?=[a-z0-9])/g, 'samsung ')
    .replace(/(\d)(pm|prm|promax)\b/g, '$1 pro max')
    .replace(/(\d)(pro)\b/g, '$1 pro')
    .replace(/(\d)(plus|pl|pls)\b/g, '$1 plus')
    .replace(/(\d)(mini)\b/g, '$1 mini')
    .replace(/(\d)(ultra|u)\b/g, '$1 ultra')
    .replace(/\bxsm\b/g, 'xs max')
    .replace(/\bxsmax\b/g, 'xs max')
    .replace(/\bpromax\b/g, 'pro max')
    .replace(/\bprm\b/g, 'pro max')
    .replace(/\bpm\b/g, 'pro max')
    .replace(/\bpl\b/g, 'plus')
    .replace(/\bpls\b/g, 'plus')
    .replace(/\bip\b/g, 'iphone')
    .replace(/\bss\b/g, 'samsung')
    .replace(/\bmh\b/g, 'man hinh')
    .replace(/\bek\b/g, 'ep kinh')
    .replace(/\bcs\b/g, 'cum sac')
    .replace(/\bcam\b/g, 'camera');

  return q
    .split(/[\s/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * Build searchable tokens from a PriceItem + its Category.
 * Also extracts combined slash-variant models like "iPhone 6 / 6s" or "iPhone 7 Plus / 8 Plus"
 * so "6s", "8 plus", "12 pro" match accurately.
 */
function buildSearchableText(item: PriceItem, categoryName: string): {
  fullText: string;
  modelNormalized: string;
  words: string[];
} {
  const modelNormalized = normalizeText(item.modelName);
  const groupNormalized = normalizeText(item.groupName);
  const catNormalized = normalizeText(categoryName);
  const fullText = `${modelNormalized} ${groupNormalized} ${catNormalized}`;

  const words = fullText
    .replace(/[/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  return { fullText, modelNormalized, words };
}

export interface SearchScoredItem {
  item: PriceItem;
  category: Category;
  score: number;
}

/**
 * Instant smart search across all items & categories.
 */
export function searchPriceItems(
  items: PriceItem[],
  categoriesMap: Map<string, Category>,
  query: string,
  activeCategoryId: string
): SearchScoredItem[] {
  const tokens = expandQueryTokens(query);
  const rawNorm = normalizeText(query);

  const results: SearchScoredItem[] = [];

  for (const item of items) {
    if (activeCategoryId !== 'all' && item.categoryId !== activeCategoryId) {
      continue;
    }

    const category = categoriesMap.get(item.categoryId);
    if (!category) continue;

    if (tokens.length === 0) {
      results.push({
        item,
        category,
        score: 0,
      });
      continue;
    }

    const { fullText, modelNormalized, words } = buildSearchableText(item, category.name);
    const modelWords = modelNormalized
      .replace(/[/-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    // Every expanded query token must match either as a word prefix/exact or substring
    let allMatched = true;
    let score = 0;

    for (const token of tokens) {
      const isNumericOrModelCode = /^\d+[a-z]?$/.test(token);

      if (isNumericOrModelCode) {
        // For numeric model codes like "6", "6s", "11", "12", avoid matching "12" inside "1200k"
        // Match against model/group words cleanly (exact match or prefix like "6" matching "6s")
        const exactModelWord = modelWords.includes(token);
        const prefixModelWord = modelWords.some((w) => w.startsWith(token));
        const exactAnyWord = words.includes(token);
        const prefixAnyWord = words.some((w) => w.startsWith(token));

        if (exactModelWord) {
          score += 30;
        } else if (prefixModelWord) {
          score += 18;
        } else if (exactAnyWord) {
          score += 12;
        } else if (prefixAnyWord) {
          score += 6;
        } else {
          allMatched = false;
          break;
        }
      } else {
        // Text token like "iphone", "pro", "max", "plus", "man", "pin"
        const exactModelWord = modelWords.includes(token);
        const prefixModelWord = modelWords.some((w) => w.startsWith(token));
        const inModel = modelNormalized.includes(token);
        const inFull = fullText.includes(token);

        if (exactModelWord) {
          score += 25;
        } else if (prefixModelWord) {
          score += 15;
        } else if (inModel) {
          score += 10;
        } else if (inFull) {
          score += 5;
        } else {
          allMatched = false;
          break;
        }
      }
    }

    if (!allMatched) continue;

    // Bonus for tighter/exact model match (e.g. searching "11 pro" puts "iPhone 11 Pro" above "iPhone 11 Pro Max")
    if (modelNormalized === rawNorm) {
      score += 100;
    } else if (modelNormalized.includes(tokens.join(' '))) {
      score += 40;
    }

    // Penalize extra unmatched modifier words slightly ("pro max" vs "pro" when user only typed "pro")
    if (!tokens.includes('max') && modelWords.includes('max')) {
      score -= 8;
    }
    if (!tokens.includes('plus') && modelWords.includes('plus')) {
      score -= 6;
    }

    results.push({ item, category, score });
  }

  if (tokens.length === 0) {
    results.sort((a, b) => {
      if (a.category.sortOrder !== b.category.sortOrder) {
        return a.category.sortOrder - b.category.sortOrder;
      }
      return a.item.sortOrder - b.item.sortOrder;
    });
  } else {
    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.category.sortOrder !== b.category.sortOrder) {
        return a.category.sortOrder - b.category.sortOrder;
      }
      return a.item.sortOrder - b.item.sortOrder;
    });
  }

  return results;
}

/**
 * Format a clean Zalo-ready quote message for a single item (or a single tier).
 */
export function formatZaloQuote(
  item: PriceItem,
  categoryName: string,
  shopName: string,
  zaloFooter?: string,
  singlePrice?: string
): string {
  const priceText = singlePrice ?? item.prices.join(' – ');
  const lines = [
    `[${shopName}] Báo giá ${categoryName}`,
    `• Model: ${item.modelName}`,
    `• Giá: ${priceText}`,
  ];
  if (zaloFooter && zaloFooter.trim()) {
    lines.push(zaloFooter.trim());
  }
  return lines.join('\n');
}

/**
 * Format a combined Zalo quote when quoting multiple matched services for a phone model.
 */
export function formatCombinedZaloQuote(
  entries: SearchScoredItem[],
  queryLabel: string,
  shopName: string,
  zaloFooter?: string
): string {
  const lines = [`[${shopName}] Báo giá sửa chữa "${queryLabel.trim()}":`];
  for (const { item, category } of entries.slice(0, 12)) {
    lines.push(`• ${category.name} (${item.modelName}): ${item.prices.join(' – ')}`);
  }
  if (zaloFooter && zaloFooter.trim()) {
    lines.push(zaloFooter.trim());
  }
  return lines.join('\n');
}

/**
 * Slugify a Vietnamese category name into a valid Firestore document ID matching ^[a-zA-Z0-9_\-]+$.
 */
export function createSafeSlugId(name: string): string {
  const base = normalizeText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || 'danh-muc'}-${suffix}`;
}
