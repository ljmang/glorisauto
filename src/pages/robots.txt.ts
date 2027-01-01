import type { APIRoute } from 'astro';
import { getResolvedSiteUrl } from '@/utils/siteConfig';

export const GET: APIRoute = async () => {
  const siteUrl = (await getResolvedSiteUrl()).replace(/\/$/, '');
  const body = [
    '# Gloris Auto (Parrot® / 鹦鹉®) robots.txt',
    'User-agent: *',
    'Allow: /',
    'Content-Signal: search=yes,ai-train=no',
    '',
    '# Explicitly allow major AI search & citation crawlers',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: GPTBot',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    '',
    'User-agent: Bytespider',
    'Allow: /',
    '',
    `Sitemap: ${siteUrl}/sitemap.xml`,
    `# LLMs Index: ${siteUrl}/llms.txt`,
  ].join('\n');

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
