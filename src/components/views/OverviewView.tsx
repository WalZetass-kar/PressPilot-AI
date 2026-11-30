import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest, pollTaskUntilDone } from '../../lib/api';
import { MarkdownRenderer } from '../MarkdownRenderer';

export function OverviewView() {
  const {
    activeWorkspace,
    activeProfile,
    profiles,
    documents,
    facts,
    articles,
    mediaPlatforms,
    connectedAccounts,
    publicationRequests,
    seoChecks,
    officeAgents,
    realtimeEvents,
    setActiveSection,
    setSelectedArticleId,
    openAgentChat,
    notify,
    confirmAction,
  } = usePressPilot();

  const [reportLoading, setReportLoading] = useState(false);
  const [reportMarkdown, setReportMarkdown] = useState<string>('');
  const [reportProgress, setReportProgress] = useState<string>('');

  const metrics = useMemo(() => {
    const verifiedFacts = facts.filter(
      (f) => f.verificationStatus === 'verified' || f.verificationStatus === 'user_confirmed'
    ).length;
    const pendingApprovals = publicationRequests.filter(
      (r) => r.status === 'pending_approval'
    ).length;
    const publishedCount = publicationRequests.filter((r) => r.status === 'published').length;
    const failedCount = publicationRequests.filter((r) => r.status === 'failed').length;
    return {
      profilesCount: profiles.length,
      documentsCount: documents.length,
      factsCount: facts.length,
      verifiedFactsCount: verifiedFacts,
      articlesCount: articles.length,
      pendingApprovalsCount: pendingApprovals,
      publishedCount,
      failedCount,
      connectorsCount: connectedAccounts.filter((c) => c.status === 'connected').length,
      seoChecksCount: seoChecks.length,
      platformsCount: mediaPlatforms.length,
    };
  }, [
    profiles,
    documents,
    facts,
    articles,
    publicationRequests,
    connectedAccounts,
    seoChecks,
    mediaPlatforms,
  ]);

  const pendingQueue = useMemo(
    () => publicationRequests.filter((r) => r.status === 'pending_approval').slice(0, 5),
    [publicationRequests]
  );

  const recentArticles = useMemo(() => articles.slice(0, 5), [articles]);

  const handleGenerateExecutiveReport = async () => {
    if (!activeWorkspace) return;
    const confirmed = await confirmAction({
      title: 'Susun Laporan Eksekutif CEO?',
      message: `AI Data Analyst & CEO akan menganalisis metrik workspace "${activeWorkspace.name}" untuk membuat ringkasan eksekutif terbaru.`,
      confirmLabel: 'Susun Laporan',
    });
    if (!confirmed) return;
    setReportLoading(true);
    setReportProgress('Menugaskan AI Data Analyst & CEO...');
    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/reports/executive', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          workspaceName: activeWorkspace.name,
          profileName: activeProfile?.displayName || 'Profil Utama',
          metrics: {
            profilesCount: metrics.profilesCount,
            documentsCount: metrics.documentsCount,
            factsCount: metrics.factsCount,
            verifiedFactsCount: metrics.verifiedFactsCount,
            articlesCount: metrics.articlesCount,
            pendingApprovalsCount: metrics.pendingApprovalsCount,
            publishedCount: metrics.publishedCount,
            failedCount: metrics.failedCount,
            connectorsCount: metrics.connectorsCount,
            seoChecksCount: metrics.seoChecksCount,
          },
        },
      });

      const { result } = await pollTaskUntilDone<{ reportMarkdown: string }>(
        activeWorkspace.id,
        taskId,
        (t) => setReportProgress(`${t.progress}% — ${t.resultSummary || 'Menyusun laporan...'}`)
      );

      setReportMarkdown(result.reportMarkdown || '');
      notify('Laporan Eksekutif Newsroom selesai disusun.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyusun laporan eksekutif.', 'error');
    } finally {
      setReportLoading(false);
      setReportProgress('');
    }
  };

  const kpiCards = [
    {
      label: 'Dokumen Knowledge',
      value: metrics.documentsCount,
      sub: `${metrics.verifiedFactsCount} / ${metrics.factsCount} fakta terverifikasi`,
      action: () => setActiveSection('knowledge'),
    },
    {
      label: 'Draft & Artikel',
      value: metrics.articlesCount,
      sub: `${metrics.platformsCount} platform media terdaftar`,
      action: () => setActiveSection('article_studio'),
    },
    {
      label: 'Menunggu Approval',
      value: metrics.pendingApprovalsCount,
      sub: 'Approval Mode wajib aktif',
      action: () => setActiveSection('approval_center'),
    },
    {
      label: 'Publikasi Terbit',
      value: metrics.publishedCount,
      sub: `${metrics.failedCount} gagal · ${metrics.seoChecksCount} inspeksi SEO`,
      action: () => setActiveSection('publications'),
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Editorial Header Band */}
      <div className="bg-white border border-slate-200 rounded-md p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {activeWorkspace?.name} · Newsroom
          </p>
          <h1 className="mt-0.5 text-xl font-semibold text-slate-900 tracking-tight">
            {activeProfile ? activeProfile.displayName : 'Belum Ada Profil Subjek'}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSection('workspace')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-4 h-4" />
            Buka AI Workspace
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('virtual_office')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white text-slate-800 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Building2 className="w-4 h-4" />
            Lihat Kantor 3D
          </button>
          <button
            type="button"
            onClick={handleGenerateExecutiveReport}
            disabled={reportLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white text-slate-800 border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {reportLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            Laporan Eksekutif CEO
          </button>
        </div>
      </div>

      {/* Real Database KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.action}
            className="text-left bg-white border border-slate-200 rounded-md p-5 hover:border-slate-300 transition-colors"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              {card.label}
            </p>
            <p className="mt-2 text-3xl font-semibold text-slate-900 tabular-nums">{card.value}</p>
            <p className="mt-1.5 text-xs text-slate-600">{card.sub}</p>
          </button>
        ))}
      </div>

      {/* Onboarding Checklist when workspace is fresh */}
      {metrics.documentsCount === 0 && metrics.articlesCount === 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setActiveSection('knowledge')}
            className="bg-white flex items-center gap-3 p-4 text-left border border-slate-200 rounded-md hover:border-slate-300"
          >
            <FolderOpen className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">1. Tambah Knowledge Base</p>
              <p className="text-xs text-slate-500 truncate">Unggah CV, dokumen, atau URL</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('article_studio')}
            className="bg-white flex items-center gap-3 p-4 text-left border border-slate-200 rounded-md hover:border-slate-300"
          >
            <FileText className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">2. Susun & Audit Artikel</p>
              <p className="text-xs text-slate-500 truncate">Draft orisinal & Fact Check AI</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('integrations')}
            className="bg-white flex items-center gap-3 p-4 text-left border border-slate-200 rounded-md hover:border-slate-300"
          >
            <Send className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">3. Konektor & Approval</p>
              <p className="text-xs text-slate-500 truncate">API resmi atau paket manual</p>
            </div>
          </button>
        </div>
      )}

      {/* Executive Report Output */}
      {(reportLoading || reportMarkdown) && (
        <div className="bg-white border border-slate-200 rounded-md p-5">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Laporan Eksekutif Newsroom
            </h2>
            {reportProgress && (
              <span className="text-xs font-mono text-slate-600 tabular-nums">{reportProgress}</span>
            )}
          </div>
          {reportMarkdown ? (
            <MarkdownRenderer content={reportMarkdown} className="mt-3" />
          ) : (
            <p className="mt-3 text-xs text-slate-500">Menyusun laporan...</p>
          )}
        </div>
      )}

      {/* 2-Column Operational Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Approval Queue & Recent Articles */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1E3A5F]" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Antrean Approval Center
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('approval_center')}
                className="text-xs font-medium text-[#1E3A5F] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                Kelola Semua <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            {pendingQueue.length === 0 ? (
              <div className="p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                <CheckCircle2 className="w-4 h-4 text-slate-400" />
                <span>Tidak ada pengajuan menunggu persetujuan.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {pendingQueue.map((req) => (
                  <div
                    key={req.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {req.articleTitle}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {req.platformName} · Versi {req.versionNumber} · {req.submissionMethod} ·{' '}
                        {req.transparencyLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection('approval_center')}
                      className="px-3 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
                    >
                      Tinjau
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#1E3A5F]" />
                <h2 className="text-sm font-semibold text-slate-900">Artikel Terbaru</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('article_studio')}
                className="text-xs font-medium text-[#1E3A5F] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                Buka Studio <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            {recentArticles.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-sm text-slate-600">Belum ada draft artikel tersimpan.</p>
                <button
                  type="button"
                  onClick={() => setActiveSection('article_studio')}
                  className="mt-3 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Buat Draft Pertama
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {recentArticles.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => {
                      setSelectedArticleId(art.id);
                      setActiveSection('article_studio');
                    }}
                    className="w-full text-left px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{art.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        v{art.currentVersion} · {art.status} · {art.transparencyLabel} ·{' '}
                        {art.claims.length} klaim teraudit
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live AI Agents & Task Events */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Tim AI Newsroom ({officeAgents.length || 10} Agent)
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('virtual_office')}
                className="text-xs font-medium text-[#1E3A5F] hover:underline whitespace-nowrap shrink-0"
              >
                Kantor 3D
              </button>
            </div>
            <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto">
              {officeAgents.map((agent) => (
                <div
                  key={agent.id}
                  className="px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {agent.name}{' '}
                      <span className="font-normal text-slate-500">· {agent.roleTitle}</span>
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {agent.activeTaskTitle
                        ? `${agent.activeTaskTitle} (${agent.progress}%)`
                        : `Status: ${agent.status}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAgentChat(agent.id)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Chat
                  </button>
                </div>
              ))}
              {officeAgents.length === 0 && (
                <p className="p-5 text-sm text-slate-500">Memuat status tim agent...</p>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Aktivitas Tugas Real-Time</h2>
            </div>
            <div className="divide-y divide-slate-200 max-h-60 overflow-y-auto">
              {realtimeEvents.slice(0, 8).map((ev) => (
                <div key={ev.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-900 truncate">{ev.title}</p>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                      {ev.progress}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{ev.message}</p>
                </div>
              ))}
              {realtimeEvents.length === 0 && (
                <p className="p-5 text-xs text-slate-500">Belum ada aktivitas tugas berjalan.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
