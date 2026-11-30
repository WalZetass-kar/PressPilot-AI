import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCopy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Info,
  Loader2,
  Search,
} from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest } from '../../lib/api';
import { createSeoCheckDoc } from '../../lib/firestoreStore';
import type { SeoIndexStatus } from '../../types/presspilot';

interface GscStatus {
  connected: boolean;
  oauthConfigured: boolean;
  statusLabel: string;
  disclaimer: string;
}

const INDEX_LABELS: Record<SeoIndexStatus, string> = {
  published: 'Terbit (HTTP Aktif — Indeksasi Google Belum Dikonfirmasi)',
  submitted_for_indexing: 'Diajukan untuk Indeksasi',
  discovered: 'Ditemukan Crawler',
  indexed: 'Terindeks (Terkonfirmasi GSC)',
  not_confirmed: 'Belum Terkonfirmasi',
  not_indexed: 'Tidak Terindeks / Terblokir',
};

export function SeoMonitoringView() {
  const { activeWorkspace, activeProfile, publicationRequests, seoChecks, notify, confirmAction } =
    usePressPilot();

  const [gscStatus, setGscStatus] = useState<GscStatus | null>(null);
  const [inspectUrl, setInspectUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [sitemapXml, setSitemapXml] = useState('');
  const [generatingSitemap, setGeneratingSitemap] = useState(false);

  useEffect(() => {
    void apiRequest<GscStatus>('/seo/gsc-status')
      .then(setGscStatus)
      .catch(() => {});
  }, []);

  const publishedUrls = useMemo(
    () =>
      publicationRequests
        .filter((r) => Boolean(r.publishedUrl))
        .map((r) => ({ id: r.id, title: r.articleTitle, url: r.publishedUrl })),
    [publicationRequests]
  );

  const handleInspectUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !inspectUrl.trim()) return;
    const confirmed = await confirmAction({
      title: 'Inspeksi URL Publikasi?',
      message: `Server akan memeriksa status HTTP, canonical tag, dan meta robots untuk "${inspectUrl.trim()}" lalu mencatat hasilnya ke riwayat SEO.`,
      confirmLabel: 'Inspeksi URL',
    });
    if (!confirmed) return;
    setInspecting(true);
    try {
      const { inspection } = await apiRequest<{
        inspection: {
          publishedUrl: string;
          httpStatus: number;
          indexStatus: SeoIndexStatus;
          source: string;
          pageTitle: string;
          canonicalUrl: string;
          robotsMeta: string;
          queryNotes: string;
          checkedAt: string;
        };
      }>('/seo/inspect', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          publishedUrl: inspectUrl.trim(),
        },
      });

      const matchedPub = publicationRequests.find((r) => r.publishedUrl === inspection.publishedUrl);
      await createSeoCheckDoc(activeWorkspace.id, {
        publicationRequestId: matchedPub?.id || '',
        publishedUrl: inspection.publishedUrl,
        profileId: activeProfile?.id || '',
        indexStatus: inspection.indexStatus,
        source: inspection.source,
        httpStatus: inspection.httpStatus,
        impressions: 0,
        clicks: 0,
        queryNotes: inspection.queryNotes,
        checkedAt: inspection.checkedAt,
      });

      setInspectUrl('');
      notify(`Inspeksi URL selesai (HTTP ${inspection.httpStatus}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menginspeksi URL.', 'error');
    } finally {
      setInspecting(false);
    }
  };

  const handleGenerateSitemap = async () => {
    if (publishedUrls.length === 0) {
      notify('Belum ada URL publikasi terbit untuk dibuatkan sitemap XML.', 'info');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Buat Sitemap XML?',
      message: `Sitemap XML akan disusun dari ${publishedUrls.length} URL publikasi terbit di workspace ini.`,
      confirmLabel: 'Buat Sitemap',
    });
    if (!confirmed) return;
    setGeneratingSitemap(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { xml } = await apiRequest<{ xml: string }>('/seo/sitemap', {
        method: 'POST',
        body: {
          urls: publishedUrls.map((u) => ({ loc: u.url, lastmod: today })),
        },
      });
      setSitemapXml(xml);
      notify('Sitemap XML berhasil dibuat.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat sitemap XML.', 'error');
    } finally {
      setGeneratingSitemap(false);
    }
  };

  const handleDownloadSitemap = async () => {
    if (!sitemapXml) return;
    const confirmed = await confirmAction({
      title: 'Unduh File presspilot-sitemap.xml?',
      message: 'File XML sitemap akan diunduh ke perangkat Anda.',
      confirmLabel: 'Unduh .xml',
    });
    if (!confirmed) return;
    const blob = new Blob([sitemapXml], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'presspilot-sitemap.xml';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Honest Disclaimer & GSC Status */}
      <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            SEO Monitoring
          </p>
          <h1 className="mt-0.5 text-lg font-semibold text-slate-900">
            Inspeksi URL & Status Indeksasi
          </h1>
        </div>

        <div className="p-3.5 bg-[#F8F9FA] border border-slate-200 rounded flex items-start gap-2.5 text-xs text-slate-700">
          <Info className="w-4 h-4 text-[#1E3A5F] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-slate-900">
              Google Search Console API: {gscStatus?.statusLabel || 'Memeriksa konfigurasi...'}
            </p>
            <p>
              {gscStatus?.disclaimer ||
                'PressPilot AI memisahkan status "terbit" (HTTP 200) dari "terindeks di Google" dan tidak pernah menjanjikan peringkat atau indeksasi otomatis.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleInspectUrl} className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 flex items-center gap-2 border border-slate-300 rounded px-3 py-1.5 bg-white">
            <Globe className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="url"
              required
              value={inspectUrl}
              onChange={(e) => setInspectUrl(e.target.value)}
              placeholder="Tempel URL artikel terbit untuk cek HTTP, canonical, & meta robots..."
              className="w-full text-sm focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={inspecting}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {inspecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            Inspeksi URL Publikasi
          </button>
        </form>

        {publishedUrls.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">URL terbit Anda:</span>
            {publishedUrls.slice(0, 4).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setInspectUrl(p.url)}
                className="px-2 py-1 border border-slate-200 rounded text-slate-700 hover:bg-slate-50 truncate max-w-xs"
              >
                {p.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sitemap Generator */}
      <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4 text-[#1E3A5F]" />
              Generator Sitemap XML
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {publishedUrls.length} URL publikasi terbit siap diekspor ke sitemap.xml
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateSitemap}
              disabled={generatingSitemap}
              className="px-3.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {generatingSitemap ? 'Menyusun...' : 'Buat Sitemap XML'}
            </button>
            {sitemapXml && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(sitemapXml);
                    notify('Sitemap XML disalin.', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" /> Salin
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSitemap}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#1E3A5F] text-white rounded"
                >
                  <Download className="w-3.5 h-3.5" /> Unduh .xml
                </button>
              </>
            )}
          </div>
        </div>
        {sitemapXml && (
          <pre className="p-3.5 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-700 overflow-x-auto max-h-52">
            {sitemapXml}
          </pre>
        )}
      </div>

      {/* Historical SEO Checks Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Riwayat Pemeriksaan URL & Indeksasi ({seoChecks.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8F9FA] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">URL Publikasi</th>
                <th className="py-3 px-4">HTTP</th>
                <th className="py-3 px-4">Status Indeksasi</th>
                <th className="py-3 px-4">Sumber Pemeriksaan</th>
                <th className="py-3 px-5">Catatan & Waktu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {seoChecks.map((chk) => (
                <tr key={chk.id} className="hover:bg-slate-50 align-top">
                  <td className="py-3.5 px-5 max-w-xs">
                    <a
                      href={chk.publishedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1E3A5F] hover:underline break-all"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      {chk.publishedUrl}
                    </a>
                  </td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-slate-800">
                    {chk.httpStatus || '-'}
                  </td>
                  <td className="py-3.5 px-4 font-medium text-slate-900">
                    {INDEX_LABELS[chk.indexStatus] || chk.indexStatus}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600">{chk.source}</td>
                  <td className="py-3.5 px-5 text-slate-600">
                    <p>{chk.queryNotes}</p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">{chk.checkedAt}</p>
                  </td>
                </tr>
              ))}
              {seoChecks.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                    Belum ada pemeriksaan URL. Masukkan URL publikasi di atas untuk memulai.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
