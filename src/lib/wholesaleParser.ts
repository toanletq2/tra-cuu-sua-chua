import {
  BATTERY_GRADE_ORDER,
  BatteryGrade,
  ParsedWholesaleLine,
  ScreenGrade,
  SCREEN_GRADE_ORDER,
  SkippedLine,
  WHOLESALE_LIMITS,
  WholesaleBrand,
  WholesaleGrade,
  WholesaleItem,
  WholesaleParseResult,
  WholesalePartType,
  WholesalePriceEntry,
  WholesaleSupplier,
} from '../types';
import {
  expandQueryTokens,
  normalizeIphoneModelName,
  normalizeText,
  sanitizeUniformText,
} from './parser';

// --- BRAND DETECTION & NORMALIZATION ---

function detectBrandFromContext(groupHeader: string): WholesaleBrand | null {
  const norm = normalizeText(groupHeader);
  if (!norm) return null;
  if (/\b(iphone|ip)\b/.test(norm)) return 'iPhone';
  if (/\b(samsung|sam|ss|galaxy)\b/.test(norm)) return 'Samsung';
  if (/\b(oppo|op|reno)\b/.test(norm)) return 'Oppo';
  if (/\b(xiaomi|xm|redmi|poco|mi)\b/.test(norm)) return 'Xiaomi';
  if (/\b(realme|rl)\b/.test(norm)) return 'Realme';
  if (/\b(vivo|vv)\b/.test(norm)) return 'Vivo';
  return null;
}

