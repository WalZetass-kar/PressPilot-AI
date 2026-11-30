import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  FileWarning,
  Loader2,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest } from '../../lib/api';
import {
  appendAuditLog,
  updatePublicationApprovalDoc,
  updatePublicationOutcomeDoc,
} from '../../lib/firestoreStore';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type { ConnectorType, PublicationRequest } from '../../types/presspilot';

interface LegalReviewResult {
  riskLevel: 'low' | 'medium' | 'high';
  piiDetected: string[];
  policyWarnings: string[];
  transparencyCheck: string;
  recommendation: string;
}

interface ManualPackagePayload {
  platformName: string;
  instructions: string[];
  formattedTitle: string;
  formattedMarkdown: string;
  transparencyDisclosure: string;
  tags: string[];
}

function inferConnectorType(platformDomain: string, submissionMethod: string): ConnectorType {
  if (submissionMethod !== 'official_api') return 'manual';
  const d = platformDomain.toLowerCase();
  if (d.includes('dev.to')) return 'devto';
  if (d.includes('blogger') || d.includes('blogspot')) return 'blogger';
  return 'wordpress';
}

export function ApprovalCenterView() {
  const {
    user,
    activeWorkspace,
    activeProfile,
    articles,
    mediaPlatforms,
    connectedAccounts,
    publicationRequests,
    setActiveSection,
    notify,
    confirmAction,
  } = usePressPilot();

  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [selectedReqId, setSelectedReqId] = useState<string>('');
  const [publishMode, setPublishMode] = useState<'draft' | 'publish'>('draft');
  const [editorNotes, setEditorNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [legalReview, setLegalReview] = useState<LegalReviewResult | null>(null);
  const [acting, setActing] = useState(false);
  const [manualPackageModal, setManualPackageModal] = useState<ManualPackagePayload | null>(null);

  const visibleRequests = useMemo(() => {
    if (filter === 'pending') {
      return publicationRequests.filter(
        (r) => r.status === 'pending_approval' || r.status === 'approved' || r.approvalDecision === 'invalidated'
      );
    }
    return publicationRequests;
  }, [publicationRequests, filter]);

  const selectedReq: PublicationRequest | null = useMemo(
    () =>
      visibleRequests.find((r) => r.id === selectedReqId) ||
      visibleRequests[0] ||
      null,
    [visibleRequests, selectedReqId]
  );

  const linkedArticle = useMemo(
    () => (selectedReq ? articles.find((a) => a.id === selectedReq.articleId) || null : null),
    [selectedReq, articles]
  );

  const linkedPlatform = useMemo(
    () => (selectedReq ? mediaPlatforms.find((p) => p.id === selectedReq.platformId) || null : null),
    [selectedReq, mediaPlatforms]
  );

  const connectorType: ConnectorType = useMemo(() => {
    if (!selectedReq) return 'manual';
    return inferConnectorType(linkedPlatform?.domain || '', selectedReq.submissionMethod);
  }, [selectedReq, linkedPlatform]);

  const matchingAccount = useMemo(
    () =>
      connectedAccounts.find(
        (acc) =>
          acc.status === 'connected' &&
          (acc.platformId === selectedReq?.platformId || acc.connectorType === connectorType)
      ) || null,
    [connectedAccounts, selectedReq, connectorType]
  );

  const isStaleVersion = Boolean(
    selectedReq &&
      linkedArticle &&
      (linkedArticle.currentVersion !== selectedReq.versionNumber ||
        selectedReq.approvalDecision === 'invalidated')
  );

  const isTerminalStatus = Boolean(
    selectedReq && (selectedReq.status === 'published' || selectedReq.status === 'cancelled')
  );

  const unverifiedClaims = useMemo(
    () =>
      (linkedArticle?.claims || []).filter(
        (c) => !c.publishable || c.verificationStatus === 'unverified' || c.verificationStatus === 'conflicting'
      ),
    [linkedArticle]
  );

  const handleRunLegalReview = async () => {
    if (!activeWorkspace || !selectedReq || !linkedArticle) return;
    const confirmed = await confirmAction({
      title: 'Jalankan Legal & Policy Review AI?',
      message: `AI Legal & Policy Reviewer akan memeriksa kepatuhan kebijakan ${selectedReq.platformName}, deteksi PII, dan label transparansi untuk "${linkedArticle.title}".`,
      confirmLabel: 'Jalankan Review',
    });
    if (!confirmed) return;
    setReviewing(true);
    try {
      const { review } = await apiRequest<{ review: LegalReviewResult }>('/approvals/legal-review', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          articleTitle: linkedArticle.title,
          content: linkedArticle.content,
          transparencyLabel: selectedReq.transparencyLabel,
          platformName: selectedReq.platformName,
          platformPolicy: linkedPlatform?.contentPolicy || '',
          unverifiedClaimsCount: unverifiedClaims.length,
        },
      });
      setLegalReview(review);
      notify('Legal & Policy Review selesai.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menjalankan legal review.', 'error');
    } finally {
      setReviewing(false);
    }
  };

  const handleDecision = async (
    decision: 'approved' | 'revision_requested' | 'rejected' | 'cancelled',
    andSubmit = false
  ) => {
    if (!activeWorkspace || !selectedReq || !linkedArticle) return;
    if (isTerminalStatus) {
      notify(
        `Pengajuan berstatus "${selectedReq.status}" sudah final dan tidak dapat diubah lagi.`,
        'error'
      );
      return;
    }
    if (isStaleVersion && decision === 'approved') {
      notify(
        'Artikel telah diubah sejak pengajuan ini dibuat. Ajukan ulang versi terbaru dari Article Studio.',
        'error'
      );
      return;
    }

    const decisionCopy: Record<
      'approved' | 'revision_requested' | 'rejected' | 'cancelled',
      { title: string; message: string; confirmLabel: string; tone: 'primary' | 'warning' | 'danger' }
    > = {
      approved: andSubmit
        ? {
            title:
              connectorType !== 'manual' && matchingAccount
                ? 'Setujui & Kirim via API Resmi?'
                : 'Setujui & Siapkan Paket Manual?',
            message: `Artikel "${selectedReq.articleTitle}" (v${selectedReq.versionNumber}) akan disetujui secara kriptografis dan ${
              connectorType !== 'manual' && matchingAccount
                ? `dikirim ke ${selectedReq.platformName} dalam mode "${publishMode === 'publish' ? 'Terbitkan Langsung' : 'Draft'}"`
                : `disiapkan paket pengiriman manualnya untuk ${selectedReq.platformName}`
            }.${unverifiedClaims.length > 0 ? `\n\nPerhatian: Masih ada ${unverifiedClaims.length} klaim belum terverifikasi.` : ''}`,
            confirmLabel: 'Setujui & Lanjutkan',
            tone: unverifiedClaims.length > 0 || publishMode === 'publish' ? 'warning' : 'primary',
          }
        : {
            title: 'Catat Persetujuan Artikel?',
            message: `Artikel "${selectedReq.articleTitle}" (v${selectedReq.versionNumber}) untuk ${selectedReq.platformName} akan ditandai Disetujui tanpa pengiriman otomatis saat ini.`,
            confirmLabel: 'Approve Saja',
            tone: 'primary',
          },
      revision_requested: {
        title: 'Minta Revisi Artikel?',
        message: `Pengajuan "${selectedReq.articleTitle}" akan dikembalikan untuk revisi editorial.`,
        confirmLabel: 'Minta Revisi',
        tone: 'warning',
      },
      rejected: {
        title: 'Tolak Pengajuan Publikasi?',
        message: `Pengajuan "${selectedReq.articleTitle}" ke ${selectedReq.platformName} akan ditolak.`,
        confirmLabel: 'Ya, Tolak',
        tone: 'danger',
      },
      cancelled: {
        title: 'Batalkan Pengajuan Publikasi?',
        message: `Pengajuan "${selectedReq.articleTitle}" ke ${selectedReq.platformName} akan dibatalkan.`,
        confirmLabel: 'Ya, Batalkan',
        tone: 'danger',
      },
    };

    const confirmed = await confirmAction(decisionCopy[decision]);
    if (!confirmed) return;

    setActing(true);
    try {
      // Compute exact server hashes for the current article version & payload
      const { versionHash, payloadHash } = await apiRequest<{
        versionHash: string;
        payloadHash: string;
      }>('/approvals/compute-hash', {
        method: 'POST',
        body: {
          articleId: selectedReq.articleId,
          title: linkedArticle.title,
          subtitle: linkedArticle.subtitle,
          content: linkedArticle.content,
          transparencyLabel: selectedReq.transparencyLabel,
          versionNumber: selectedReq.versionNumber,
          platformId: selectedReq.platformId,
          submissionMethod: selectedReq.submissionMethod,
          sharedDataSummary: selectedReq.sharedDataSummary,
        },
      });

      const decisionRes = await apiRequest<{
        approval: { approvedAt: string; approvedBy: string };
      }>(`/approvals/${encodeURIComponent(selectedReq.id)}/decision`, {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          articleId: selectedReq.articleId,
          versionNumber: selectedReq.versionNumber,
          versionHash,
          platformId: selectedReq.platformId,
          payloadHash,
          decision,
          notes: editorNotes,
        },
      });

      const nextStatus =
        decision === 'approved'
          ? 'approved'
          : decision === 'revision_requested'
          ? 'needs_review'
          : decision === 'rejected'
          ? 'rejected'
          : 'cancelled';

      await updatePublicationApprovalDoc(activeWorkspace.id, selectedReq.id, {
        status: nextStatus,
        approvalDecision: decision,
        approvedVersionHash: decision === 'approved' ? versionHash : '',
        approvedBy: decisionRes.approval.approvedBy || user?.uid || 'owner',
        approvedAt: decisionRes.approval.approvedAt || new Date().toISOString(),
        editorNotes,
      });

      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: `approval.${decision}`,
        targetType: 'publication_request',
        targetId: selectedReq.id,
        summary: `Keputusan "${decision}" dicatat untuk "${selectedReq.articleTitle}" (v${selectedReq.versionNumber}) ke ${selectedReq.platformName}.`,
      });

      if (!andSubmit) {
        notify(`Keputusan "${decision}" berhasil dicatat.`, 'success');
        setEditorNotes('');
        return;
      }

      // Immediately execute server-gated submission
      const effectiveConnector: ConnectorType =
        connectorType !== 'manual' && matchingAccount ? connectorType : 'manual';

      const submitRes = await apiRequest<{
        outcome: {
          ok: boolean;
          status: 'published' | 'submitted' | 'editorial_pending' | 'failed';
          submissionId: string;
          publishedUrl: string;
          responseSummary: string;
          manualPackage?: ManualPackagePayload;
          errorCode?: string;
          errorMessage?: string;
        };
      }>(`/publication-requests/${encodeURIComponent(selectedReq.id)}/submit`, {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          idempotencyKey: selectedReq.idempotencyKey,
          articleId: selectedReq.articleId,
          versionNumber: selectedReq.versionNumber,
          platformId: selectedReq.platformId,
          submissionMethod: selectedReq.submissionMethod,
          sharedDataSummary: selectedReq.sharedDataSummary,
          connectorType: effectiveConnector,
          accountId: matchingAccount?.id,
          article: {
            title: linkedArticle.title,
            subtitle: linkedArticle.subtitle,
            content: linkedArticle.content,
            summary: linkedArticle.summary,
            slug: linkedArticle.slug,
            tags: linkedArticle.tags || [],
            transparencyLabel: selectedReq.transparencyLabel,
            publishStatus: publishMode,
          },
        },
      });

      await updatePublicationOutcomeDoc(activeWorkspace.id, selectedReq.id, {
        status: submitRes.outcome.status,
        submissionId: submitRes.outcome.submissionId || '',
        publishedUrl: submitRes.outcome.publishedUrl || '',
        editorNotes: submitRes.outcome.responseSummary || '',
        errorCode: submitRes.outcome.errorCode || '',
        errorMessage: submitRes.outcome.errorMessage || '',
        retryCount: selectedReq.retryCount || 0,
      });

      await appendAuditLog(activeWorkspace.id, {
        actorType: 'system',
        actorId: effectiveConnector,
        action: submitRes.outcome.ok ? 'publication.submitted' : 'publication.failed',
        targetType: 'publication_request',
        targetId: selectedReq.id,
        summary: submitRes.outcome.responseSummary,
      });

      if (submitRes.outcome.manualPackage) {
        setManualPackageModal({
          ...submitRes.outcome.manualPackage,
          platformName: selectedReq.platformName,
        });
      }

      notify(submitRes.outcome.responseSummary, submitRes.outcome.ok ? 'success' : 'error');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses keputusan approval.', 'error');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Mandatory Approval Policy Header */}
      <div className="bg-white border border-slate-200 rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Approval Center
          </p>
          <h1 className="mt-0.5 text-lg font-semibold text-slate-900">
            Persetujuan Publikasi Berbasis Hash
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Edit artikel otomatis membatalkan persetujuan versi sebelumnya.
          </p>
        </div>
        <div className="flex items-center gap-1 border border-slate-200 rounded p-0.5 bg-slate-50">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
              filter === 'pending' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Perlu Tindakan
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
              filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Semua Pengajuan ({publicationRequests.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Queue List */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Antrean Pengajuan ({visibleRequests.length})
            </span>
          </div>
          <div className="divide-y divide-slate-200 max-h-[640px] overflow-y-auto">
            {visibleRequests.map((req) => (
              <button
                key={req.id}
                type="button"
                onClick={() => {
                  setSelectedReqId(req.id);
                  setLegalReview(null);
                  setEditorNotes(req.editorNotes || '');
                }}
                className={`w-full text-left px-4 py-3.5 transition-colors ${
                  selectedReq?.id === req.id ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                }`}
              >
                <p className="text-sm font-medium text-slate-900 line-clamp-2">{req.articleTitle}</p>
                <p className="text-xs text-slate-600 mt-1">
                  {req.platformName} · v{req.versionNumber}
                </p>
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Status: {req.status} · Keputusan: {req.approvalDecision}
                </p>
              </button>
            ))}
            {visibleRequests.length === 0 && (
              <div className="p-8 text-center">
                <ShieldCheck className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="mt-2 text-sm text-slate-600">Antrean approval kosong.</p>
                <button
                  type="button"
                  onClick={() => setActiveSection('article_studio')}
                  className="mt-3 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                >
                  Ke Article Studio
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Detailed Pre-Submission Review Card */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md p-6 space-y-5">
          {!selectedReq ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Pilih item pengajuan di sebelah kiri untuk meninjau payload lengkap sebelum disetujui.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#1E3A5F]">
                    {selectedReq.transparencyLabel} · Versi {selectedReq.versionNumber}
                  </p>
                  <h2 className="mt-1 text-lg font-semibold text-slate-900">
                    {selectedReq.articleTitle}
                  </h2>
                  <p className="text-xs font-mono text-slate-500 mt-1">
                    VersionHash: {selectedReq.versionHash.slice(0, 16)} · PayloadHash:{' '}
                    {selectedReq.payloadHash.slice(0, 16)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRunLegalReview}
                  disabled={reviewing || !linkedArticle}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {reviewing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  )}
                  Jalankan Legal & Policy Review
                </button>
              </div>

              {isStaleVersion && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded flex items-start gap-2.5 text-xs text-rose-900">
                  <FileWarning className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Persetujuan Tidak Berlaku (Versi Artikel Berubah)</p>
                    <p className="mt-0.5">
                      Artikel telah diedit ke versi terbaru (v{linkedArticle?.currentVersion}).
                      Silakan ajukan ulang versi terbaru dari Article Studio agar hash persetujuan
                      cocok.
                    </p>
                  </div>
                </div>
              )}

              {/* Structured Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 bg-[#F8F9FA] border border-slate-200 rounded text-xs">
                <div>
                  <p className="text-slate-500">Subjek Profil</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {activeProfile?.displayName || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Platform Tujuan</p>
                  <p className="font-medium text-slate-900 mt-0.5">{selectedReq.platformName}</p>
                </div>
                <div>
                  <p className="text-slate-500">Metode & Biaya</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {selectedReq.submissionMethod} · {selectedReq.costStatus}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Konektor Aktif</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {connectorType !== 'manual' && matchingAccount
                      ? `${matchingAccount.accountLabel} (${connectorType})`
                      : 'Manual Submission Package'}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-500">Ringkasan Data yang Dibagikan</p>
                  <p className="text-slate-800 mt-0.5">{selectedReq.sharedDataSummary}</p>
                </div>
              </div>

              {/* Unverified Claims Warning */}
              {unverifiedClaims.length > 0 && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded text-xs text-amber-950">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-700" />
                    {unverifiedClaims.length} Klaim Belum Terverifikasi / Perlu Konfirmasi
                  </div>
                  <ul className="mt-1.5 list-disc pl-5 space-y-0.5">
                    {unverifiedClaims.slice(0, 5).map((c) => (
                      <li key={c.id}>
                        {c.claimText} ({c.verificationStatus})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Legal Review Output */}
              {legalReview && (
                <div className="p-4 border border-slate-200 rounded bg-white space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      Hasil Legal & Policy Reviewer AI
                    </span>
                    <span className="font-mono uppercase text-slate-700">
                      Risiko: {legalReview.riskLevel}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    <strong>Transparansi:</strong> {legalReview.transparencyCheck}
                  </p>
                  {legalReview.piiDetected.length > 0 && (
                    <p className="text-rose-800">
                      <strong>PII Terdeteksi:</strong> {legalReview.piiDetected.join('; ')}
                    </p>
                  )}
                  {legalReview.policyWarnings.length > 0 && (
                    <p className="text-amber-900">
                      <strong>Peringatan Kebijakan:</strong> {legalReview.policyWarnings.join('; ')}
                    </p>
                  )}
                  <p className="text-slate-700">
                    <strong>Rekomendasi:</strong> {legalReview.recommendation}
                  </p>
                </div>
              )}

              {/* Formatted Preview */}
              {linkedArticle && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Pratinjau Konten yang Akan Dikirim
                  </p>
                  <div className="max-h-72 overflow-y-auto p-4 border border-slate-200 rounded bg-white">
                    <p className="text-xs italic text-slate-600 mb-2">
                      Transparansi Konten: {selectedReq.transparencyLabel}
                    </p>
                    <MarkdownRenderer content={linkedArticle.content} />
                  </div>
                </div>
              )}

              {/* Controls & Decision Actions */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                {isTerminalStatus && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700">
                    Pengajuan ini sudah berstatus <strong className="font-mono">{selectedReq.status}</strong>{' '}
                    dan terkunci permanen oleh aturan keamanan.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mode Publikasi (khusus konektor API resmi)
                    </label>
                    <select
                      value={publishMode}
                      onChange={(e) => setPublishMode(e.target.value as 'draft' | 'publish')}
                      disabled={isTerminalStatus || connectorType === 'manual' || !matchingAccount}
                      className="w-full text-xs border border-slate-300 rounded px-2.5 py-2 bg-white disabled:bg-slate-100"
                    >
                      <option value="draft">Kirim sebagai Draft di Platform Tujuan</option>
                      <option value="publish">Terbitkan Langsung (Publish)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Catatan Persetujuan / Revisi
                    </label>
                    <input
                      type="text"
                      value={editorNotes}
                      onChange={(e) => setEditorNotes(e.target.value)}
                      disabled={isTerminalStatus}
                      placeholder="Opsional: alasan persetujuan, revisi, atau penolakan..."
                      className="w-full text-xs border border-slate-300 rounded px-3 py-2 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={acting || isTerminalStatus || isStaleVersion || !linkedArticle}
                    onClick={() => void handleDecision('approved', true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {acting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    {selectedReq.status === 'approved'
                      ? connectorType !== 'manual' && matchingAccount
                        ? 'Kirim Publikasi via API Resmi'
                        : 'Siapkan Paket Manual Sekarang'
                      : connectorType !== 'manual' && matchingAccount
                      ? 'Approve & Submit via API Resmi'
                      : 'Approve & Siapkan Paket Manual'}
                  </button>
                  {selectedReq.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={acting || isTerminalStatus || isStaleVersion || !linkedArticle}
                      onClick={() => void handleDecision('approved', false)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-emerald-700 text-emerald-800 rounded hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve Saja
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={acting || isTerminalStatus}
                    onClick={() => void handleDecision('revision_requested', false)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Minta Revisi
                  </button>
                  <button
                    type="button"
                    disabled={acting || isTerminalStatus}
                    onClick={() => void handleDecision('rejected', false)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-white border border-rose-300 text-rose-700 rounded hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Tolak
                  </button>
                  <button
                    type="button"
                    disabled={acting || isTerminalStatus}
                    onClick={() => void handleDecision('cancelled', false)}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Batalkan
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Manual Submission Package Modal */}
      {manualPackageModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-md p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Paket Manual — {manualPackageModal.platformName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Salin konten di bawah dan kirim melalui akun platform Anda.
                </p>
              </div>
              <button type="button" onClick={() => setManualPackageModal(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <ol className="text-xs text-slate-700 space-y-1 bg-slate-50 border border-slate-200 rounded p-3.5">
              {manualPackageModal.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-semibold text-slate-700">Judul & Isi Markdown</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(
                      `# ${manualPackageModal.formattedTitle}\n\n${manualPackageModal.formattedMarkdown}`
                    );
                    notify('Judul & isi Markdown disalin ke clipboard.', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1E3A5F] text-white rounded"
                >
                  <ClipboardCopy className="w-3 h-3" />
                  Salin Semua
                </button>
              </div>
              <pre className="p-3.5 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-800 whitespace-pre-wrap max-h-72 overflow-y-auto">
                {`# ${manualPackageModal.formattedTitle}\n\n${manualPackageModal.formattedMarkdown}`}
              </pre>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setManualPackageModal(null);
                  setActiveSection('publications');
                }}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded"
              >
                Buka Publication Tracker
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
