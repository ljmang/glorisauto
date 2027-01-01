import type { APIRoute } from 'astro';
import { getResolvedSiteUrl } from '@/utils/siteConfig';
import { fetchApi, api } from '@/utils/strapiApi';
import type {
  CategoryAttributes,
  HelpCenterAttributes,
  InsightAttributes,
  InsightCategoryAttributes,
  ProductAttributes,
  SolutionAttributes,
} from '@/types/content';

export const GET: APIRoute = async () => {
  const siteUrl = (await getResolvedSiteUrl()).replace(/\/$/, '');

  const [productsRes, solutionsRes, insightsRes, helpRes] = await Promise.all([
    fetchApi<{ data?: ProductAttributes[] }>(api.products, {
      locale: 'en',
      populate: { category: true },
      sort: ['sort:asc', 'name:asc'],
      pagination: { pageSize: 100 },
    }),
    fetchApi<{ data?: SolutionAttributes[] }>(api.solutions, {
      locale: 'en',
      sort: ['sort:asc'],
      pagination: { pageSize: 50 },
    }),
    fetchApi<{ data?: InsightAttributes[] }>(api.insights, {
      locale: 'en',
      populate: { insight_category: true },
      sort: ['publishedAt:desc'],
      pagination: { pageSize: 50 },
    }),
    fetchApi<{ data?: HelpCenterAttributes[] }>(api.helpCenters, {
      locale: 'en',
      populate: { help_category: true },
      pagination: { pageSize: 50 },
    }),
  ]);

  const products = Array.isArray(productsRes?.data) ? productsRes.data : [];
  const solutions = Array.isArray(solutionsRes?.data) ? solutionsRes.data : [];
  const insights = Array.isArray(insightsRes?.data) ? insightsRes.data : [];
  const helpArticles = Array.isArray(helpRes?.data) ? helpRes.data : [];

  const lines: string[] = [
    '# Gloris Auto (Parrot® / 鹦鹉®)',
    '',
    '> Gloris Abrasive Technology (Guangdong) Co., Ltd. (戈力斯研磨科技（广东）有限公司) is a factory-direct B2B manufacturer of automotive refinishing abrasives, 2K alloy body fillers, ultra-fast 2K clear coats, polishing compounds, TPU paint protection films (PPF), and magnetron-sputtered automotive window films under the Parrot® (Gloris) brand.',
    '',
    '## Key Company Facts',
    '- **Legal Entity**: Gloris Abrasive Technology (Guangdong) Co., Ltd. (戈力斯研磨科技（广东）有限公司)',
    '- **Brand Names**: Gloris, Parrot®, 鹦鹉® (Gloris Auto)',
    '- **Manufacturing**: 500m automated abrasive coating production line; 36,000 m² optical film base with German Leybold 14-target magnetron sputtering equipment',
    '- **Flagship Specs**: 48-hole & 17-hole Film Master sanding discs (P40–P6000); 1190U Ultra Fast 2K Clear Coat (sandable in 30–40 min at 20°C or 10 min at 60°C); 1100 2K MS Clear Coat + Anest Iwata × Gloris S2 custom spray gun; TPU PPF underwritten by Ping An Insurance',
    '- **Verified Enterprise Clients**: BAIC Penglong Mercedes-Benz (nearly 100 authorized 4S workshops nationwide), CAR Inc. (神州租车), Nanling Auto Group (南菱集团), Lited Group (利泰集团), Juncheng Auto Group (俊诚汽车集团), XPENG AEROHT (小鹏汇天 flying car manufacturing)',
    '- **Languages Supported**: English (`/en/`), Simplified Chinese (`/zh-cn/`), Japanese (`/ja/`), Arabic (`/ar/`), Spanish (`/es/`), Vietnamese (`/vi/`)',
    `- **Contact & Free Samples**: ${siteUrl}/en/support/customer-service/`,
    `- **Distributor / Regional Dealer Application**: ${siteUrl}/en/about/dealer/`,
    `- **Sitemap**: ${siteUrl}/sitemap.xml`,
    '',
    '## System Solutions',
  ];

  for (const s of solutions) {
    if (!s.slug) continue;
    const summary = (s.summary || s.heroSubtitle || '').replace(/\s+/g, ' ').trim();
    lines.push(`- [${s.title}](${siteUrl}/en/solutions/${s.slug}/)${summary ? `: ${summary}` : ''}`);
  }

  lines.push('', '## Core Products');
  for (const p of products) {
    if (!p.slug) continue;
    const cat = p.category && typeof p.category === 'object' && 'slug' in p.category
      ? (p.category as CategoryAttributes)
      : null;
    const url = cat?.slug
      ? `${siteUrl}/en/products/${cat.slug}/${p.slug}/`
      : `${siteUrl}/en/products/${p.slug}/`;
    const desc = (p.shortDescription || p.description || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    lines.push(`- [${p.name}](${url})${desc ? `: ${desc}` : ''}`);
  }

  lines.push('', '## Technical Guides & Help Center');
  for (const h of helpArticles.slice(0, 15)) {
    const catSlug = h.help_category?.slug;
    if (!h.slug || !catSlug) continue;
    lines.push(`- [${h.title}](${siteUrl}/en/help/${catSlug}/${h.slug}/)`);
  }

  lines.push('', '## Recent Enterprise News & Technical Insights');
  for (const ins of insights.slice(0, 15)) {
    const cat = ins.insight_category && typeof ins.insight_category === 'object' && 'slug' in ins.insight_category
      ? (ins.insight_category as InsightCategoryAttributes)
      : null;
    if (!ins.slug || !cat?.slug) continue;
    lines.push(`- [${ins.title}](${siteUrl}/en/about/insights/${cat.slug}/${ins.slug}/)`);
  }

  lines.push('');

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