function formatSmartSuffixes(text: string): string {
  return text
    .replace(/\b(\d+[a-z]?)\s*(?:ultra|utr|ult)\b/gi, '$1 Ultra')
    .replace(/\b(?:ultra|utr|ult)\b/gi, 'Ultra')
    .replace(/\b(\d+[a-z]?)\s*(?:plus|pl|\+)(?=$|[\s/])/gi, '$1 Plus')
    .replace(/\b(?:plus|pl)\b/gi, 'Plus')
    .replace(/\b(\d+[a-z]?)\s*fe\b/gi, '$1 FE')
    .replace(/\bfe\b/gi, 'FE')
    .replace(/\b(\d+[a-z]?)\s*5g\b/gi, '$1 5G')
    .replace(/\b5g\b/gi, '5G')
    .replace(/\b(\d+[a-z]?)\s*4g\b/gi, '$1 4G')
    .replace(/\b4g\b/gi, '4G')
    .replace(/\b(\d+[a-z]?)\s*pro\b/gi, '$1 Pro')
    .replace(/\bpro\b/gi, 'Pro')
    .replace(/\b(\d+[a-z]?)\s*prime\b/gi, '$1 Prime')
    .replace(/\bprime\b/gi, 'Prime')
    .replace(/\blite\b/gi, 'Lite')
    .replace(/\bneo\b/gi, 'Neo')
    .replace(/\bmax\b/gi, 'Max')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatAlphanumericModelCode(code: string): string {
  // Format model codes like a50s -> A50s, c21y -> C21Y, y20s -> Y20s, s22 -> S22, k40 -> K40
  return code
    .replace(/\b([a-z])(\d+)([a-z]{0,2})\b/gi, (_, p1: string, digits: string, suffix: string) => {
      const upperLead = p1.toUpperCase();
      // Keep trailing single 's'/'e'/'i'/'k'/'a'/'c' smartly: C21Y -> C21Y, A50s -> A50s, 9A -> 9A
      const cleanSuffix =
        suffix.length === 1 && ['s', 'e', 'i', 'k'].includes(suffix.toLowerCase())
          ? suffix.toLowerCase()
          : suffix.toUpperCase();
      return `${upperLead}${digits}${cleanSuffix}`;
    })
    .replace(/\b(\d+)([a-z])\b/gi, (_, digits: string, tail: string) => {
      const lower = tail.toLowerCase();
      if (lower === 's') return `${digits}s`;
      return `${digits}${tail.toUpperCase()}`;
    });
}

interface NormalizedSegmentResult {
  brand: WholesaleBrand;
  fullName: string; // e.g. "Samsung A50s", "Redmi Note 11", "Realme C11 2021"
  shortName: string; // e.g. "A50s", "Note 11", "C11 2021"
}

function normalizeSingleSegment(
  rawSegment: string,
  inheritedBrand: WholesaleBrand | null,
  groupBrand: WholesaleBrand | null
): NormalizedSegmentResult {
  const clean = sanitizeUniformText(rawSegment).replace(/\s+/g, ' ').trim();
  const norm = normalizeText(clean);

  // 1. Explicit iPhone prefix
  if (/^(?:i\s*phone|ip)(?=\s|\d|x\b|xr\b|xs\b|se\b|$)/i.test(clean)) {
    const full = normalizeIphoneModelName(clean, 'iPhone');
    const short = full.replace(/^iPhone\s+/i, '').trim() || full;
    return { brand: 'iPhone', fullName: full, shortName: short };
  }

  // 2. Explicit Samsung prefix: ss, samsung, sam
  const ssMatch = clean.match(/^(?:samsung|sam|ss)\b\s*(.*)$/i);
  if (ssMatch) {
    let body = ssMatch[1].trim();
    body = body
      .replace(/^galaxy\s+/i, '')
      .replace(/\bnote\s*(\d+)/gi, 'Note $1')
      .replace(/\bz\s*fold\s*(\d+)/gi, 'Z Fold $1')
      .replace(/\bz\s*flip\s*(\d+)/gi, 'Z Flip $1');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    const full = body ? `Samsung ${body}` : 'Samsung';
    return { brand: 'Samsung', fullName: full, shortName: body || full };
  }

  // 3. Explicit Oppo prefix: op, oppo
  const opMatch = clean.match(/^(?:oppo|op)\b\s*(.*)$/i);
  if (opMatch) {
    let body = opMatch[1].trim();
    body = body
      .replace(/\breno\s*(\d+[a-z]?)/gi, 'Reno $1')
      .replace(/\bfind\s*x\s*(\d+[a-z]?)/gi, 'Find X$1');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    const full = body ? `Oppo ${body}` : 'Oppo';
    return { brand: 'Oppo', fullName: full, shortName: body || full };
  }

  // 4. Explicit Poco (under Xiaomi brand)
  const pocoMatch = clean.match(/^poco\b\s*(.*)$/i);
  if (pocoMatch) {
    const body = formatSmartSuffixes(formatAlphanumericModelCode(pocoMatch[1].trim()));
    const full = body ? `Poco ${body}` : 'Poco';
    return { brand: 'Xiaomi', fullName: full, shortName: full };
  }

  // 5. Explicit Redmi Note / rmn
  const rmnMatch = clean.match(/^(?:rmn|redmi\s*note|rm\s+note)\s*(.*)$/i);
  if (rmnMatch) {
    const body = formatSmartSuffixes(formatAlphanumericModelCode(rmnMatch[1].trim()));
    const full = body ? `Redmi Note ${body}` : 'Redmi Note';
    return { brand: 'Xiaomi', fullName: full, shortName: full };
  }

  // 6. Explicit Redmi or rm + K / Redmi-style codes
  const redmiMatch = clean.match(/^(?:redmi)\b\s*(.*)$/i);
  if (redmiMatch) {
    let body = redmiMatch[1].trim().replace(/^note\s*(\d+)/i, 'Note $1');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    const full = body ? `Redmi ${body}` : 'Redmi';
    return { brand: 'Xiaomi', fullName: full, shortName: full };
  }

  // Disambiguate "rm ..." between Redmi (Note, K) vs Realme (C, Narzo, Q, GT, or standalone numbers)
  const rmMatch = clean.match(/^rm\b\s*(.+)$/i);
  if (rmMatch) {
    const rest = rmMatch[1].trim();
    if (/^(?:note|k\d)/i.test(rest) || groupBrand === 'Xiaomi') {
      let body = rest.replace(/^note\s*(\d+)/i, 'Note $1');
      body = formatSmartSuffixes(formatAlphanumericModelCode(body));
      const full = `Redmi ${body}`;
      return { brand: 'Xiaomi', fullName: full, shortName: full };
    }
    // Realme: C-series, Narzo, Q, GT, or number (rm c21y, rm c11 2021, rm 8)
    let body = rest
      .replace(/^narzo\s*/i, 'Narzo ')
      .replace(/^gt\s*/i, 'GT ');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    const full = `Realme ${body}`;
    return { brand: 'Realme', fullName: full, shortName: body };
  }

  // 7. Explicit Realme prefix: rl, realme
  const rlMatch = clean.match(/^(?:realme|rl)\b\s*(.*)$/i);
  if (rlMatch) {
    let body = rlMatch[1]
      .trim()
      .replace(/^narzo\s*/i, 'Narzo ')
      .replace(/^gt\s*/i, 'GT ');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    const full = body ? `Realme ${body}` : 'Realme';
    return { brand: 'Realme', fullName: full, shortName: body || full };
  }

  // 8. Explicit Xiaomi / Mi prefix: xm, xiaomi, mi
  const xmMatch = clean.match(/^(?:xiaomi|xm|mi)\b\s*(.*)$/i);
  if (xmMatch) {
    let body = xmMatch[1].trim();
    if (/^redmi\b/i.test(body)) {
      return normalizeSingleSegment(body, 'Xiaomi', groupBrand);
    }
    if (/^poco\b/i.test(body)) {
      return normalizeSingleSegment(body, 'Xiaomi', groupBrand);
    }
    if (/^note\b/i.test(body)) {
      body = body.replace(/^note\s*/i, 'Note ');
    }
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    const full = body ? `Xiaomi ${body}` : 'Xiaomi';
    return { brand: 'Xiaomi', fullName: full, shortName: body || full };
  }

  // 9. Explicit Vivo prefix: vv, vivo
  const vvMatch = clean.match(/^(?:vivo|vv)\b\s*(.*)$/i);
  if (vvMatch) {
    const body = formatSmartSuffixes(formatAlphanumericModelCode(vvMatch[1].trim()));
    const full = body ? `Vivo ${body}` : 'Vivo';
    return { brand: 'Vivo', fullName: full, shortName: body || full };
  }

  // --- IMPLICIT STANDALONE MODEL DETECTION (no explicit brand prefix) ---

  // Note X inside Xiaomi group -> Redmi Note X
  if (/^note\s*\d+/i.test(clean) && (inheritedBrand === 'Xiaomi' || groupBrand === 'Xiaomi')) {
    const body = formatSmartSuffixes(
      formatAlphanumericModelCode(clean.replace(/^note\s*/i, ''))
    );
    const full = `Redmi Note ${body}`;
    return { brand: 'Xiaomi', fullName: full, shortName: full };
  }

  // Standalone Oppo signature models: Reno X, F11 Pro, Find X, A3s, A5s, A1k, A15, A15s, A16k, A37, A39, A57, A83, A92-A96
  if (
    /^(?:reno\s*\d+|find\s*x|f\d{1,2}\b|a(?:1k|3s|5s|5k|15s?|16k|37|39|57|83|92|93|94|95|96)\b)/i.test(
      norm
    ) &&
    inheritedBrand !== 'Samsung' &&
    groupBrand !== 'Samsung'
  ) {
    let body = clean
      .replace(/\breno\s*(\d+[a-z]?)/gi, 'Reno $1')
      .replace(/\bfind\s*x\s*(\d+[a-z]?)/gi, 'Find X$1');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    return { brand: 'Oppo', fullName: `Oppo ${body}`, shortName: body };
  }

  // Standalone Vivo signature models: Y11, Y20, V21, S1 Pro
  if (
    /^(?:y\d{2,3}[a-z]?\b|v\d{1,2}[a-z]?\b|s1(?:\s*pro)?\b)/i.test(norm) &&
    inheritedBrand !== 'Samsung' &&
    inheritedBrand !== 'Oppo'
  ) {
    const body = formatSmartSuffixes(formatAlphanumericModelCode(clean));
    return { brand: 'Vivo', fullName: `Vivo ${body}`, shortName: body };
  }

  // Standalone Realme signature models: C11, C21Y, C35, Narzo X
  if (/^(?:c\d{2,3}[a-z]?\b|narzo\b)/i.test(norm) && inheritedBrand !== 'Xiaomi') {
    const body = formatSmartSuffixes(
      formatAlphanumericModelCode(clean.replace(/^narzo\s*/i, 'Narzo '))
    );
    return { brand: 'Realme', fullName: `Realme ${body}`, shortName: body };
  }

  // Standalone Samsung signature models: A50, A30s, S22, Note 10, M51, J7 Pro, Z Fold/Flip
  if (
    /^(?:(?:a|m)\d{2,3}[a-z]?\b|s(?:[6-9]|1\d|2\d)[a-z+]?\b|j\d[a-z]?\b|note\s*\d+|z\s*(?:fold|flip))/i.test(
      norm
    ) &&
    inheritedBrand !== 'Oppo' &&
    groupBrand !== 'Oppo'
  ) {
    let body = clean
      .replace(/\bnote\s*(\d+)/gi, 'Note $1')
      .replace(/\bz\s*fold\s*(\d+)/gi, 'Z Fold $1')
      .replace(/\bz\s*flip\s*(\d+)/gi, 'Z Flip $1');
    body = formatSmartSuffixes(formatAlphanumericModelCode(body));
    return { brand: 'Samsung', fullName: `Samsung ${body}`, shortName: body };
  }

  // Inherited brand from previous "/" segment or group header
  const fallbackBrand = inheritedBrand ?? groupBrand;
  if (fallbackBrand === 'iPhone') {
    const full = normalizeIphoneModelName(clean, 'iPhone');
    const short = full.replace(/^iPhone\s+/i, '').trim() || full;
    return { brand: 'iPhone', fullName: full, shortName: short };
  }
  if (fallbackBrand && fallbackBrand !== 'Khác') {
    const body = formatSmartSuffixes(formatAlphanumericModelCode(clean));
    return {
      brand: fallbackBrand,
      fullName: `${fallbackBrand} ${body}`,
      shortName: body,
    };
  }

  // Check if pure iPhone shorthand without context (e.g. "12 pm", "13pro", "xsm", "6s")
  const asIphone = normalizeIphoneModelName(clean, '');
  if (asIphone.startsWith('iPhone ')) {
    return {
      brand: 'iPhone',
      fullName: asIphone,
      shortName: asIphone.replace(/^iPhone\s+/i, '').trim(),
    };
  }

  // Fallback generic cleanup
  const generic = formatSmartSuffixes(clean);
  return { brand: 'Khác', fullName: generic, shortName: generic };
}

export interface MultiBrandNormalizeResult {
  brand: WholesaleBrand;
  brands: WholesaleBrand[];
  primaryModel: string;
  displayModel: string;
  sharedModels: string[];
}

/**
 * Multi-Brand Model Normalizer supporting shared/compatible screens separated by "/".
 * Examples:
 * - "ss a50/a50s/a30s" -> displayModel: "Samsung A50 / A50s / A30s"
 * - "op a15 / rm c11 2021" -> displayModel: "Oppo A15 / Realme C11 2021"
 * - "ip 12pm" -> displayModel: "iPhone 12 Pro Max"
 */
export function normalizeMultiBrandModel(
  rawModel: string,
  groupHeader = ''
): MultiBrandNormalizeResult {
  const clean = sanitizeUniformText(rawModel).replace(/\s+/g, ' ').trim();
  const groupBrand = detectBrandFromContext(groupHeader);

  const rawSegments = clean
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawSegments.length === 0) {
    return {
      brand: groupBrand ?? 'Khác',
      brands: [groupBrand ?? 'Khác'],
      primaryModel: clean || 'Không rõ',
      displayModel: clean || 'Không rõ',
      sharedModels: [clean || 'Không rõ'],
    };
  }

  const results: NormalizedSegmentResult[] = [];
  let prevBrand: WholesaleBrand | null = null;

  for (const seg of rawSegments) {
    const parsed = normalizeSingleSegment(seg, prevBrand, groupBrand);
    results.push(parsed);
    if (parsed.brand !== 'Khác') {
      prevBrand = parsed.brand;
    }
  }

  // Build compact displayModel: omit repeated brand name on subsequent segments of the SAME brand
  const displayParts: string[] = [];
  let lastShownBrand: WholesaleBrand | null = null;
  for (const r of results) {
    if (
      lastShownBrand &&
      r.brand === lastShownBrand &&
      r.brand !== 'Khác' &&
      !r.shortName.startsWith('Redmi') &&
      !r.shortName.startsWith('Poco')
    ) {
      displayParts.push(r.shortName);
    } else {
      displayParts.push(r.fullName);
    }
    lastShownBrand = r.brand;
  }

  // Deduplicate sharedModels & brands
  const sharedModels: string[] = [];
  const seenModelNorm = new Set<string>();
  for (const r of results) {
    const key = normalizeText(r.fullName);
    if (key && !seenModelNorm.has(key)) {
      seenModelNorm.add(key);
      sharedModels.push(r.fullName.slice(0, WHOLESALE_LIMITS.SHARED_MODEL_ITEM_MAX));
    }
  }

  const brands: WholesaleBrand[] = [];
  for (const r of results) {
    if (!brands.includes(r.brand)) {
      brands.push(r.brand);
    }
  }

  const primaryBrand = brands[0] ?? 'Khác';
  const primaryModel = (sharedModels[0] ?? clean).slice(
    0,
    WHOLESALE_LIMITS.PRIMARY_MODEL_MAX
  );
  const displayModel = displayParts
    .join(' / ')
    .slice(0, WHOLESALE_LIMITS.DISPLAY_MODEL_MAX);

  return {
    brand: primaryBrand,
    brands: brands.slice(0, WHOLESALE_LIMITS.BRANDS_MAX),
    primaryModel,
    displayModel,
    sharedModels: sharedModels.slice(0, WHOLESALE_LIMITS.SHARED_MODELS_MAX),
  };
}

