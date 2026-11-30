import type { SeoIndexStatus } from '../../../src/types/presspilot.ts';
import { assertSafePublicUrl } from '../../core/security.ts';

export interface SeoInspectionResult {
  publishedUrl: string;
  httpStatus: number;
  reachable: boolean;
  indexStatus: SeoIndexStatus;
  source: string;
  pageTitle: string;
  canonicalUrl: string;
  robotsMeta: string;
  queryNotes: string;
  checkedAt: string;
}

export function getSearchConsoleConfigStatus() {
  const configured = Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI
  );
  return {
    connected: false,
    oauthConfigured: configured,
    statusLabel: configured
      ? 'Siap Dihubungkan (OAuth Server Tersedia)'
      : 'Belum Terhubung (Kredensial OAuth Google Search Console belum dikonfigurasi)',
    disclaimer:
      'PressPilot AI tidak pernah menjanjikan indeksasi atau peringkat Google. Data impresi, klik, dan status indeksasi resmi hanya tersedia untuk properti yang diverifikasi melalui Google Search Console API.',
  };
}

export async function inspectPublishedUrl(rawUrl: string): Promise<SeoInspectionResult> {
  const checkedAt = new Date().toISOString();
  const safeUrl = await assertSafePublicUrl(rawUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(safeUrl.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'PressPilotAI-URLInspector/1.0',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (res.url && res.url !== safeUrl.toString()) {
      await assertSafePublicUrl(res.url);
    }

    const html = (await res.text().catch(() => '')).slice(0, 80000);
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
    const robotsMatch = html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i);

    const robotsMeta = (robotsMatch?.[1] || '').toLowerCase();
    const hasNoindex = robotsMeta.includes('noindex');
    const reachable = res.status >= 200 && res.status < 400;

    // Honest status separation: HTTP 200 proves "published", NOT "indexed" on Google!
    let indexStatus: SeoIndexStatus = 'not_confirmed';
    let queryNotes = '';
    if (!reachable) {
      indexStatus = 'not_indexed';
      queryNotes = `URL mengembalikan HTTP ${res.status}. Halaman tidak dapat diakses secara publik saat pengecekan.`;
    } else if (hasNoindex) {
      indexStatus = 'not_indexed';
      queryNotes = `Halaman dapat diakses (HTTP ${res.status}), tetapi mengandung meta robots "${robotsMeta}" yang menghalangi indeksasi mesin pencari.`;
    } else {
      indexStatus = 'published';
      queryNotes = `Halaman terkonfirmasi aktif (HTTP ${res.status}). Status indeksasi Google tetap "belum terkonfirmasi" sampai properti dihubungkan dengan Google Search Console API resmi.`;
    }

    return {
      publishedUrl: safeUrl.toString(),
      httpStatus: res.status,
      reachable,
      indexStatus,
      source: 'HTTP Availability & Metadata Inspector (Non-SERP Scraping)',
      pageTitle: (titleMatch?.[1] || '').trim().slice(0, 180),
      canonicalUrl: (canonicalMatch?.[1] || '').trim().slice(0, 500),
      robotsMeta,
      queryNotes,
      checkedAt,
    };
  } catch (err) {
    return {
      publishedUrl: safeUrl.toString(),
      httpStatus: 0,
      reachable: false,
      indexStatus: 'not_confirmed',
      source: 'HTTP Availability & Metadata Inspector',
      pageTitle: '',
      canonicalUrl: '',
      robotsMeta: '',
      queryNotes: `Gagal menghubungi URL: ${err instanceof Error ? err.message : 'Network error'}. Status indeksasi belum dapat dikonfirmasi.`,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function generateUserSitemapXml(urls: Array<{ loc: string; lastmod?: string }>): string {
  const escaped = urls
    .filter((u) => /^https?:\/\//i.test(u.loc))
    .map((u) => {
      const safeLoc = u.loc
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const lastmodTag = u.lastmod ? `\n    <lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : '';
      return `  <url>\n    <loc>${safeLoc}</loc>${lastmodTag}\n  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${escaped}\n</urlset>`;
}
