/**
 * Local Git-backed CMS data layer (replaces runtime Strapi REST API calls).
 * Reads structured JSON exported into `src/data/cms/<collection>/<locale>.json`
 * and supports Strapi-compatible locale, filters, sort, and pagination options.
 */

const DEFAULT_LOCALE = 'en';
const R2_PUBLIC_BASE = 'https://assets.glorisauto.com';

const STRAPI_LOCALE_MAP: Record<string, string> = {
  en: 'en',
  'zh-cn': 'zh-cn',
  ja: 'ja',
  ar: 'ar',
  es: 'es',
  vi: 'vi',
};

const fileCache = new Map<string, unknown>();

function toCmsLocale(locale: string | undefined): string {
  if (!locale) return DEFAULT_LOCALE;
  return STRAPI_LOCALE_MAP[locale.toLowerCase()] ?? locale;
}

async function loadCollectionData(collection: string, locale: string): Promise<unknown> {
  const cacheKey = `${collection}::${locale}`;
  if (fileCache.has(cacheKey)) {
    return fileCache.get(cacheKey);
  }

  if (typeof window !== 'undefined') {
    return null;
  }

  const [{ default: fs }, { default: path }] = await Promise.all([
    import('node:fs'),
    import('node:path'),
  ]);
  const cmsRoot = path.resolve(process.cwd(), 'src/data/cms');
  const filePath = path.join(cmsRoot, collection, `${locale}.json`);
  if (!fs.existsSync(filePath)) {
    fileCache.set(cacheKey, null);
    return null;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    fileCache.set(cacheKey, parsed);
    return parsed;
  } catch (err) {
    console.error(`[local-cms] Failed to parse ${filePath}:`, err);
    fileCache.set(cacheKey, null);
    return null;
  }
}

/** Form / client API base path (handled by Cloudflare Pages Functions under /functions/api/*) */
export function getStrapiUrl(): string {
  return '/api';
}

/** 媒体文件完整 URL：若已是完整 URL 则返回，否则拼上 Cloudflare R2 公开域名 */
export function getMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url.replace(/^https?:\/\/admin\.glorisauto\.com\/uploads\//i, `${R2_PUBLIC_BASE}/uploads/`);
  }
  const base = (import.meta.env.PUBLIC_MEDIA_URL || R2_PUBLIC_BASE).replace(/\/$/, '');
  return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
}

export type PopulateValue = string | number | boolean | Record<string, PopulateValue>;
export interface FetchApiOptions {
  locale?: string;
  fields?: string[];
  populate?: Record<string, PopulateValue> | string;
  filters?: Record<string, unknown>;
  pagination?: { page?: number; pageSize?: number };
  sort?: string | string[];
  headers?: Record<string, string>;
}

function matchesOperator(actual: unknown, operator: string, expected: unknown): boolean {
  switch (operator) {
    case '$eq':
      return actual === expected || String(actual ?? '') === String(expected ?? '');
    case '$eqi':
      return String(actual ?? '').toLowerCase() === String(expected ?? '').toLowerCase();
    case '$ne':
      return actual !== expected && String(actual ?? '') !== String(expected ?? '');
    case '$in':
      return Array.isArray(expected) && expected.some((v) => actual === v || String(actual ?? '') === String(v));
    case '$notIn':
      return !Array.isArray(expected) || !expected.some((v) => actual === v || String(actual ?? '') === String(v));
    case '$contains':
      return typeof actual === 'string' && actual.includes(String(expected ?? ''));
    case '$containsi':
      return typeof actual === 'string' && actual.toLowerCase().includes(String(expected ?? '').toLowerCase());
    case '$startsWith':
      return typeof actual === 'string' && actual.startsWith(String(expected ?? ''));
    case '$endsWith':
      return typeof actual === 'string' && actual.endsWith(String(expected ?? ''));
    case '$gt':
      return Number(actual) > Number(expected) || String(actual ?? '') > String(expected ?? '');
    case '$gte':
      return Number(actual) >= Number(expected) || String(actual ?? '') >= String(expected ?? '');
    case '$lt':
      return Number(actual) < Number(expected) || String(actual ?? '') < String(expected ?? '');
    case '$lte':
      return Number(actual) <= Number(expected) || String(actual ?? '') <= String(expected ?? '');
    case '$null':
      return expected ? actual == null : actual != null;
    case '$notNull':
      return expected ? actual != null : actual == null;
    default:
      return true;
  }
}

