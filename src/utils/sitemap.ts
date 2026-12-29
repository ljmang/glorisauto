import { supportedLocales, type Locale } from '@/i18n/config';
import type {
  CategoryAttributes,
  HelpCategoryAttributes,
  HelpCenterAttributes,
  InsightAttributes,
  InsightCategoryAttributes,
  ProductAttributes,
  SolutionAttributes,
} from '@/types/content';
import { fetchApi, api } from './strapiApi';
import { toHref } from './navigationData';
import { isSolutionsEnabled } from './featureFlags';

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

type AddEntry = (path: string | undefined, lastmod?: string | null) => void;

type CategoryRecord = CategoryAttributes & { updatedAt?: string; publishedAt?: string };
type ProductRecord = ProductAttributes & {
  updatedAt?: string;
  publishedAt?: string;
  category?: { slug?: string } | null;
};
type HelpCategoryRecord = HelpCategoryAttributes & { updatedAt?: string; publishedAt?: string };
type HelpArticleRecord = HelpCenterAttributes & {
  updatedAt?: string;
  publishedAt?: string;
  help_category?: { slug?: string } | null;
};
type InsightCategoryRecord = InsightCategoryAttributes & { updatedAt?: string; publishedAt?: string };
type InsightRecord = InsightAttributes & {
  updatedAt?: string;
  publishedAt?: string;
  insight_category?: { slug?: string } | null;
};
type FileCategoryRecord = { slug?: string; updatedAt?: string; publishedAt?: string };
type SolutionRecord = SolutionAttributes & { updatedAt?: string; publishedAt?: string };

async function safeFetch<T>(label: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    // Sitemap generation should not make the whole static build depend on
    // every Strapi collection being available at the same time. Static URLs
    // are still emitted and the affected dynamic collection is skipped.
    console.warn(`[sitemap] Failed to load ${label}; continuing without dynamic entries`, error);
    return {} as T;
  }
}

const STATIC_PAGE_PATHS = [
  '/',
  '/about',
  '/about/dealer',
  '/about/brand-story',
  '/about/insights',
  '/about/videos',
  '/help',
  '/products',
  '/support',
  '/support/customer-service',
  '/support/download',
  '/support/training',
  '/privacy-policy',
  '/cookie-preferences',
] as const;

function normalizeSitemapPath(path: string): string {
  if (path === '/') return path;
  return path.endsWith('/') ? path : `${path}/`;
}

function toAbsoluteUrl(siteUrl: string, path: string): string {
  const normalizedPath = normalizeSitemapPath(path.startsWith('/') ? path : `/${path}`);
  return new URL(normalizedPath, `${siteUrl}/`).toString();
}

function toIsoDate(value?: string | null): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return undefined;
  return new Date(timestamp).toISOString();
}

