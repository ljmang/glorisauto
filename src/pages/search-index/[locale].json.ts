import type { APIRoute } from 'astro';
import { supportedLocales, getLocale } from '@/i18n/config';
import { generateSearchIndex } from '@/utils/searchIndex';

export async function getStaticPaths() {
  return supportedLocales.map((locale) => ({
    params: { locale },
  }));
}

export const GET: APIRoute = async ({ params }) => {
  const locale = getLocale(params.locale);
  const items = await generateSearchIndex(locale);

  return new Response(JSON.stringify(items), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