// --- SCREEN GRADE PARSER ---

export function classifyScreenGrade(rawLabel: string): ScreenGrade {
  const norm = normalizeText(rawLabel);
  if (!norm) return 'other';

  // Priority 1: Màn Zin
  if (
    /\b(zin|zin hang|zin khung|co khung|ep kinh|boc may|may thao|chinh hang|goc)\b/.test(
      norm
    )
  ) {
    return 'zin';
  }

  // Priority 2: Phôi OLED / IC
  if (/\b(2ic|ic|oled|amoled|gx|hex|soft|hard)\b/.test(norm)) {
    return 'oled';
  }

  // Priority 3: Phôi Phổ Thông / LCD
  if (/\b(qx|lcd|incell|jk|zy|rj|dd|thuong|lk|linh kien|pho thong)\b/.test(norm)) {
    return 'lcd';
  }

  return 'other';
}

function formatWholesaleAmount(thousands: number): string {
  const rounded = Math.round(thousands);
  if (rounded >= 1000) {
    const formatted = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${formatted}k`;
  }
  return `${rounded}k`;
}

function parseNumericAmountInThousands(numStr: string, unitStr: string): number | null {
  const unit = (unitStr || '').toLowerCase();
  const cleanNum = numStr.trim();

  // Case like "1tr450" or "1.4tr" -> handle via tr unit
  if (unit === 'tr' || unit === 'm') {
    const normalized = parseFloat(cleanNum.replace(',', '.'));
    if (Number.isNaN(normalized) || normalized <= 0) return null;
    return Math.round(normalized * 1000);
  }

  // Case like "1.450.000" or "350.000" (full VND with >= 5 digits when dots stripped)
  const digitsOnly = cleanNum.replace(/[.,]/g, '');
  const rawInt = parseInt(digitsOnly, 10);
  if (Number.isNaN(rawInt) || rawInt <= 0) return null;

  if (unit === 'd' || unit === 'đ' || unit === 'vnd') {
    return rawInt >= 10000 ? Math.round(rawInt / 1000) : rawInt;
  }

  if (rawInt >= 50000) {
    // Written in full VND without unit, e.g. 350000 -> 350k
    return Math.round(rawInt / 1000);
  }

  // Standard wholesale notation in thousands: 220 -> 220k, 1.400k -> 1400k
  return rawInt;
}

function beautifyGradeLabel(rawLabel: string, grade: ScreenGrade): string {
  const clean = sanitizeUniformText(rawLabel)
    .replace(/^[(\[\s]+|[)\]\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    return grade === 'other' ? 'Tiêu chuẩn' : grade.toUpperCase();
  }

  const upperAbbreviations = new Set([
    'qx',
    'ic',
    '2ic',
    'gx',
    'jk',
    'zy',
    'rj',
    'dd',
    'lcd',
    'oled',
    'amoled',
    'hex',
    'lk',
  ]);

  const formatted = clean
    .split(' ')
    .map((word) => {
      const lower = word.toLowerCase();
      if (upperAbbreviations.has(lower)) return word.toUpperCase();
      if (lower === 'incell') return 'Incell';
      if (lower === 'zin') return 'Zin';
      return word;
    })
    .join(' ');

  return (formatted.charAt(0).toUpperCase() + formatted.slice(1)).slice(
    0,
    WHOLESALE_LIMITS.ENTRY_LABEL_MAX
  );
}

/**
 * Parse a wholesale price string containing one or more (Price + Screen Grade) pairs.
 * Supports:
 * - "220 (qx) - 550 (ic)"
 * - "225 qx, 480 ic"
 * - "350k JK - 850k GX - 1400k Zin"
 * - "1.450k zin khung / 2.200k bóc máy"
 * - "320k"
 */
export function parseWholesalePriceEntries(priceRaw: string): WholesalePriceEntry[] {
  const clean = sanitizeUniformText(priceRaw).trim();
  if (!clean) return [];

  // Split into individual segments by common separators: -, –, —, ,, ;, /, |
  const segments = clean
    .split(/\s*(?:[–—,;\/|]|-(?!\d))\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const entries: WholesalePriceEntry[] = [];

  for (const seg of segments) {
    if (entries.length >= WHOLESALE_LIMITS.ENTRIES_MAX) break;

    // Match pattern like "1tr450 zin" first
    const trInlineMatch = seg.match(
      /^(\d+)\s*tr\s*(\d{1,3})?\s*(.*)$/i
    );
    if (trInlineMatch) {
      const millions = parseInt(trInlineMatch[1], 10);
      const fracRaw = trInlineMatch[2] || '';
      const fracThousands = fracRaw
        ? parseInt(fracRaw.padEnd(3, '0'), 10)
        : 0;
      const amount = millions * 1000 + fracThousands;
      const labelRaw = trInlineMatch[3] || '';
      const grade = classifyScreenGrade(labelRaw);
      entries.push({
        amount,
        displayPrice: formatWholesaleAmount(amount).slice(0, WHOLESALE_LIMITS.ENTRY_PRICE_MAX),
        label: beautifyGradeLabel(labelRaw, grade),
        grade,
      });
      continue;
    }

    // Match price + optional label, OR label + price (e.g. "Zin 1400k" or "220 (qx)" or "350k JK")
    const priceFirstMatch = seg.match(
      /^(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?\b\s*(.*)$/i
    );
    if (priceFirstMatch) {
      const amount = parseNumericAmountInThousands(
        priceFirstMatch[1],
        priceFirstMatch[2] || ''
      );
      if (amount && amount > 0) {
        const labelRaw = priceFirstMatch[3] || '';
        const grade = classifyScreenGrade(labelRaw);
        entries.push({
          amount,
          displayPrice: formatWholesaleAmount(amount).slice(
            0,
            WHOLESALE_LIMITS.ENTRY_PRICE_MAX
          ),
          label: beautifyGradeLabel(labelRaw, grade),
          grade,
        });
        continue;
      }
    }

    // Reverse order: Label before price (e.g. "Zin 1.400k", "QX: 220", "GX 850k")
    const labelFirstMatch = seg.match(
      /^([^\d]+?)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?$/i
    );
    if (labelFirstMatch) {
      const amount = parseNumericAmountInThousands(
        labelFirstMatch[2],
        labelFirstMatch[3] || ''
      );
      if (amount && amount > 0) {
        const labelRaw = labelFirstMatch[1].replace(/[:\-]+$/g, '').trim();
        const grade = classifyScreenGrade(labelRaw);
        entries.push({
          amount,
          displayPrice: formatWholesaleAmount(amount).slice(
            0,
            WHOLESALE_LIMITS.ENTRY_PRICE_MAX
          ),
          label: beautifyGradeLabel(labelRaw, grade),
          grade,
        });
      }
    }
  }

  return entries;
}

// --- SMART BATTERY PARSER (GIÁ SỈ PIN) ---

export function classifyBatteryGrade(rawLabel: string): BatteryGrade | null {
  const norm = normalizeText(rawLabel);
  if (!norm) return null;

  // Priority 1: Loại 2 (Pin DLC / Loại Tốt)
  if (
    /\b(dlc|dung luong cao|pisen|deji|bison|zin|nguyen hop|sang co|loai tot|loai 2|cao)\b/.test(
      norm
    )
  ) {
    return 'bat_dlc';
  }

  // Priority 2: Loại 1 (Pin Chuẩn / Thường)
  if (/\b(thuong|chuan|eu|phoi|khong co|loai 1)\b/.test(norm)) {
    return 'bat_std';
  }

  return null;
}

function beautifyBatteryLabel(rawLabel: string, grade: BatteryGrade): string {
  const clean = sanitizeUniformText(rawLabel)
    .replace(/^[(\[\s]+|[)\]\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    return grade === 'bat_std' ? 'Pin Chuẩn' : 'Pin DLC';
  }

  const upperAbbr = new Set(['dlc', 'eu']);
  const titleWords = new Set(['pisen', 'deji', 'bison', 'zin', 'pin']);

  const formatted = clean
    .split(' ')
    .map((word) => {
      const lower = word.toLowerCase();
      if (upperAbbr.has(lower)) return word.toUpperCase();
      if (titleWords.has(lower)) {
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }
      return word;
    })
    .join(' ');

  return (formatted.charAt(0).toUpperCase() + formatted.slice(1)).slice(
    0,
    WHOLESALE_LIMITS.ENTRY_LABEL_MAX
  );
}

/**
 * Parse a wholesale battery price string into Loại 1 (Pin Chuẩn / Thường) and Loại 2 (Pin DLC / Loại Tốt).
 * Supports:
 * - Labeled keywords: "165k (chuẩn) - 210k (DLC)", "150k EU - 220k Pisen", "180k không cổ - 240k sàng cổ"
 * - 2 plain numbers: "165k - 210k" or "165 / 210" -> 1st = bat_std, 2nd = bat_dlc
 * - 1 plain number: "95k" -> bat_std
 */
export function parseWholesaleBatteryPriceEntries(
  priceRaw: string
): WholesalePriceEntry[] {
  const clean = sanitizeUniformText(priceRaw).trim();
  if (!clean) return [];

  const segments = clean
    .split(/\s*(?:[–—,;\/|]|-(?!\d))\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  interface RawParsedSeg {
    amount: number;
    displayPrice: string;
    labelRaw: string;
    detectedGrade: BatteryGrade | null;
  }

  const rawParsed: RawParsedSeg[] = [];

  for (const seg of segments) {
    if (rawParsed.length >= WHOLESALE_LIMITS.ENTRIES_MAX) break;

    const trInlineMatch = seg.match(/^(\d+)\s*tr\s*(\d{1,3})?\s*(.*)$/i);
    if (trInlineMatch) {
      const millions = parseInt(trInlineMatch[1], 10);
      const fracRaw = trInlineMatch[2] || '';
      const fracThousands = fracRaw ? parseInt(fracRaw.padEnd(3, '0'), 10) : 0;
      const amount = millions * 1000 + fracThousands;
      const labelRaw = trInlineMatch[3] || '';
      rawParsed.push({
        amount,
        displayPrice: formatWholesaleAmount(amount).slice(
          0,
          WHOLESALE_LIMITS.ENTRY_PRICE_MAX
        ),
        labelRaw,
        detectedGrade: classifyBatteryGrade(labelRaw),
      });
      continue;
    }

    const priceFirstMatch = seg.match(
      /^(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?\b\s*(.*)$/i
    );
    if (priceFirstMatch) {
      const amount = parseNumericAmountInThousands(
        priceFirstMatch[1],
        priceFirstMatch[2] || ''
      );
      if (amount && amount > 0) {
        const labelRaw = priceFirstMatch[3] || '';
        rawParsed.push({
          amount,
          displayPrice: formatWholesaleAmount(amount).slice(
            0,
            WHOLESALE_LIMITS.ENTRY_PRICE_MAX
          ),
          labelRaw,
          detectedGrade: classifyBatteryGrade(labelRaw),
        });
        continue;
      }
    }

    const labelFirstMatch = seg.match(
      /^([^\d]+?)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?$/i
    );
    if (labelFirstMatch) {
      const amount = parseNumericAmountInThousands(
        labelFirstMatch[2],
        labelFirstMatch[3] || ''
      );
      if (amount && amount > 0) {
        const labelRaw = labelFirstMatch[1].replace(/[:\-]+$/g, '').trim();
        rawParsed.push({
          amount,
          displayPrice: formatWholesaleAmount(amount).slice(
            0,
            WHOLESALE_LIMITS.ENTRY_PRICE_MAX
          ),
          labelRaw,
          detectedGrade: classifyBatteryGrade(labelRaw),
        });
      }
    }
  }

  // Resolve positional fallback for any unlabeled battery entries
  let hasAssignedStd = rawParsed.some((r) => r.detectedGrade === 'bat_std');
  return rawParsed.map((seg, idx) => {
    let grade: BatteryGrade;
    if (seg.detectedGrade) {
      grade = seg.detectedGrade;
    } else if (rawParsed.length === 1) {
      grade = 'bat_std';
    } else if (idx === 0 && !hasAssignedStd) {
      grade = 'bat_std';
      hasAssignedStd = true;
    } else if (!hasAssignedStd && idx < rawParsed.length - 1) {
      grade = 'bat_std';
      hasAssignedStd = true;
    } else {
      grade = 'bat_dlc';
    }

    return {
      amount: seg.amount,
      displayPrice: seg.displayPrice,
      label: beautifyBatteryLabel(seg.labelRaw, grade),
      grade,
    };
  });
}

/**
 * Normalize an entire raw wholesale text table (multi-brand model names & clean spacing).
 */
export function normalizeWholesaleRawText(rawText: string): {
  normalizedText: string;
  changedLinesCount: number;
  changes: Array<{ lineNumber: number; before: string; after: string }>;
} {
  const cleanRaw = sanitizeUniformText(rawText);
  const lines = cleanRaw.split('\n');
  let currentGroup = '';
  const outputLines: string[] = [];
  const changes: Array<{ lineNumber: number; before: string; after: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      outputLines.push('');
      continue;
    }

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
      // Group header
      const header = beforeColon
        .replace(/\b(?:i\s*phone|ip)\b/gi, 'iPhone')
        .replace(/\b(?:samsung|ss)\b/gi, 'Samsung')
        .replace(/\b(?:oppo|op)\b/gi, 'Oppo')
        .replace(/\b(?:xiaomi|xm)\b/gi, 'Xiaomi')
        .replace(/\b(?:realme|rl)\b/gi, 'Realme')
        .replace(/\b(?:vivo|vv)\b/gi, 'Vivo')
        .replace(/\s+/g, ' ')
        .trim();
      const formattedHeader =
        header.startsWith('iPhone')
          ? header
          : header.charAt(0).toUpperCase() + header.slice(1);
      currentGroup = formattedHeader;
      nextLine = `${formattedHeader}:`;
    } else if (beforeColon.length > 0 && afterColon.length > 0) {
      const normalized = normalizeMultiBrandModel(beforeColon, currentGroup);
      const cleanPrice = afterColon
        .replace(/\s*[–—-]\s*/g, ' – ')
        .replace(/\s*,\s*/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
      nextLine = `${bulletPrefix}${normalized.displayModel}: ${cleanPrice}`;
    }

    if (nextLine !== trimmed) {
      changes.push({ lineNumber: i + 1, before: trimmed, after: nextLine });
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
 * Parse a supplier's raw wholesale text into structured WholesaleItem payloads.
 * Supports both 'screen' (Màn hình) and 'battery' (Pin).
 */
export function parseWholesaleRawTable(
  rawText: string,
  partType: WholesalePartType = 'screen'
): WholesaleParseResult {
  const cleanRaw = sanitizeUniformText(rawText);
  const lines = cleanRaw.split('\n');
  const items: ParsedWholesaleLine[] = [];
  const groupsSet = new Set<string>();
  const skipped: SkippedLine[] = [];
  let currentGroup = '';

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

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
        reason: 'Thiếu dấu ":" ngăn cách tên model và giá sỉ',
      });
      continue;
    }

    const beforeColon = cleaned.slice(0, colonIndex).trim();
    const afterColon = cleaned.slice(colonIndex + 1).trim();

    if (beforeColon.length > 0 && afterColon.length === 0) {
      currentGroup = beforeColon.slice(0, 120);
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

    const entries =
      partType === 'battery'
        ? parseWholesaleBatteryPriceEntries(afterColon)
        : parseWholesalePriceEntries(afterColon);

    if (entries.length === 0) {
      skipped.push({
        lineNumber,
        content: rawLine,
        reason: 'Không nhận diện được mức giá hợp lệ sau dấu ":"',
      });
      continue;
    }

    if (items.length >= WHOLESALE_LIMITS.ITEM_COUNT_MAX) {
      skipped.push({
        lineNumber,
        content: rawLine,
        reason: `Vượt quá giới hạn ${WHOLESALE_LIMITS.ITEM_COUNT_MAX} dòng mỗi nhà cung cấp`,
      });
      continue;
    }

    const normalized = normalizeMultiBrandModel(beforeColon, currentGroup);

    items.push({
      partType,
      brand: normalized.brand,
      brands: normalized.brands,
      primaryModel: normalized.primaryModel,
      displayModel: normalized.displayModel,
      sharedModels: normalized.sharedModels,
      groupName: currentGroup,
      priceRaw: afterColon.slice(0, WHOLESALE_LIMITS.PRICE_RAW_MAX),
      entries,
      lineNumber,
    });
  }

  return {
    items,
    groups: Array.from(groupsSet),
    skipped,
  };
}

// --- SEARCH & CROSS-SUPPLIER COMPARISON ENGINE ---

export interface WholesaleSupplierQuoteRow {
  itemId: string;
  supplierId: string;
  supplierName: string;
  supplierNote: string;
  supplierUpdatedAt: Date | null;
  itemDisplayModel: string;
  amount: number;
  displayPrice: string;
  label: string;
  grade: WholesaleGrade;
  isCheapest: boolean;
}

export interface WholesaleGradeSection {
  grade: WholesaleGrade;
  minAmount: number;
  quotes: WholesaleSupplierQuoteRow[];
}

export interface WholesaleComparisonCardData {
  key: string;
  partType: WholesalePartType;
  brand: WholesaleBrand;
  brands: WholesaleBrand[];
  primaryTitle: string;
  sharedModels: string[];
  gradeSections: WholesaleGradeSection[];
  bestScore: number;
}

function expandWholesaleQueryTokens(rawQuery: string): string[] {
  const base = expandQueryTokens(rawQuery);
  const expanded: string[] = [];
  for (const token of base) {
    if (token === 'op') expanded.push('oppo');
    else if (token === 'xm') expanded.push('xiaomi');
    else if (token === 'rl') expanded.push('realme');
    else if (token === 'vv') expanded.push('vivo');
    else if (token === 'rmn') {
      expanded.push('redmi', 'note');
    } else if (/^rmn(\d+)/.test(token)) {
      const m = token.match(/^rmn(\d+.*)$/);
      if (m) expanded.push('redmi', 'note', m[1]);
    } else {
      expanded.push(token);
    }
  }
  return expanded;
}

/**
 * Search wholesale items across all suppliers and merge compatible/shared models
 * into 1 unified comparison card per (partType + model family), grouped by grade and sorted lowest price first.
 */
interface IndexedWholesaleSearchMeta {
  searchable: string;
  words: string[];
  sharedNorms: string[];
}

const wholesaleSearchIndexCache = new WeakMap<
  WholesaleItem,
  IndexedWholesaleSearchMeta
>();

function getWholesaleSearchMeta(item: WholesaleItem): IndexedWholesaleSearchMeta {
  const cached = wholesaleSearchIndexCache.get(item);
  if (cached) return cached;

  const searchable = normalizeText(
    [
      item.displayModel,
      ...item.sharedModels,
      item.brand,
      ...item.brands,
      item.groupName,
      ...item.entries.map((e) => e.label),
    ].join(' ')
  );
  const words = searchable
    .replace(/[/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const sharedNorms = item.sharedModels.map((m) => normalizeText(m));

  const indexed: IndexedWholesaleSearchMeta = { searchable, words, sharedNorms };
  wholesaleSearchIndexCache.set(item, indexed);
  return indexed;
}

export function buildWholesaleComparisonCards(
  items: WholesaleItem[],
  suppliersMap: Map<string, WholesaleSupplier>,
  query: string,
  activeBrand: WholesaleBrand | 'all',
  partTypeFilter: WholesalePartType | 'all' = 'all'
): WholesaleComparisonCardData[] {
  const tokens = expandWholesaleQueryTokens(query);

  // 1. Filter & score matching wholesale items
  const matched: Array<{ item: WholesaleItem; partType: WholesalePartType; score: number }> = [];

  for (const item of items) {
    if (!suppliersMap.has(item.supplierId)) continue;

    const itemPartType: WholesalePartType = item.partType === 'battery' ? 'battery' : 'screen';
    if (partTypeFilter !== 'all' && itemPartType !== partTypeFilter) {
      continue;
    }

    if (
      activeBrand !== 'all' &&
      item.brand !== activeBrand &&
      !item.brands.includes(activeBrand)
    ) {
      continue;
    }

    if (tokens.length === 0) {
      matched.push({ item, partType: itemPartType, score: 0 });
      continue;
    }

    // WeakMap-cached normalized tokens for sub-millisecond search
    const { searchable, words, sharedNorms } = getWholesaleSearchMeta(item);

    let ok = true;
    let score = 0;

    for (const token of tokens) {
      const exact = words.includes(token);
      const prefix = words.some((w) => w.startsWith(token));
      const substr = searchable.includes(token);

      if (exact) score += 30;
      else if (prefix) score += 18;
      else if (substr && !/^\d+[a-z]?$/.test(token)) score += 10;
      else {
        ok = false;
        break;
      }
    }

    if (!ok) continue;

    // Bonus for tight match against any sharedModel
    const joinedQuery = tokens.join(' ');
    if (sharedNorms.some((m) => m === joinedQuery)) {
      score += 80;
    } else if (sharedNorms.some((m) => m.includes(joinedQuery))) {
      score += 35;
    }

    matched.push({ item, partType: itemPartType, score });
  }

  if (matched.length === 0) return [];

  // 2. Group matching items that share ANY canonical model name AND the same partType via Union-Find
  const parent = matched.map((_, idx) => idx);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const modelKeyToFirstIndex = new Map<string, number>();
  matched.forEach(({ item, partType }, idx) => {
    const keys = item.sharedModels.length > 0 ? item.sharedModels : [item.primaryModel];
    for (const modelName of keys) {
      const k = `${partType}::${normalizeText(modelName)}`;
      if (!normalizeText(modelName)) continue;
      const existingIdx = modelKeyToFirstIndex.get(k);
      if (existingIdx !== undefined) {
        union(existingIdx, idx);
      } else {
        modelKeyToFirstIndex.set(k, idx);
      }
    }
  });

  // Collect clusters
  const clusters = new Map<
    number,
    Array<{ item: WholesaleItem; partType: WholesalePartType; score: number }>
  >();
  matched.forEach((entry, idx) => {
    const root = find(idx);
    const list = clusters.get(root);
    if (list) list.push(entry);
    else clusters.set(root, [entry]);
  });

  // 3. Build unified comparison card per cluster
  const cards: WholesaleComparisonCardData[] = [];

  for (const clusterEntries of clusters.values()) {
    const clusterPartType = clusterEntries[0].partType;
    let bestScore = 0;
    const allShared: string[] = [];
    const seenShared = new Set<string>();
    const allBrands: WholesaleBrand[] = [];
    const gradeMap = new Map<WholesaleGrade, WholesaleSupplierQuoteRow[]>();

    for (const { item, score } of clusterEntries) {
      if (score > bestScore) bestScore = score;
      for (const b of item.brands) {
        if (!allBrands.includes(b)) allBrands.push(b);
      }
      const models = item.sharedModels.length > 0 ? item.sharedModels : [item.primaryModel];
      for (const m of models) {
        const k = normalizeText(m);
        if (k && !seenShared.has(k)) {
          seenShared.add(k);
          allShared.push(m);
        }
      }

      const supplier = suppliersMap.get(item.supplierId);
      if (!supplier) continue;

      const freshnessDate =
        clusterPartType === 'battery'
          ? (supplier.batteryUpdatedAt ?? item.updatedAt ?? supplier.updatedAt ?? null)
          : (supplier.screenUpdatedAt ?? item.updatedAt ?? supplier.updatedAt ?? null);

      for (const priceEntry of item.entries) {
        const quoteRow: WholesaleSupplierQuoteRow = {
          itemId: item.id,
          supplierId: supplier.id,
          supplierName: supplier.name,
          supplierNote: supplier.note,
          supplierUpdatedAt: freshnessDate,
          itemDisplayModel: item.displayModel,
          amount: priceEntry.amount,
          displayPrice: priceEntry.displayPrice,
          label: priceEntry.label,
          grade: priceEntry.grade,
          isCheapest: false,
        };
        const arr = gradeMap.get(priceEntry.grade);
        if (arr) arr.push(quoteRow);
        else gradeMap.set(priceEntry.grade, [quoteRow]);
      }
    }

    // Choose best primary title: if user searched a specific model in allShared, highlight that model first!
    let primaryTitle = allShared[0] ?? clusterEntries[0].item.primaryModel;
    if (tokens.length > 0) {
      const matchedSpecific = allShared.find((m) => {
        const mNorm = normalizeText(m);
        return tokens.every((t) => mNorm.includes(t));
      });
      if (matchedSpecific) {
        primaryTitle = matchedSpecific;
      }
    }

    // Build sorted grade sections and flag lowest price as "Rẻ nhất"
    const gradeOrder: WholesaleGrade[] =
      clusterPartType === 'battery' ? BATTERY_GRADE_ORDER : SCREEN_GRADE_ORDER;
    const gradeSections: WholesaleGradeSection[] = [];
    for (const grade of gradeOrder) {
      const rows = gradeMap.get(grade);
      if (!rows || rows.length === 0) continue;

      rows.sort((a, b) => a.amount - b.amount || a.supplierName.localeCompare(b.supplierName, 'vi'));
      const minAmount = rows[0].amount;
      for (const r of rows) {
        r.isCheapest = r.amount === minAmount;
      }

      gradeSections.push({
        grade,
        minAmount,
        quotes: rows,
      });
    }

    cards.push({
      key: `${clusterPartType}::${normalizeText(allShared.join('|') || primaryTitle)}`,
      partType: clusterPartType,
      brand: allBrands[0] ?? 'Khác',
      brands: allBrands,
      primaryTitle,
      sharedModels: allShared,
      gradeSections,
      bestScore,
    });
  }

  cards.sort((a, b) => {
    if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
    const titleDiff = a.primaryTitle.localeCompare(b.primaryTitle, 'vi');
    if (titleDiff !== 0) return titleDiff;
    return a.partType === b.partType ? 0 : a.partType === 'screen' ? -1 : 1;
  });

  return cards;
}

export interface WholesaleModelAccordionGroup {
  key: string;
  brand: WholesaleBrand;
  brands: WholesaleBrand[];
  primaryTitle: string;
  sharedModels: string[];
  screenCard: WholesaleComparisonCardData | null;
  batteryCard: WholesaleComparisonCardData | null;
  supplierCount: number;
  bestScore: number;
}

function mergeComparisonCardsOfSamePart(
  cards: WholesaleComparisonCardData[],
  partType: WholesalePartType,
  primaryTitle: string,
  allShared: string[],
  allBrands: WholesaleBrand[]
): WholesaleComparisonCardData | null {
  if (cards.length === 0) return null;
  if (cards.length === 1) return cards[0];

  const gradeMap = new Map<WholesaleGrade, WholesaleSupplierQuoteRow[]>();
  let bestScore = 0;

  for (const card of cards) {
    if (card.bestScore > bestScore) bestScore = card.bestScore;
    for (const section of card.gradeSections) {
      const existing = gradeMap.get(section.grade) ?? [];
      for (const q of section.quotes) {
        existing.push({ ...q, isCheapest: false });
      }
      gradeMap.set(section.grade, existing);
    }
  }

  const gradeOrder: WholesaleGrade[] =
    partType === 'battery' ? BATTERY_GRADE_ORDER : SCREEN_GRADE_ORDER;
  const gradeSections: WholesaleGradeSection[] = [];

  for (const grade of gradeOrder) {
    const rows = gradeMap.get(grade);
    if (!rows || rows.length === 0) continue;
    rows.sort((a, b) => a.amount - b.amount || a.supplierName.localeCompare(b.supplierName, 'vi'));
    const minAmount = rows[0].amount;
    for (const r of rows) {
      r.isCheapest = r.amount === minAmount;
    }
    gradeSections.push({ grade, minAmount, quotes: rows });
  }

  return {
    key: `${partType}::${normalizeText(allShared.join('|') || primaryTitle)}`,
    partType,
    brand: allBrands[0] ?? 'Khác',
    brands: allBrands,
    primaryTitle,
    sharedModels: allShared,
    gradeSections,
    bestScore,
  };
}

/**
 * Group Screen and Battery comparison cards belonging to the same phone model family
 * into a single 3-level Accordion entry (Layer 2 collapsed model row -> Layer 3 expanded Screen + Battery details).
 */
export function groupComparisonCardsByModel(
  cards: WholesaleComparisonCardData[]
): WholesaleModelAccordionGroup[] {
  if (cards.length === 0) return [];

  // Union-Find across screen & battery cards that share any normalized model name
  const parent = cards.map((_, idx) => idx);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const modelKeyToFirstIndex = new Map<string, number>();
  cards.forEach((card, idx) => {
    const keys = card.sharedModels.length > 0 ? card.sharedModels : [card.primaryTitle];
    for (const m of keys) {
      const k = normalizeText(m);
      if (!k) continue;
      const existing = modelKeyToFirstIndex.get(k);
      if (existing !== undefined) {
        union(existing, idx);
      } else {
        modelKeyToFirstIndex.set(k, idx);
      }
    }
  });

  const clusters = new Map<number, WholesaleComparisonCardData[]>();
  cards.forEach((card, idx) => {
    const root = find(idx);
    const list = clusters.get(root);
    if (list) list.push(card);
    else clusters.set(root, [card]);
  });

  const groups: WholesaleModelAccordionGroup[] = [];

  for (const clusterCards of clusters.values()) {
    let bestScore = 0;
    const allShared: string[] = [];
    const seenShared = new Set<string>();
    const allBrands: WholesaleBrand[] = [];
    const supplierIds = new Set<string>();
    const screenCards: WholesaleComparisonCardData[] = [];
    const batteryCards: WholesaleComparisonCardData[] = [];

    for (const card of clusterCards) {
      if (card.bestScore > bestScore) bestScore = card.bestScore;
      for (const b of card.brands) {
        if (!allBrands.includes(b)) allBrands.push(b);
      }
      const models = card.sharedModels.length > 0 ? card.sharedModels : [card.primaryTitle];
      for (const m of models) {
        const k = normalizeText(m);
        if (k && !seenShared.has(k)) {
          seenShared.add(k);
          allShared.push(m);
        }
      }
      for (const section of card.gradeSections) {
        for (const q of section.quotes) {
          supplierIds.add(q.supplierId);
        }
      }
      if (card.partType === 'battery') batteryCards.push(card);
      else screenCards.push(card);
    }

    // Prefer highest-scored card's primaryTitle (preserves exact search-matched shared model name)
    const sortedByScore = [...clusterCards].sort((a, b) => b.bestScore - a.bestScore);
    const primaryTitle = sortedByScore[0].primaryTitle;

    const screenCard = mergeComparisonCardsOfSamePart(
      screenCards,
      'screen',
      primaryTitle,
      allShared,
      allBrands
    );
    const batteryCard = mergeComparisonCardsOfSamePart(
      batteryCards,
      'battery',
      primaryTitle,
      allShared,
      allBrands
    );

    groups.push({
      key: `model::${normalizeText(allShared.join('|') || primaryTitle)}`,
      brand: allBrands[0] ?? 'Khác',
      brands: allBrands,
      primaryTitle,
      sharedModels: allShared,
      screenCard,
      batteryCard,
      supplierCount: supplierIds.size,
      bestScore,
    });
  }

  groups.sort((a, b) => {
    if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
    return a.primaryTitle.localeCompare(b.primaryTitle, 'vi');
  });

  return groups;
}

/**
 * Format relative freshness label for supplier price updates (e.g. "Vừa xong", "Hôm nay", "Hôm qua", "2 ngày trước").
 */
export function formatRelativeFreshness(date: Date | null | undefined): {
  text: string;
  isStale: boolean;
} {
  if (!date) return { text: 'Chưa rõ ngày', isStale: true };
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs >= -60_000 && diffMs < 5 * 60_000) {
    return { text: 'Vừa xong', isStale: false };
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return { text: 'Hôm nay', isStale: false };
  if (diffDays === 1) return { text: 'Hôm qua', isStale: false };
  if (diffDays < 7) return { text: `${diffDays} ngày trước`, isStale: diffDays >= 5 };
  if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return { text: `${weeks} tuần trước`, isStale: true };
  }
  const months = Math.floor(diffDays / 30);
  return { text: `${months} tháng trước`, isStale: true };
}

// --- INLINE QUICK EDIT HELPERS & 2-WAY RAW TEXT SYNC ---

const DEFAULT_GRADE_CANONICAL_LABEL: Record<WholesaleGrade, string> = {
  lcd: 'QX',
  oled: 'IC',
  zin: 'Zin',
  other: 'Khác',
  bat_std: 'Chuẩn',
  bat_dlc: 'DLC',
};

/**
 * Parse a single grade's quick-edit input field (e.g. "215k", "215", "215k (JK)", "1.250k", "135k EU")
 * into one or more WholesalePriceEntry objects explicitly tagged with `grade`.
 */
export function parseWholesaleGradeFieldInput(
  rawInput: string,
  grade: WholesaleGrade,
  fallbackLabel?: string
): WholesalePriceEntry[] {
  const clean = sanitizeUniformText(rawInput).trim();
  if (!clean) return [];

  const isBatteryGrade = grade === 'bat_std' || grade === 'bat_dlc';
  const defaultLabel = (fallbackLabel && fallbackLabel.trim()) || DEFAULT_GRADE_CANONICAL_LABEL[grade];

  const segments = clean
    .split(/\s*(?:[–—;\/|]|-(?!\d))\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const results: WholesalePriceEntry[] = [];

  for (const seg of segments) {
    let amount: number | null = null;
    let labelRaw = '';

    const trInlineMatch = seg.match(/^(\d+)\s*tr\s*(\d{1,3})?\s*(.*)$/i);
    if (trInlineMatch) {
      const millions = parseInt(trInlineMatch[1], 10);
      const fracRaw = trInlineMatch[2] || '';
      const fracThousands = fracRaw ? parseInt(fracRaw.padEnd(3, '0'), 10) : 0;
      amount = millions * 1000 + fracThousands;
      labelRaw = trInlineMatch[3] || '';
    } else {
      const priceFirstMatch = seg.match(
        /^(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?\b\s*(.*)$/i
      );
      if (priceFirstMatch) {
        amount = parseNumericAmountInThousands(
          priceFirstMatch[1],
          priceFirstMatch[2] || ''
        );
        labelRaw = priceFirstMatch[3] || '';
      } else {
        const labelFirstMatch = seg.match(
          /^([^\d]+?)\s*(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?$/i
        );
        if (labelFirstMatch) {
          amount = parseNumericAmountInThousands(
            labelFirstMatch[2],
            labelFirstMatch[3] || ''
          );
          labelRaw = labelFirstMatch[1].replace(/[:\-]+$/g, '').trim();
        }
      }
    }

    if (!amount || amount <= 0) continue;

    const cleanedNote = labelRaw.replace(/^[(\[\s]+|[)\]\s]+$/g, '').trim();
    const finalLabel = cleanedNote
      ? isBatteryGrade
        ? beautifyBatteryLabel(cleanedNote, grade)
        : beautifyGradeLabel(cleanedNote, grade)
      : defaultLabel.slice(0, WHOLESALE_LIMITS.ENTRY_LABEL_MAX);

    results.push({
      amount: Math.min(amount, 100000000),
      displayPrice: formatWholesaleAmount(amount).slice(
        0,
        WHOLESALE_LIMITS.ENTRY_PRICE_MAX
      ),
      label: finalLabel,
      grade,
    });
  }

  return results;
}

/**
 * Format structured wholesale price entries into a clean, canonical raw-text price portion
 * that round-trips cleanly through Smart Text Parser (e.g. "215k (QX) - 540k (IC)" or "135k (EU) - 185k (DLC)").
 */
export function formatWholesaleEntriesToPriceRaw(
  entries: WholesalePriceEntry[],
  partType: WholesalePartType
): string {
  const gradeOrder: WholesaleGrade[] =
    partType === 'battery' ? BATTERY_GRADE_ORDER : SCREEN_GRADE_ORDER;

  const sorted = [...entries].sort((a, b) => {
    const gDiff = gradeOrder.indexOf(a.grade) - gradeOrder.indexOf(b.grade);
    if (gDiff !== 0) return gDiff;
    return a.amount - b.amount;
  });

  const parts = sorted.map((entry) => {
    const cleanLabel = sanitizeUniformText(entry.label)
      .replace(/[()]/g, '')
      .trim();
    const tag = cleanLabel || DEFAULT_GRADE_CANONICAL_LABEL[entry.grade];
    return `${entry.displayPrice} (${tag})`;
  });

  return parts.join(' - ').slice(0, WHOLESALE_LIMITS.PRICE_RAW_MAX);
}

/**
 * Find the line index inside a supplier's rawText / batteryRawText that corresponds to a wholesale item/model.
 */
function findMatchingRawLineIndex(
  lines: string[],
  targetDisplayModel: string,
  targetPrimaryModel: string,
  targetSharedModels: string[]
): number {
  const targetKeys = new Set<string>();
  const addKey = (val: string) => {
    const norm = normalizeText(val);
    if (norm) targetKeys.add(norm);
  };
  addKey(targetDisplayModel);
  addKey(targetPrimaryModel);
  for (const m of targetSharedModels) addKey(m);

  let currentGroup = '';
  let fallbackSharedMatchIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    const cleaned = rawLine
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
    if (beforeColon.length === 0) continue;

    const normalized = normalizeMultiBrandModel(beforeColon, currentGroup);
    const lineDisplayNorm = normalizeText(normalized.displayModel);
    const linePrimaryNorm = normalizeText(normalized.primaryModel);

    // Exact match on displayModel or primaryModel wins immediately
    if (
      lineDisplayNorm === normalizeText(targetDisplayModel) ||
      (targetPrimaryModel && linePrimaryNorm === normalizeText(targetPrimaryModel))
    ) {
      return i;
    }

    // Fallback: any shared model overlaps
    if (fallbackSharedMatchIdx === -1) {
      const overlaps = normalized.sharedModels.some((m) =>
        targetKeys.has(normalizeText(m))
      );
      if (overlaps) {
        fallbackSharedMatchIdx = i;
      }
    }
  }

  return fallbackSharedMatchIdx;
}

/**
 * 2-way Raw Text synchronization when updating or adding a model quote for a supplier.
 * Overwrites the matching line in-place, or inserts cleanly under the matching brand header / end of file.
 */
export function syncWholesaleRawTextOnUpsert(params: {
  rawText: string;
  targetItem: WholesaleItem | null;
  displayModel: string;
  primaryModel: string;
  sharedModels: string[];
  brand: WholesaleBrand;
  priceRaw: string;
}): string {
  const cleanRaw = sanitizeUniformText(params.rawText);
  const newLine = `${sanitizeUniformText(params.displayModel).trim()}: ${sanitizeUniformText(params.priceRaw).trim()}`;

  if (!cleanRaw.trim()) {
    return newLine.slice(0, WHOLESALE_LIMITS.RAW_TEXT_MAX);
  }

  const lines = cleanRaw.split('\n');
  const matchIdx = findMatchingRawLineIndex(
    lines,
    params.targetItem?.displayModel ?? params.displayModel,
    params.targetItem?.primaryModel ?? params.primaryModel,
    params.targetItem?.sharedModels ?? params.sharedModels
  );

  if (matchIdx !== -1) {
    lines[matchIdx] = newLine;
    return lines.join('\n').slice(0, WHOLESALE_LIMITS.RAW_TEXT_MAX);
  }

  // Not found in rawText -> try to insert at the end of a matching brand group section
  let matchingGroupLastLineIdx = -1;
  let insideMatchingGroup = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    const cleaned = trimmed
      .replace(/^[•◦▪▫●○►▶➤\-–—*+]\s*/, '')
      .replace(/^o\s+/i, '')
      .trim();
    const colonIdx = cleaned.indexOf(':');

    if (colonIdx > 0 && cleaned.slice(colonIdx + 1).trim().length === 0) {
      const headerName = cleaned.slice(0, colonIdx).trim();
      const headerBrand = detectBrandFromContext(headerName);
      if (headerBrand === params.brand) {
        insideMatchingGroup = true;
        matchingGroupLastLineIdx = i;
      } else {
        insideMatchingGroup = false;
      }
      continue;
    }

    if (insideMatchingGroup) {
      matchingGroupLastLineIdx = i;
    }
  }

  if (matchingGroupLastLineIdx !== -1) {
    lines.splice(matchingGroupLastLineIdx + 1, 0, newLine);
  } else {
    // Trim trailing blank lines then append
    while (lines.length > 0 && !lines[lines.length - 1].trim()) {
      lines.pop();
    }
    lines.push(newLine);
  }

  return lines.join('\n').slice(0, WHOLESALE_LIMITS.RAW_TEXT_MAX);
}

/**
 * 2-way Raw Text synchronization when deleting a model from a supplier.
 */
export function syncWholesaleRawTextOnDelete(
  rawText: string,
  targetItem: WholesaleItem
): string {
  const cleanRaw = sanitizeUniformText(rawText);
  if (!cleanRaw.trim()) return '';

  const lines = cleanRaw.split('\n');
  const matchIdx = findMatchingRawLineIndex(
    lines,
    targetItem.displayModel,
    targetItem.primaryModel,
    targetItem.sharedModels
  );

  if (matchIdx === -1) {
    return cleanRaw.slice(0, WHOLESALE_LIMITS.RAW_TEXT_MAX);
  }

  lines.splice(matchIdx, 1);
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, WHOLESALE_LIMITS.RAW_TEXT_MAX);
}

// --- CUSTOMER QUOTE PRICING & COPY FORMATTER (PER-SUPPLIER) ---

export interface WholesaleCustomerPriceResult {
  costVnd: number;
  customerVnd: number;
  customerThousands: number;
  displayPrice: string;
}

/**
 * Calculate retail customer quote price independently from a supplier's wholesale cost (V):
 * 1. Normalize V to full VND (if < 10,000, multiply by 1,000).
 * 2. Compute base price across 4 tiers:
 *    - V < 500,000:           V + 300,000
 *    - 500,000 <= V <= 1.5M:  (V * 1.35) + 200,000
 *    - 1.5M < V <= 3.5M:      (V * 1.25) + 350,000
 *    - V > 3.5M:              (V * 1.15) + 450,000
 * 3. Ceil up to nearest 10,000 VND (e.g. 520k, 950k, 2.850k).
 */
export function calculateCustomerPriceFromWholesale(
  rawAmount: number
): WholesaleCustomerPriceResult {
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return {
      costVnd: 0,
      customerVnd: 0,
      customerThousands: 0,
      displayPrice: '0k',
    };
  }

  const costVnd = rawAmount < 10_000 ? rawAmount * 1_000 : rawAmount;

  let baseVnd: number;
  if (costVnd < 500_000) {
    baseVnd = costVnd + 300_000;
  } else if (costVnd <= 1_500_000) {
    baseVnd = (costVnd * 135) / 100 + 200_000;
  } else if (costVnd <= 3_500_000) {
    baseVnd = (costVnd * 125) / 100 + 350_000;
  } else {
    baseVnd = (costVnd * 115) / 100 + 450_000;
  }

  // Guard against IEEE-754 micro-overflow (e.g. 1890000.0000000002) before Math.ceil
  const exactBaseVnd = Math.round(baseVnd * 100) / 100;
  const customerVnd = Math.ceil(exactBaseVnd / 10_000) * 10_000;
  const customerThousands = customerVnd / 1_000;

  return {
    costVnd,
    customerVnd,
    customerThousands,
    displayPrice: formatWholesaleAmount(customerThousands),
  };
}

const GENERIC_SCREEN_LABELS = new Set([
  '',
  'qx',
  'lcd',
  'ic',
  'oled',
  'zin',
  'khac',
  'gia',
  'loai 1',
  'loai 2',
  'man',
  'man hinh',
  'man thuong',
  'thuong',
  'chuan',
]);

const GENERIC_BATTERY_LABELS = new Set([
  '',
  'pin',
  'pin chuan',
  'pin thuong',
  'pin dlc',
  'pin loai tot',
  'pin tot',
  'chuan',
  'thuong',
  'dlc',
  'loai tot',
  'tot',
  'loai 1',
  'loai 2',
  'khac',
  'gia',
]);

/**
 * Format a clean customer-facing Zalo quote sentence.
 * Strictly NEVER includes wholesale cost or supplier name.
 */
export function formatCustomerQuoteForCopy(params: {
  partType: WholesalePartType;
  modelTitle: string;
  grade: WholesaleGrade;
  label?: string;
  customerDisplayPrice: string;
}): string {
  const cleanModel = sanitizeUniformText(params.modelTitle).trim();
  const cleanLabel = sanitizeUniformText(params.label || '')
    .replace(/[()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normLabel = normalizeText(cleanLabel);

  if (params.partType === 'battery') {
    let batteryTypeText: string;
    if (cleanLabel && !GENERIC_BATTERY_LABELS.has(normLabel)) {
      batteryTypeText = /^pin\b/i.test(cleanLabel) ? cleanLabel : `Pin ${cleanLabel}`;
    } else if (params.grade === 'bat_dlc') {
      batteryTypeText = 'Pin DLC / Loại tốt';
    } else {
      batteryTypeText = 'Pin Chuẩn / Thường';
    }
    return `Thay pin ${cleanModel} (${batteryTypeText}): ${params.customerDisplayPrice}`;
  }

  let screenTypeText: string;
  if (cleanLabel && !GENERIC_SCREEN_LABELS.has(normLabel)) {
    screenTypeText = cleanLabel;
  } else {
    switch (params.grade) {
      case 'lcd':
        screenTypeText = 'Loại LCD / QX';
        break;
      case 'oled':
        screenTypeText = 'Loại IC / OLED';
        break;
      case 'zin':
        screenTypeText = 'Loại Zin';
        break;
      default:
        screenTypeText = 'Loại tiêu chuẩn';
        break;
    }
  }

  return `Thay màn hình ${cleanModel} (${screenTypeText}): ${params.customerDisplayPrice}`;
}