async function collectLocaleEntries(locale: Locale, addEntry: AddEntry): Promise<void> {
  const solutionsEnabled = isSolutionsEnabled();

  for (const path of STATIC_PAGE_PATHS) {
    addEntry(toHref(path, locale));
  }
  if (solutionsEnabled) {
    addEntry(toHref('/solutions', locale));
  }

  const [
    categoriesRes,
    productsRes,
    helpCategoriesRes,
    helpArticlesRes,
    insightCategoriesRes,
    insightsRes,
    fileCategoriesRes,
    solutionsRes,
  ] = await Promise.all([
    safeFetch('product categories', fetchApi<{ data?: CategoryRecord[] }>(api.categories, {
      locale,
      pagination: { pageSize: 200 },
    })),
    safeFetch('products', fetchApi<{ data?: ProductRecord[] }>(api.products, {
      locale,
      populate: { category: true },
      pagination: { pageSize: 500 },
    })),
    safeFetch('help categories', fetchApi<{ data?: HelpCategoryRecord[] }>(api.helpCategories, {
      locale,
      pagination: { pageSize: 200 },
    })),
    safeFetch('help articles', fetchApi<{ data?: HelpArticleRecord[] }>(api.helpCenters, {
      locale,
      populate: { help_category: true },
      pagination: { pageSize: 500 },
    })),
    safeFetch('insight categories', fetchApi<{ data?: InsightCategoryRecord[] }>(api.insightCategories, {
      locale,
      pagination: { pageSize: 200 },
    })),
    safeFetch('insights', fetchApi<{ data?: InsightRecord[] }>(api.insights, {
      locale,
      populate: { insight_category: true },
      pagination: { pageSize: 500 },
    })),
    safeFetch('download file categories', fetchApi<{ data?: FileCategoryRecord[] }>(api.fileCategories, {
      locale,
      pagination: { pageSize: 200 },
    })),
    solutionsEnabled
      ? safeFetch('solutions', fetchApi<{ data?: SolutionRecord[] }>(api.solutions, {
          locale,
          pagination: { pageSize: 200 },
        }))
      : Promise.resolve({} as { data?: SolutionRecord[] }),
  ]);

  for (const category of categoriesRes?.data ?? []) {
    if (!category?.slug) continue;
    addEntry(toHref(`/products/${category.slug}`, locale), category.updatedAt ?? category.publishedAt);
  }

  for (const product of productsRes?.data ?? []) {
    const categorySlug = product?.category?.slug ?? '';
    if (!product?.slug || !categorySlug) continue;
    addEntry(
      toHref(`/products/${categorySlug}/${product.slug}`, locale),
      product.updatedAt ?? product.publishedAt
    );
  }

  for (const category of helpCategoriesRes?.data ?? []) {
    if (!category?.slug) continue;
    addEntry(toHref(`/help/${category.slug}`, locale), category.updatedAt ?? category.publishedAt);
  }

  for (const article of helpArticlesRes?.data ?? []) {
    const categorySlug = article?.help_category?.slug ?? '';
    if (!article?.slug || !categorySlug) continue;
    addEntry(
      toHref(`/help/${categorySlug}/${article.slug}`, locale),
      article.updatedAt ?? article.publishedAt
    );
  }

  for (const category of insightCategoriesRes?.data ?? []) {
    if (!category?.slug) continue;
    addEntry(toHref(`/about/insights/${category.slug}`, locale), category.updatedAt ?? category.publishedAt);
  }

  for (const article of insightsRes?.data ?? []) {
    const categorySlug = article?.insight_category?.slug ?? '';
    if (!article?.slug || !categorySlug) continue;
    addEntry(
      toHref(`/about/insights/${categorySlug}/${article.slug}`, locale),
      article.updatedAt ?? article.publishedAt
    );
  }

  for (const category of fileCategoriesRes?.data ?? []) {
    if (!category?.slug) continue;
    addEntry(toHref(`/support/download/${category.slug}`, locale), category.updatedAt ?? category.publishedAt);
  }

  for (const solution of solutionsRes?.data ?? []) {
    if (!solution?.slug) continue;
    addEntry(toHref(`/solutions/${solution.slug}`, locale), solution.updatedAt ?? solution.publishedAt);
  }
}

export async function buildSitemapEntries(siteUrl: string): Promise<SitemapEntry[]> {
  const entries = new Map<string, SitemapEntry>();

  const addEntry: AddEntry = (path, lastmod) => {
    if (!path) return;

    const loc = toAbsoluteUrl(siteUrl, path);
    const normalizedLastmod = toIsoDate(lastmod);
    const existing = entries.get(loc);

    if (!existing) {
      entries.set(loc, normalizedLastmod ? { loc, lastmod: normalizedLastmod } : { loc });
      return;
    }

    if (normalizedLastmod && (!existing.lastmod || normalizedLastmod > existing.lastmod)) {
      entries.set(loc, { ...existing, lastmod: normalizedLastmod });
    }
  };

  await Promise.all(supportedLocales.map((locale) => collectLocaleEntries(locale, addEntry)));

  return [...entries.values()].sort((a, b) => a.loc.localeCompare(b.loc));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderSitemapXml(entries: SitemapEntry[]): string {
  const body = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
      return `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${lastmod}\n  </url>`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    body,
    '</urlset>',
  ].join('\n');
}