function matchesFilterObject(item: unknown, filterObj: Record<string, unknown>): boolean {
  if (item == null || typeof item !== 'object') return false;

  for (const [key, condition] of Object.entries(filterObj)) {
    if (key === '$or' && Array.isArray(condition)) {
      if (!condition.some((sub) => matchesFilterObject(item, sub as Record<string, unknown>))) {
        return false;
      }
      continue;
    }
    if (key === '$and' && Array.isArray(condition)) {
      if (!condition.every((sub) => matchesFilterObject(item, sub as Record<string, unknown>))) {
        return false;
      }
      continue;
    }
    if (key === '$not' && condition && typeof condition === 'object') {
      if (matchesFilterObject(item, condition as Record<string, unknown>)) {
        return false;
      }
      continue;
    }

    const value = (item as Record<string, unknown>)[key];

    if (condition !== null && typeof condition === 'object' && !Array.isArray(condition)) {
      const condEntries = Object.entries(condition as Record<string, unknown>);
      const isOpMap = condEntries.every(([k]) => k.startsWith('$'));

      if (isOpMap) {
        if (Array.isArray(value)) {
          const ok = value.some((v) => condEntries.every(([op, exp]) => matchesOperator(v, op, exp)));
          if (!ok) return false;
        } else {
          const ok = condEntries.every(([op, exp]) => matchesOperator(value, op, exp));
          if (!ok) return false;
        }
      } else {
        // Nested relation / component filter
        if (Array.isArray(value)) {
          const ok = value.some((v) => matchesFilterObject(v, condition as Record<string, unknown>));
          if (!ok) return false;
        } else if (!matchesFilterObject(value, condition as Record<string, unknown>)) {
          return false;
        }
      }
    } else {
      if (!matchesOperator(value, '$eq', condition)) {
        return false;
      }
    }
  }

  return true;
}

function getNestedValue(item: Record<string, unknown>, fieldPath: string): unknown {
  const parts = fieldPath.split('.');
  let cur: unknown = item;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function compareValues(a: unknown, b: unknown, dir: 'asc' | 'desc'): number {
  const aNil = a == null || a === '';
  const bNil = b == null || b === '';
  if (aNil && bNil) return 0;
  if (aNil) return 1; // nulls last
  if (bNil) return -1;

  let cmp = 0;
  if (typeof a === 'number' && typeof b === 'number') {
    cmp = a - b;
  } else {
    const aStr = String(a);
    const bStr = String(b);
    cmp = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
  }
  return dir === 'desc' ? -cmp : cmp;
}

function applySort<T extends Record<string, unknown>>(items: T[], sort?: string | string[]): T[] {
  if (!sort) return items;
  const specs = (Array.isArray(sort) ? sort : [sort])
    .filter(Boolean)
    .map((s) => {
      const [field, rawDir] = s.split(':');
      return {
        field: field.trim(),
        dir: (rawDir?.toLowerCase() === 'desc' ? 'desc' : 'asc') as 'asc' | 'desc',
      };
    });

  if (specs.length === 0) return items;

  return [...items].sort((a, b) => {
    for (const { field, dir } of specs) {
      const cmp = compareValues(getNestedValue(a, field), getNestedValue(b, field), dir);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });
}

/**
 * Local CMS query entry point (drop-in replacement for Strapi REST fetchApi).
 */
export async function fetchApi<T = unknown>(
  apiPath: string,
  options: FetchApiOptions = {}
): Promise<T> {
  const { locale, filters, pagination, sort } = options;
  const cmsLocale = toCmsLocale(locale);
  const pathClean = apiPath.replace(/^\/+|\/+$/g, '');
  const segments = pathClean.split('/');
  const collection = segments[0];
  const itemId = segments[1];

  const rawData = await loadCollectionData(collection, cmsLocale);

  // Single-item lookup by id / documentId (e.g. `products/123`)
  if (itemId) {
    if (Array.isArray(rawData)) {
      const found = rawData.find(
        (row) =>
          row &&
          typeof row === 'object' &&
          (String((row as Record<string, unknown>).id) === itemId ||
            String((row as Record<string, unknown>).documentId) === itemId)
      );
      return { data: found ?? null } as T;
    }
    return { data: rawData ?? null } as T;
  }

  // Collection type
  if (Array.isArray(rawData)) {
    let rows = rawData as Record<string, unknown>[];

    if (filters && Object.keys(filters).length > 0) {
      rows = rows.filter((row) => matchesFilterObject(row, filters));
    }

    if (sort) {
      rows = applySort(rows, sort);
    }

    const total = rows.length;
    const pageSize = pagination?.pageSize ?? total;
    const page = Math.max(1, pagination?.page ?? 1);
    const start = (page - 1) * pageSize;
    let sliced = pageSize > 0 ? rows.slice(start, start + pageSize) : rows;
    const pageCount = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;

    // Synthesize `localizations` on demand (e.g. for LanguageSwitcher) without duplicating JSON on disk
    const needsLocalizations =
      options.populate != null &&
      typeof options.populate === 'object' &&
      'localizations' in options.populate;

    if (needsLocalizations && sliced.length > 0) {
      const otherLocales = Object.keys(STRAPI_LOCALE_MAP).filter((l) => l !== cmsLocale);
      const otherDataByLocale = await Promise.all(
        otherLocales.map(async (loc) => ({
          loc,
          rows: await loadCollectionData(collection, loc),
        }))
      );

      sliced = sliced.map((row) => {
        const docId = row.documentId;
        const slug = row.slug;
        const locs: Record<string, unknown>[] = [];
        for (const { loc, rows: targetRows } of otherDataByLocale) {
          if (!Array.isArray(targetRows)) continue;
          const match = (targetRows as Record<string, unknown>[]).find(
            (candidate) =>
              (docId != null && candidate.documentId === docId) ||
              (slug != null && candidate.slug === slug)
          );
          if (match) {
            locs.push({ ...match, locale: loc });
          }
        }
        return { ...row, localizations: locs };
      });
    }

    return {
      data: sliced,
      meta: {
        pagination: { page, pageSize, pageCount, total },
      },
    } as T;
  }

  // Single type
  return { data: rawData ?? null } as T;
}
