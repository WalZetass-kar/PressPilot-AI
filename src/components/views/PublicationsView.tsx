import React, { useMemo, useState } from 'react';
import { ExternalLink, Link2, Loader2, RefreshCw } from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest } from '../../lib/api';
import { appendAuditLog, updatePublicationOutcomeDoc } from '../../lib/firestoreStore';
import type { ConnectorType, PublicationRequest } from '../../types/presspilot';

export function PublicationsView() {
  const {
    user,
    activeWorkspace,
    articles,
    mediaPlatforms,
    connectedAccounts,
    publicationRequests,
    setActiveSection,
    notify,
    confirmAction,
  } = usePressPilot();

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [editingUrlId, setEditingUrlId] = useState<string | null>(null);
  const [urlValue, setUrlValue] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return publicationRequests;
    return publicationRequests.filter((r) => r.status === statusFilter);
  }, [publicationRequests, statusFilter]);

  const handleRecordPublishedUrl = async (req: PublicationRequest) => {
    if (!activeWorkspace || !urlValue.trim()) return;
    try {
      const parsed = new URL(urlValue.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Gunakan URL http:// atau https:// yang valid.');
      }
      const confirmed = await confirmAction({
        title: 'Simpan URL Publikasi Terbit?',
        message: `URL "${parsed.toString()}" akan dicatat sebagai tautan terbit untuk "${req.articleTitle}" di ${req.platformName}.`,
        confirmLabel: 'Simpan URL',
      });
      if (!confirmed) return;
      await updatePublicationOutcomeDoc(activeWorkspace.id, req.id, {
        status: 'published',
        submissionId: req.submissionId || 'manual_confirmed',
        publishedUrl: parsed.toString(),
        editorNotes: 'URL publikasi terbit dicatat oleh pengguna setelah verifikasi platform.',
        errorCode: '',
        errorMessage: '',
        retryCount: req.retryCount || 0,
      });
      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'publication.url_recorded',
        targetType: 'publication_request',
        targetId: req.id,
        summary: `URL terbit dicatat untuk "${req.articleTitle}": ${parsed.toString()}`,
      });
      setEditingUrlId(null);
      setUrlValue('');
      notify('URL publikasi terbit disimpan. Anda dapat memeriksanya di SEO Monitoring.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'URL tidak valid.', 'error');
    }
  };

  const handleIdempotentRetry = async (req: PublicationRequest) => {
    if (!activeWorkspace) return;
    const article = articles.find((a) => a.id === req.articleId);
    const platform = mediaPlatforms.find((p) => p.id === req.platformId);
    if (!article) {
      notify('Artikel sumber tidak ditemukan.', 'error');
      return;
    }

    const confirmed = await confirmAction({
      title: 'Kirim Ulang Pengajuan Publikasi?',
      message: `Pengajuan "${req.articleTitle}" (v${req.versionNumber}) akan dikirim ulang ke ${req.platformName} menggunakan kunci idempoten baru.`,
      confirmLabel: 'Kirim Ulang',
      tone: 'warning',
    });
    if (!confirmed) return;

    setRetryingId(req.id);
    try {
      const domain = (platform?.domain || '').toLowerCase();
      const connectorType: ConnectorType =
        req.submissionMethod !== 'official_api'
          ? 'manual'
          : domain.includes('dev.to')
          ? 'devto'
          : domain.includes('blogger')
          ? 'blogger'
          : 'wordpress';

      const account = connectedAccounts.find(
        (c) =>
          c.status === 'connected' &&
          (c.platformId === req.platformId || c.connectorType === connectorType)
      );

      const res = await apiRequest<{
        outcome: {
          ok: boolean;
          status: 'published' | 'submitted' | 'editorial_pending' | 'failed';
          submissionId: string;
          publishedUrl: string;
          responseSummary: string;
          errorCode?: string;
          errorMessage?: string;
        };
      }>(`/publication-requests/${encodeURIComponent(req.id)}/submit`, {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          idempotencyKey: `${req.idempotencyKey}_retry_${(req.retryCount || 0) + 1}`,
          articleId: req.articleId,
          versionNumber: req.versionNumber,
          platformId: req.platformId,
          submissionMethod: req.submissionMethod,
          sharedDataSummary: req.sharedDataSummary,
          connectorType: account ? connectorType : 'manual',
          accountId: account?.id,
          article: {
            title: article.title,
            subtitle: article.subtitle,
            content: article.content,
            summary: article.summary,
            slug: article.slug,
            tags: article.tags || [],
            transparencyLabel: req.transparencyLabel,
            publishStatus: 'draft',
          },
        },
      });

      await updatePublicationOutcomeDoc(activeWorkspace.id, req.id, {
        status: res.outcome.status,
        submissionId: res.outcome.submissionId || req.submissionId,
        publishedUrl: res.outcome.publishedUrl || req.publishedUrl,
        editorNotes: res.outcome.responseSummary,
        errorCode: res.outcome.errorCode || '',
        errorMessage: res.outcome.errorMessage || '',
        retryCount: (req.retryCount || 0) + 1,
      });

      notify(res.outcome.responseSummary, res.outcome.ok ? 'success' : 'error');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry pengiriman gagal.', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="bg-white border border-slate-200 rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Publication Tracker
          </p>
          <h1 className="mt-0.5 text-lg font-semibold text-slate-900">
            Status Pengajuan & Publikasi
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Submission ID, URL terbit, dan riwayat retry idempoten.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="text-xs border border-slate-300 rounded px-3 py-2 bg-white text-slate-700"
        >
          <option value="all">Semua Status ({publicationRequests.length})</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="approved">Approved</option>
          <option value="submitted">Submitted (Draft API)</option>
          <option value="editorial_pending">Editorial Pending (Manual)</option>
          <option value="published">Published</option>
          <option value="failed">Failed</option>
          <option value="needs_review">Needs Review / Invalidated</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8F9FA] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">Artikel & Versi</th>
                <th className="py-3 px-4">Platform</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Submission ID / URL Terbit</th>
                <th className="py-3 px-4">Catatan / Error</th>
                <th className="py-3 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((req) => (
                <tr key={req.id} className="hover:bg-slate-50 align-top">
                  <td className="py-3.5 px-5">
                    <p className="font-medium text-slate-900">{req.articleTitle}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      v{req.versionNumber} · {req.transparencyLabel}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-700">
                    <p className="font-medium">{req.platformName}</p>
                    <p className="text-slate-500 mt-0.5">{req.submissionMethod}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-mono">
                    <span
                      className={
                        req.status === 'published'
                          ? 'text-emerald-700 font-semibold'
                          : req.status === 'failed' || req.status === 'rejected'
                          ? 'text-rose-700 font-semibold'
                          : 'text-slate-800 font-medium'
                      }
                    >
                      {req.status}
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      Retry: {req.retryCount || 0}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    {req.submissionId && (
                      <p className="font-mono text-slate-600">ID: {req.submissionId}</p>
                    )}
                    {req.publishedUrl ? (
                      <a
                        href={req.publishedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1E3A5F] hover:underline mt-0.5 break-all"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        {req.publishedUrl}
                      </a>
                    ) : editingUrlId === req.id ? (
                      <div className="mt-1 flex items-center gap-1.5">
                        <input
                          type="url"
                          value={urlValue}
                          onChange={(e) => setUrlValue(e.target.value)}
                          placeholder="https://..."
                          className="text-xs border border-slate-300 rounded px-2 py-1 w-48"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRecordPublishedUrl(req)}
                          className="px-2 py-1 text-xs bg-[#1E3A5F] text-white rounded"
                        >
                          Simpan
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400">Belum ada URL terbit</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs">
                    {req.errorMessage ? (
                      <p className="text-rose-700">
                        [{req.errorCode || 'ERR'}] {req.errorMessage}
                      </p>
                    ) : (
                      <p>{req.editorNotes || '-'}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {(req.status === 'editorial_pending' || req.status === 'submitted') && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUrlId(req.id);
                            setUrlValue(req.publishedUrl || '');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-white whitespace-nowrap shrink-0"
                        >
                          <Link2 className="w-3 h-3" />
                          Catat URL Terbit
                        </button>
                      )}
                      {req.status === 'failed' && req.approvalDecision === 'approved' && (
                        <button
                          type="button"
                          disabled={retryingId === req.id}
                          onClick={() => void handleIdempotentRetry(req)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {retryingId === req.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          Retry
                        </button>
                      )}
                      {req.status === 'pending_approval' && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('approval_center')}
                          className="px-2.5 py-1 text-xs font-medium text-[#1E3A5F] border border-slate-300 rounded hover:bg-white whitespace-nowrap shrink-0"
                        >
                          Tinjau
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    Belum ada catatan publikasi pada filter ini.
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
