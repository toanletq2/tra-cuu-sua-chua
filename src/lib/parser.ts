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
 * Normalize price portion (after ":") without altering numeric values:
 * only collapses extra whitespace and unifies price tier separators to " – ".
 */
export function normalizePricePortion(priceRaw: string): string {
  const clean = sanitizeUniformText(priceRaw).trim();
  if (!clean) return '';
  return clean
    .replace(/\s*[–—-]\s*/g, ' – ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Split raw price text (e.g. "850k – 1.400k – 1.550k – 2.500k") into discrete price tiers.
 */
export function splitPriceTiers(priceRaw: string): string[] {
  const parts = sanitizeUniformText(priceRaw)
    .split(/\s*[–—-]\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .slice(0, VALIDATION_LIMITS.PRICE_TIERS_MAX_COUNT)
    .map((p) => p.slice(0, VALIDATION_LIMITS.PRICE_TIER_MAX_LENGTH));

  if (parts.length === 0) {
    const fallback = sanitizeUniformText(priceRaw)
      .trim()
      .slice(0, VALIDATION_LIMITS.PRICE_TIER_MAX_LENGTH);
    return fallback ? [fallback] : [];
  }
  return parts;
}

// Non-Apple / non-iPhone brand safety dictionary
const NON_IPHONE_BRAND_REGEX =
  /\b(samsung|galaxy|oppo|reno|xiaomi|redmi|poco|vivo|realme|nokia|huawei|honor|sony|xperia|pixel|google|asus|rog|oneplus|tecno|infinix|itel|vsmart|bphone|lg|motorola|moto|lenovo|ipad|macbook|watch|airpods|vertu|meizu|nubia|nothing|zte|iqoo|black\s*shark)\b/i;

export function isNonIphoneBrandText(text: string): boolean {
  return NON_IPHONE_BRAND_REGEX.test(normalizeText(text));
}

/**
 * Check if a string looks like an iPhone model token/shorthand even without "iPhone" prefix
 * (e.g. "11 pro max", "13 pm", "6s", "6sp", "7pl", "8+", "xsm", "xr", "xs", "se", "12/12pro").
 */
function looksLikeIphoneModelShorthand(text: string): boolean {
  const norm = normalizeText(text);
  if (!norm) return false;
  if (/\b(iphone|i phone|ip)\b/.test(norm)) return true;

  // Check slash-separated segments: all segments must look like iPhone models
  const segments = norm
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return false;

  const iphoneSegmentRegex =
    /^(?:(?:ip|iphone|i phone)\s*)?(?:(?:[4-9]|1[0-9]|2[0-9])(?:s|c|e|p|pl|plus|pm|prm|pmax|promax|pro|mini|air|\+|\s*(?:s|plus|pl|p|pro\s*max|promax|pmax|prm|pm|pro|mini|air|\+))*|x(?:s\s*max|smax|sm|s|r)?|se(?:\s*(?:2|3|2020|2022|2024|gen\s*[23]))?)$/i;

  return segments.every((seg) => iphoneSegmentRegex.test(seg));
}

function normalizeIphoneSegment(segment: string): {
  text: string;
  hadIphonePrefix: boolean;
} {
  let s = sanitizeUniformText(segment).trim();
  let hadIphonePrefix = false;

  // Strip leading "iphone", "i phone", "ip" prefix
  const prefixMatch = s.match(/^(?:i\s*phone|ip)(?=\s|\d|x\b|xr\b|xs\b|se\b|\/|$)\s*/i);
  if (prefixMatch) {
    hadIphonePrefix = true;
    s = s.slice(prefixMatch[0].length).trim();
  }

  // Fused & shorthand replacements (order matters: longest / most specific first)
  s = s
    // 12pm / 12 prm / 12 promax / 12 pmax / 12 pro max -> 12 Pro Max
    .replace(/\b(\d{1,2})\s*(?:pro\s*max|promax|pmax|prm|pm)\b/gi, '$1 Pro Max')
    // xsm / xsmax / xs max -> XS Max
    .replace(/\bxs\s*max\b/gi, 'XS Max')
    .replace(/\b(?:xsmax|xsm)\b/gi, 'XS Max')
    // 13pro / 14 pro -> 13 Pro
    .replace(/\b(\d{1,2})\s*pro\b/gi, '$1 Pro')
    // 6sp / 6s plus / 6spl / 6s+ -> 6s Plus
    .replace(/\b6s\s*(?:plus|pl|p|\+)(?=$|[\s/])/gi, '6s Plus')
    // 6p / 7p / 8p -> 6 Plus / 7 Plus / 8 Plus
    .replace(/\b([6-8])\s*p(?=$|[\s/])/gi, '$1 Plus')
    // 7pl / 8+ / 14plus -> 7 Plus / 8 Plus / 14 Plus
    .replace(/\b(\d{1,2})\s*(?:plus|pl|\+)(?=$|[\s/])/gi, '$1 Plus')
    // 12mini / 13 mini -> 12 mini
    .replace(/\b(\d{1,2})\s*mini\b/gi, '$1 mini')
    // 17air / 17 air -> 17 Air
    .replace(/\b(\d{1,2})\s*air\b/gi, '$1 Air')
    // 6s -> 6s
    .replace(/\b6s\b/gi, '6s')
    // xs / xr / se / x -> uppercase
    .replace(/\bxs\b/gi, 'XS')
    .replace(/\bxr\b/gi, 'XR')
    .replace(/\bse\b/gi, 'SE')
    .replace(/\bx\b/gi, 'X')
    // Standalone tokens if separated
    .replace(/\b(?:pro\s*max|promax|pmax|prm|pm)\b/gi, 'Pro Max')
    .replace(/\bpro\b/gi, 'Pro')
    .replace(/\b(?:plus|pl)\b/gi, 'Plus')
    .replace(/\bmini\b/gi, 'mini')
    .replace(/\s+/g, ' ')
    .trim();

  return { text: s, hadIphonePrefix };
}

/**
 * Normalize a model name (before ":") using safe iPhone normalization rules.
 * Leaves Samsung, Oppo, Xiaomi, Vivo, Realme, iPad, etc. untouched.
 */
export function normalizeIphoneModelName(
  rawModelName: string,
  groupContext = ''
): string {
  const clean = sanitizeUniformText(rawModelName).replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  // Safety guard: never apply iPhone rules to other brands
  if (isNonIphoneBrandText(clean) || isNonIphoneBrandText(groupContext)) {
    return clean.replace(/\s*\/\s*/g, ' / ');
  }

  // Case 1: Leading Vietnamese service prefix before "ip"/"iphone"
  // e.g. "Kính lưng ip 12 / 12pro" -> "Kính lưng iPhone 12 / 12 Pro"
  const embeddedPrefixMatch = clean.match(/^(.+?\s+)(?=(?:i\s*phone|ip)\b)/i);
  if (embeddedPrefixMatch) {
    const leadingText = embeddedPrefixMatch[1].trim();
    const rest = clean.slice(embeddedPrefixMatch[0].length).trim();
    const normalizedRest = normalizeIphoneModelName(rest, groupContext);
    return `${leadingText} ${normalizedRest}`.replace(/\s+/g, ' ').trim();
  }

  const inIphoneGroup = /\b(iphone|i phone|ip)\b/i.test(normalizeText(groupContext));
  const shouldNormalizeAsIphone =
    looksLikeIphoneModelShorthand(clean) ||
    (inIphoneGroup && /^(?:[4-9]|1[0-9]|2[0-9]|x|se)/i.test(clean));

  if (!shouldNormalizeAsIphone) {
    return clean.replace(/\s*\/\s*/g, ' / ');
  }

  const rawSegments = clean
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);

  if (rawSegments.length === 0) return clean;

  const normalizedSegments = rawSegments.map((seg) => normalizeIphoneSegment(seg));
  const joined = normalizedSegments
    .map((s) => s.text)
    .filter(Boolean)
    .join(' / ');

  if (!joined) return clean;

  return `iPhone ${joined}`.replace(/\s+/g, ' ').trim();
}

/**
 * Normalize group header lines (ending with ":"), e.g.:
 * "dong ip 12 series:" -> "Dòng iPhone 12 Series:"
 */
export function normalizeGroupHeader(rawHeaderWithoutColon: string): string {
  const clean = sanitizeUniformText(rawHeaderWithoutColon)
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';

  if (isNonIphoneBrandText(clean)) {
    const spaced = clean.replace(/\s*\/\s*/g, ' / ');
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  let s = clean
    .replace(/^dong\b/i, 'Dòng')
    .replace(/^dòng\b/i, 'Dòng')
    .replace(/\b(?:i\s*phone|ip)\b/gi, 'iPhone')
    .replace(/\bseries\b/gi, 'Series')
    .replace(/\bxs\s*max\b/gi, 'XS Max')
    .replace(/\b(?:xsmax|xsm)\b/gi, 'XS Max')
    .replace(/\bxs\b/gi, 'XS')
    .replace(/\bxr\b/gi, 'XR')
    .replace(/\bse\b/gi, 'SE')
    .replace(/\bx\b/gi, 'X')
    .replace(/\b(?:pro\s*max|promax|pmax|prm|pm)\b/gi, 'Pro Max')
    .replace(/\bpro\b/gi, 'Pro')
    .replace(/\b(?:plus|pl)\b/gi, 'Plus')
    .replace(/\bmini\b/gi, 'mini')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();

  // Capitalize first letter unless it starts with "iPhone"
  if (s && !s.startsWith('iPhone')) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }

  return s;
}

export interface RawTextNormalizeResult {
  normalizedText: string;
  changedLinesCount: number;
  changes: Array<{
    lineNumber: number;
    before: string;
    after: string;
  }>;
}

/**
 * Run the iPhone Name Normalizer over an entire raw text price table.
 * Preserves blank lines, original bullet markers, and exact numeric prices.
 */
export function normalizeRawPriceTableText(rawText: string): RawTextNormalizeResult {
  const cleanRaw = sanitizeUniformText(rawText);
  const lines = cleanRaw.split('\n');
  let currentGroup = '';
  const outputLines: string[] = [];
  const changes: Array<{ lineNumber: number; before: string; after: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const originalLine = lines[i];
    const trimmed = originalLine.trim();
    if (!trimmed) {
      outputLines.push('');
      continue;
    }

    // Detect and preserve leading bullet marker if present
    const bulletMatch = trimmed.match(/^([•◦▪▫●○►▶➤\-–—*+]\s*|o\s+)/i);
    const bulletPrefix = bulletMatch ? '• ' : '';
    const withoutBullet = bulletMatch
      ? trimmed.slice(bulletMatch[0].length).trim()
      : trimmed;

    const colonIndex = withoutBullet.indexOf(':');
    if (colonIndex === -1) {
      outputLines.push(trimmed);
      continue;
    }

    const beforeColon = withoutBullet.slice(0, colonIndex).trim();
    const afterColon = withoutBullet.slice(colonIndex + 1).trim();

    let nextLine = trimmed;

    if (beforeColon.length > 0 && afterColon.length === 0) {
      // Group header line
      const normHeader = normalizeGroupHeader(beforeColon);
      currentGroup = normHeader;
      nextLine = `${normHeader}:`;
    } else if (beforeColon.length > 0 && afterColon.length > 0) {
      // Model + Price line
      const normModel = normalizeIphoneModelName(beforeColon, currentGroup);
      const normPrice = normalizePricePortion(afterColon);
      nextLine = `${bulletPrefix}${normModel}: ${normPrice}`;
    }

    if (nextLine !== trimmed) {
      changes.push({
        lineNumber: i + 1,
        before: trimmed,
        after: nextLine,
      });
    }
    outputLines.push(nextLine);
  }

  return {
    normalizedText: outputLines.join('\n'),
    changedLinesCount: changes.length,
    changes,
  };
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
 * Rebuild a clean rawText string from an ordered list of PriceItems (fallback for 2-way sync).
 */
export function reconstructRawTextFromItems(items: PriceItem[]): string {
  const sorted = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const lines: string[] = [];
  let lastGroup = '';

  for (const item of sorted) {
    const group = sanitizeUniformText(item.groupName || '').trim();
    if (group && group !== lastGroup) {
      if (lines.length > 0) lines.push('');
      lines.push(`${group}:`);
      lastGroup = group;
    }
    const model = sanitizeUniformText(item.modelName).trim();
    const price = normalizePricePortion(item.priceRaw || item.prices.join(' – '));
    lines.push(`• ${model}: ${price}`);
  }

  return lines.join('\n').slice(0, VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX);
}

/**
 * Locate the exact line index in category.rawText matching a PriceItem.
 */
function findMatchingLineIndex(rawLines: string[], targetItem: PriceItem): number {
  const targetModelNorm = normalizeText(targetItem.modelName);
  const targetGroupNorm = normalizeText(targetItem.groupName || '');
  const targetPriceNorm = normalizeText(targetItem.priceRaw || '');

  let currentGroup = '';
  let itemOrdinal = 0;
  let exactMatchIdx = -1;
  let modelAndGroupIdx = -1;
  let modelOnlyIdx = -1;
  let ordinalIdx = -1;

  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;

    const cleaned = trimmed
      .replace(/^[•◦▪▫●○►▶➤\-–—*+]\s*/, '')
      .replace(/^o\s+/i, '')
      .trim();

    const colonIndex = cleaned.indexOf(':');
    if (colonIndex === -1) continue;

    const beforeColon = cleaned.slice(0, colonIndex).trim();
    const afterColon = cleaned.slice(colonIndex + 1).trim();

    if (beforeColon.length > 0 && afterColon.length === 0) {
      currentGroup = beforeColon;
      continue;
    }
    if (beforeColon.length === 0 || afterColon.length === 0) continue;

    const lineModelNorm = normalizeText(beforeColon);
    const lineGroupNorm = normalizeText(currentGroup);
    const linePriceNorm = normalizeText(afterColon);

    if (
      exactMatchIdx === -1 &&
      lineModelNorm === targetModelNorm &&
      lineGroupNorm === targetGroupNorm &&
      linePriceNorm === targetPriceNorm
    ) {
      exactMatchIdx = i;
    }
    if (
      modelAndGroupIdx === -1 &&
      lineModelNorm === targetModelNorm &&
      lineGroupNorm === targetGroupNorm
    ) {
      modelAndGroupIdx = i;
    }
    if (modelOnlyIdx === -1 && lineModelNorm === targetModelNorm) {
      modelOnlyIdx = i;
    }
    if (ordinalIdx === -1 && itemOrdinal === targetItem.sortOrder) {
      ordinalIdx = i;
    }
    itemOrdinal++;
  }

  if (exactMatchIdx !== -1) return exactMatchIdx;
  if (modelAndGroupIdx !== -1) return modelAndGroupIdx;
  if (modelOnlyIdx !== -1) return modelOnlyIdx;
  return ordinalIdx;
}

/**
 * 2-Way Sync: Update the exact line in category.rawText when an item is edited inline.
 * Falls back to reconstructing rawText if the line cannot be matched cleanly.
 */
export function syncRawTextOnItemUpdate(
  rawText: string,
  oldItem: PriceItem,
  newModelName: string,
  newPriceRaw: string,
  updatedCategoryItems: PriceItem[]
): string {
  const cleanRaw = sanitizeUniformText(rawText);
  if (!cleanRaw.trim()) {
    return reconstructRawTextFromItems(updatedCategoryItems);
  }

  const lines = cleanRaw.split('\n');
  const matchIdx = findMatchingLineIndex(lines, oldItem);
  if (matchIdx === -1) {
    return reconstructRawTextFromItems(updatedCategoryItems);
  }

  const originalLine = lines[matchIdx];
  const leadingWhitespace = originalLine.match(/^\s*/)?.[0] || '';
  const trimmed = originalLine.trim();
  const bulletMatch = trimmed.match(/^([•◦▪▫●○►▶➤\-–—*+]\s*|o\s+)/i);
  const bulletPrefix = bulletMatch ? bulletMatch[0] : '• ';

  lines[matchIdx] = `${leadingWhitespace}${bulletPrefix}${newModelName}: ${newPriceRaw}`;
  return lines.join('\n').slice(0, VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX);
}

/**
 * 2-Way Sync: Remove the exact line from category.rawText when an item is deleted inline.
 */
export function syncRawTextOnItemDelete(
  rawText: string,
  deletedItem: PriceItem,
  remainingCategoryItems: PriceItem[]
): string {
  const cleanRaw = sanitizeUniformText(rawText);
  if (!cleanRaw.trim()) {
    return reconstructRawTextFromItems(remainingCategoryItems);
  }

  const lines = cleanRaw.split('\n');
  const matchIdx = findMatchingLineIndex(lines, deletedItem);
  if (matchIdx === -1) {
    return reconstructRawTextFromItems(remainingCategoryItems);
  }

  lines.splice(matchIdx, 1);
  // Collapse triple+ blank lines left behind after deletion
  const cleaned = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return cleaned.slice(0, VALIDATION_LIMITS.CATEGORY_RAW_TEXT_MAX);
}

/**
 * Expand common Vietnamese phone-repair shorthand in search queries.
 */
export function expandQueryTokens(rawQuery: string): string[] {
  let q = normalizeText(rawQuery);
  if (!q) return [];

  q = q.replace(/\+/g, ' plus ');

  q = q
    .replace(/\bip(?=\d)/g, 'iphone ')
    .replace(/\bss(?=[a-z0-9])/g, 'samsung ')
    .replace(/(\d)(pm|prm|promax|pmax)\b/g, '$1 pro max')
    .replace(/(\d)(pro)\b/g, '$1 pro')
    .replace(/(\d)(plus|pl|pls)\b/g, '$1 plus')
    .replace(/(\d)(mini)\b/g, '$1 mini')
    .replace(/(\d)(ultra|u)\b/g, '$1 ultra')
    .replace(/\b6sp\b/g, '6s plus')
    .replace(/\bxsm\b/g, 'xs max')
    .replace(/\bxsmax\b/g, 'xs max')
    .replace(/\bpromax\b/g, 'pro max')
    .replace(/\bpmax\b/g, 'pro max')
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

interface IndexedPriceSearchMeta {
  categoryName: string;
  fullText: string;
  modelNormalized: string;
  words: string[];
  modelWords: string[];
}

const priceSearchIndexCache = new WeakMap<PriceItem, IndexedPriceSearchMeta>();

function buildSearchableText(
  item: PriceItem,
  categoryName: string
): IndexedPriceSearchMeta {
  const cached = priceSearchIndexCache.get(item);
  if (cached && cached.categoryName === categoryName) {
    return cached;
  }

  const modelNormalized = normalizeText(item.modelName);
  const groupNormalized = normalizeText(item.groupName);
  const catNormalized = normalizeText(categoryName);
  const fullText = `${modelNormalized} ${groupNormalized} ${catNormalized}`;

  const words = fullText
    .replace(/[/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const modelWords = modelNormalized
    .replace(/[/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const indexed: IndexedPriceSearchMeta = {
    categoryName,
    fullText,
    modelNormalized,
    words,
    modelWords,
  };
  priceSearchIndexCache.set(item, indexed);
  return indexed;
}

export interface SearchScoredItem {
  item: PriceItem;
  category: Category;
  score: number;
}

/**
 * Instant smart search across all items & categories (WeakMap pre-indexed for <1ms keystrokes).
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

    const { fullText, modelNormalized, words, modelWords } = buildSearchableText(
      item,
      category.name
    );

    let allMatched = true;
    let score = 0;

    for (const token of tokens) {
      const isNumericOrModelCode = /^\d+[a-z]?$/.test(token);

      if (isNumericOrModelCode) {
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

    if (modelNormalized === rawNorm) {
      score += 100;
    } else if (modelNormalized.includes(tokens.join(' '))) {
      score += 40;
    }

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
 * Clean up noisy retail model names for display:
 * - Strip leading bullets (◦, •, ·, -, *)
 * - Deduplicate repeated brand prefixes (e.g. "iPhone iPhone 12 Pro Max" -> "iPhone 12 Pro Max")
 * - Extract parenthetical notes (e.g. "(4.600 mAh)") separately for compact card rendering.
 */
export function cleanRetailModelDisplay(rawModel: string): {
  baseModel: string;
  note: string;
  fullClean: string;
} {
  let text = sanitizeUniformText(rawModel)
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/[◦•·∘○●▪▫■□⚪⚫‣⁃∙・･►▸➤➢➣➜➔]+/gu, ' ')
    .replace(/^[\s°º–—\-*+>]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Fix repeated brand words like "iPhone iPhone 12 Pro Max" or "Samsung Samsung A50"
  text = text.replace(/\b(iPhone|Samsung|Oppo|Xiaomi|Redmi|Realme|Vivo|iPad)(\s+\1)+\b/gi, '$1');

  // Extract parenthetical notes such as "(4.600 mAh)" or "(Dung lượng cao)"
  const notes: string[] = [];
  const withoutNotes = text
    .replace(/\(([^()]+)\)/g, (_, inner: string) => {
      const cleanedInner = inner.replace(/\s+/g, ' ').trim();
      if (cleanedInner) {
        notes.push(`(${cleanedInner})`);
      }
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  const baseModel = withoutNotes || text;
  const note = notes.join(' ');
  const fullClean = note ? `${baseModel} ${note}` : baseModel;

  return { baseModel, note, fullClean };
}

function formatThousandsK(thousands: number): string {
  const rounded = Math.round(thousands);
  if (rounded >= 1000) {
    return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}k`;
  }
  return `${rounded}k`;
}

/**
 * Normalize a single retail price string to canonical "XXXk" format:
 * - Strip "đ" / "vnđ" / "vnd", lowercase "K" -> "k"
 * - Convert full VND numbers >= 10.000 (e.g. "850.000đ", "550.000", "1.250.000") -> "850k", "550k", "1.250k"
 * - Convert "1tr5" / "1.5tr" -> "1.500k"
 * - Append "k" to bare price numbers < 10.000 (e.g. "650" -> "650k", "1250" -> "1.250k")
 */
export function normalizeSingleRetailPriceToken(rawToken: string): string {
  let token = sanitizeUniformText(rawToken)
    .replace(/^[\s◦•·▪▫–—\-:]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!token) return '';

  // Remove trailing currency markers attached to numbers ("850.000đ", "850k đ", "550.000 vnđ")
  token = token.replace(/(\d|k)\s*(?:vnđ|vnd|đ)(?=$|[\s,.;:)|/–—-])/giu, '$1');

  // Convert "1tr5" / "1tr450" / "1.5tr" / "2tr" -> "1.500k", "1.450k", "2.000k"
  token = token.replace(
    /\b(\d+)(?:[.,](\d{1,3}))?\s*tr(?:iệu|ieu)?(\d{1,3})?\b/gi,
    (_m, wholeStr: string, decStr?: string, tailStr?: string) => {
      const whole = parseInt(wholeStr, 10);
      if (tailStr) {
        const padded = parseInt(tailStr.padEnd(3, '0').slice(0, 3), 10);
        return formatThousandsK(whole * 1000 + padded);
      }
      if (decStr) {
        const padded = parseInt(decStr.padEnd(3, '0').slice(0, 3), 10);
        return formatThousandsK(whole * 1000 + padded);
      }
      return formatThousandsK(whole * 1000);
    }
  );

  // Convert full VND grouped numbers like "850.000", "1.250.000", "1,250,000" (>= 10,000) -> "850k", "1.250k"
  token = token.replace(
    /\b(\d{1,3}(?:[.,]\d{3})+)\b(?!\s*(?:k|mah|gb|tb|hz|w|mm|cm|inch|%|thang|tháng|nam|năm))/gi,
    (match) => {
      const digits = match.replace(/[.,]/g, '');
      const val = parseInt(digits, 10);
      if (Number.isNaN(val)) return match;
      if (val >= 10_000) {
        return formatThousandsK(val / 1000);
      }
      if (val >= 10) {
        return formatThousandsK(val);
      }
      return match;
    }
  );

  // Convert ungrouped full VND numbers >= 10000 (e.g. "850000", "1250000") -> "850k", "1.250k"
  token = token.replace(
    /\b(\d{5,8})\b(?!\s*(?:k|mah|gb|tb|hz|w|mm|cm|inch|%))/gi,
    (match) => {
      const val = parseInt(match, 10);
      if (Number.isNaN(val) || val < 10_000) return match;
      return formatThousandsK(val / 1000);
    }
  );

  // Normalize existing "k"/"K" suffix (e.g. "850 K" -> "850k", "1250K" -> "1.250k")
  token = token.replace(/\b(\d{1,3}(?:[.,]\d{3})+|\d{1,5})\s*k\b/gi, (_m, numPart: string) => {
    const digits = numPart.replace(/[.,]/g, '');
    const val = parseInt(digits, 10);
    if (Number.isNaN(val) || val <= 0) return _m;
    return formatThousandsK(val);
  });

  // If the entire token is just a bare integer < 10,000 (e.g. "650", "1250"), append "k"
  if (/^\d{2,4}$/.test(token)) {
    const val = parseInt(token, 10);
    if (val >= 10 && val < 10_000) {
      return formatThousandsK(val);
    }
  }

  // Handle labeled price without "k" at the end of token (e.g. "Zin 1250", "OLED GX: 650", "Loại tốt 550")
  token = token.replace(
    /(^|[\s:–—-])(\d{2,4})$/,
    (match, prefix: string, numStr: string) => {
      const val = parseInt(numStr, 10);
      // Avoid turning small option numbers like "Loại 1" / "Loại 2" into "1k"
      if (Number.isNaN(val) || val < 20 || val >= 10_000) return match;
      return `${prefix}${formatThousandsK(val)}`;
    }
  );

  return token.replace(/\s+/g, ' ').trim();
}

/**
 * Split multi-price strings containing "|" or "/" (e.g. "550k | 700k", "550k / 700k")
 * and normalize every price token to clean "XXXk" format.
 */
export function normalizeRetailPriceTokens(prices: string[], priceRaw?: string): string[] {
  const sourceList = prices && prices.length > 0 ? prices : priceRaw ? [priceRaw] : [];
  const expanded: string[] = [];

  for (const entry of sourceList) {
    const cleanEntry = sanitizeUniformText(entry).trim();
    if (!cleanEntry) continue;

    // Split on "|" unconditionally
    const pipeParts = cleanEntry.split(/\s*\|\s*/);
    for (const part of pipeParts) {
      const trimmedPart = part.trim();
      if (!trimmedPart) continue;

      // Split on "/" when both sides contain price numbers (e.g. "550k / 700k" or "550.000 / 700.000")
      const slashParts = trimmedPart.split(/\s*\/\s*/);
      if (
        slashParts.length > 1 &&
        slashParts.every((seg) => /\d{2,}/.test(seg))
      ) {
        for (const sp of slashParts) {
          const normalized = normalizeSingleRetailPriceToken(sp);
          if (normalized) expanded.push(normalized);
        }
      } else {
        const normalized = normalizeSingleRetailPriceToken(trimmedPart);
        if (normalized) expanded.push(normalized);
      }
    }
  }

  return expanded;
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
  const cleanedModel = cleanRetailModelDisplay(item.modelName).fullClean;
  const normalizedPrices = normalizeRetailPriceTokens(item.prices, item.priceRaw);
  const priceText = singlePrice
    ? normalizeSingleRetailPriceToken(singlePrice)
    : normalizedPrices.join(' – ');
  const lines = [
    `[${shopName}] Báo giá ${sanitizeUniformText(categoryName)}`,
    `• Model: ${cleanedModel}`,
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
  const cleanHeaderLabel = cleanRetailModelDisplay(queryLabel).fullClean || queryLabel.trim();
  const lines = [`[${shopName}] Báo giá sửa chữa "${cleanHeaderLabel}":`];
  for (const { item, category } of entries.slice(0, 15)) {
    const cleanedModel = cleanRetailModelDisplay(item.modelName);
    const normalizedPrices = normalizeRetailPriceTokens(item.prices, item.priceRaw);
    const noteSuffix = cleanedModel.note ? ` ${cleanedModel.note}` : '';
    lines.push(
      `• ${sanitizeUniformText(category.name)}${noteSuffix} (${cleanedModel.baseModel}): ${normalizedPrices.join(' – ')}`
    );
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

