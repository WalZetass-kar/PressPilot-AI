import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FilePlus2,
  History,
  Loader2,
  Monitor,
  Save,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest, pollTaskUntilDone } from '../../lib/api';
import {
  appendAuditLog,
  createArticleWithVersion,
  createPublicationRequestDoc,
  updateArticleWithNewVersion,
  updatePublicationApprovalDoc,
} from '../../lib/firestoreStore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type {
  Article,
  ArticleClaim,
  ArticleContentType,
  ArticleVersion,
  LanguageCode,
  SourceRef,
} from '../../types/presspilot';

const CONTENT_TYPES: Array<{ value: ArticleContentType; label: string }> = [
  { value: 'contributor', label: 'Artikel Kontributor' },
  { value: 'personal_profile', label: 'Profil Personal' },
  { value: 'feature_story', label: 'Feature Story' },
  { value: 'experience', label: 'Pengalaman & Pelajaran' },
  { value: 'technology', label: 'Teknologi & Engineering' },
  { value: 'project', label: 'Proyek & Karya' },
  { value: 'opinion', label: 'Opini Profesional' },
  { value: 'press_release', label: 'Siaran Pers Resmi' },
  { value: 'case_study', label: 'Studi Kasus' },
];

export function ArticleStudioView() {
  const {
    user,
    activeWorkspace,
    activeProfile,
    articles,
    mediaPlatforms,
    publicationRequests,
    selectedArticleId,
    setSelectedArticleId,
    setActiveSection,
    buildWorkspaceContext,
    notify,
    confirmAction,
  } = usePressPilot();

  const selectedArticle: Article | null = useMemo(
    () => articles.find((a) => a.id === selectedArticleId) || articles[0] || null,
    [articles, selectedArticleId]
  );

  // Editable form state synced to selectedArticle
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [slug, setSlug] = useState('');
  const [contentType, setContentType] = useState<ArticleContentType>('contributor');
  const [language, setLanguage] = useState<LanguageCode>('id');
  const [transparencyLabel, setTransparencyLabel] = useState('Artikel Kontributor');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [claims, setClaims] = useState<ArticleClaim[]>([]);
  const [sources, setSources] = useState<SourceRef[]>([]);
  const [originalityNote, setOriginalityNote] = useState('');
  const [changeNote, setChangeNote] = useState('');

  // Studio Modes & Inspector Tabs
  const [previewMode, setPreviewMode] = useState<'edit' | 'desktop' | 'mobile'>('edit');
  const [inspectorTab, setInspectorTab] = useState<'claims' | 'sources' | 'editor' | 'versions'>('claims');
  const [versions, setVersions] = useState<ArticleVersion[]>([]);

  // Operations state
  const [saving, setSaving] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [reviseInstruction, setReviseInstruction] = useState('');
  const [factCheckSummary, setFactCheckSummary] = useState('');
  const [piiWarnings, setPiiWarnings] = useState<string[]>([]);

  // Generate Modal
  const [genOpen, setGenOpen] = useState(false);
  const [genTopic, setGenTopic] = useState('');
  const [genType, setGenType] = useState<ArticleContentType>('contributor');
  const [genCount, setGenCount] = useState<number>(1);
  const [genWithResearch, setGenWithResearch] = useState(true);

  // Submit to Approval Modal
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [targetPlatformId, setTargetPlatformId] = useState('');
  const [sharedDataSummary, setSharedDataSummary] = useState(
    'Hanya fakta publik/terkonfirmasi pada artikel ini. Tidak menyertakan NIK, alamat rumah, atau kontak privat.'
  );

  useEffect(() => {
    if (!selectedArticle) return;
    setTitle(selectedArticle.title);
    setSubtitle(selectedArticle.subtitle);
    setSlug(selectedArticle.slug);
    setContentType(selectedArticle.contentType);
    setLanguage(selectedArticle.language);
    setTransparencyLabel(selectedArticle.transparencyLabel);
    setSummary(selectedArticle.summary);
    setContent(selectedArticle.content);
    setSeoTitle(selectedArticle.seoTitle);
    setMetaDescription(selectedArticle.metaDescription);
    setTagsText((selectedArticle.tags || []).join(', '));
    setClaims(selectedArticle.claims || []);
    setSources(selectedArticle.sources || []);
    setOriginalityNote(selectedArticle.originalityNote || '');
    setChangeNote('');
    setFactCheckSummary('');
    setPiiWarnings([]);
  }, [selectedArticle?.id, selectedArticle?.currentVersion]);

  useEffect(() => {
    if (!user || !user.emailVerified || !activeWorkspace || !selectedArticle) {
      setVersions([]);
      return;
    }
    const path = `workspaces/${activeWorkspace.id}/articles/${selectedArticle.id}/versions`;
    const q = query(
      collection(db, 'workspaces', activeWorkspace.id, 'articles', selectedArticle.id, 'versions'),
      where('ownerId', '==', user.uid),
      where('workspaceId', '==', activeWorkspace.id),
      where('articleId', '==', selectedArticle.id)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ArticleVersion, 'id'>) }))
          .sort((a, b) => b.versionNumber - a.versionNumber);
        setVersions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return () => unsub();
  }, [user, activeWorkspace, selectedArticle?.id]);

  const invalidatePriorApprovals = async (articleId: string) => {
    if (!activeWorkspace) return;
    await apiRequest('/approvals/invalidate-article', {
      method: 'POST',
      body: { workspaceId: activeWorkspace.id, articleId },
    });
    const affected = publicationRequests.filter(
      (r) =>
        r.articleId === articleId &&
        (r.approvalDecision === 'approved' || r.status === 'pending_approval' || r.status === 'approved')
    );
    for (const req of affected) {
      await updatePublicationApprovalDoc(activeWorkspace.id, req.id, {
        status: 'needs_review',
        approvalDecision: 'invalidated',
        approvedVersionHash: '',
        approvedBy: req.approvedBy,
        approvedAt: req.approvedAt,
        editorNotes: 'Persetujuan otomatis dibatalkan karena artikel diedit ke versi baru.',
      });
    }
  };

  const handleSaveNewVersion = async () => {
    if (!activeWorkspace || !selectedArticle) return;
    const nextVersion = (selectedArticle.currentVersion || 1) + 1;
    const confirmed = await confirmAction({
      title: `Simpan Versi Baru (v${nextVersion})?`,
      message: `Versi immutable v${nextVersion} untuk "${title || selectedArticle.title}" akan disimpan. Persetujuan (approval) sebelumnya pada artikel ini otomatis dibatalkan agar hash tetap sinkron.`,
      confirmLabel: 'Simpan Versi Baru',
      tone: 'warning',
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      const { versionHash } = await apiRequest<{ versionHash: string }>('/approvals/compute-hash', {
        method: 'POST',
        body: {
          articleId: selectedArticle.id,
          title,
          subtitle,
          content,
          transparencyLabel,
          versionNumber: nextVersion,
          platformId: 'studio',
          submissionMethod: 'draft',
          sharedDataSummary: '',
        },
      });

      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      await updateArticleWithNewVersion(activeWorkspace.id, selectedArticle.id, {
        title,
        subtitle,
        slug,
        contentType,
        language,
        transparencyLabel,
        summary,
        content,
        seoTitle,
        metaDescription,
        tags,
        status: 'draft',
        newVersionNumber: nextVersion,
        versionHash,
        sources,
        claims,
        originalityNote,
        changeNote: changeNote.trim() || `Pembaruan editorial versi ${nextVersion}`,
      });

      await invalidatePriorApprovals(selectedArticle.id);
      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'article.version_saved',
        targetType: 'article',
        targetId: selectedArticle.id,
        summary: `Versi ${nextVersion} disimpan (hash ${versionHash.slice(0, 12)}). Approval lama untuk artikel ini otomatis dibatalkan.`,
      });

      setChangeNote('');
      notify(`Versi v${nextVersion} disimpan. Jika ada approval sebelumnya, wajib ditinjau ulang.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan versi artikel.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateArticles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !genTopic.trim()) return;
    if (!activeProfile) {
      notify('Buat atau pilih profil subjek di Knowledge Base terlebih dahulu.', 'error');
      return;
    }
    const confirmed = await confirmAction({
      title: `Generate ${genCount} Draft Artikel?`,
      message: `AI ${genWithResearch ? 'Researcher & ' : ''}Journalist akan menyusun ${genCount} artikel orisinal bertopik "${genTopic.trim().slice(0, 120)}${genTopic.trim().length > 120 ? '...' : ''}".`,
      confirmLabel: 'Mulai Penulisan',
    });
    if (!confirmed) return;
    setGenOpen(false);
    setBusyLabel('Menjalankan alur editorial multi-agent...');

    try {
      let researchContext = '';
      if (genWithResearch) {
        setBusyLabel('AI Researcher mengumpulkan sumber primer publik...');
        const { taskId: resTaskId } = await apiRequest<{ taskId: string }>('/research', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            profileId: activeProfile.id,
            topic: genTopic.trim(),
            context: buildWorkspaceContext(),
          },
        });
        const { result: brief } = await pollTaskUntilDone<{
          summary: string;
          factsFound: Array<{ fact: string; sourceTitle: string }>;
        }>(activeWorkspace.id, resTaskId, (t) =>
          setBusyLabel(`Riset (${t.progress}%): ${t.resultSummary || 'Menelusuri sumber...'}`)
        );
        researchContext = `${brief.summary}\n${(brief.factsFound || [])
          .map((f) => `- ${f.fact} (${f.sourceTitle})`)
          .join('\n')}`;
      }

      setBusyLabel(`AI Journalist menyusun ${genCount} draft artikel orisinal...`);
      const { taskId } = await apiRequest<{ taskId: string }>('/articles/generate', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          profileId: activeProfile.id,
          instruction: genTopic.trim(),
          contentType: genType,
          count: genCount,
          researchContext,
          existingTitles: articles.map((a) => a.title),
          context: buildWorkspaceContext(),
        },
      });

      const { result } = await pollTaskUntilDone<{
        articles: Array<{
          title: string;
          subtitle: string;
          slug: string;
          contentType: ArticleContentType;
          transparencyLabel: string;
          summary: string;
          content: string;
          seoTitle: string;
          metaDescription: string;
          tags: string[];
          versionHash: string;
          sources: SourceRef[];
          claims: ArticleClaim[];
          originalityNote: string;
        }>;
      }>(activeWorkspace.id, taskId, (t) =>
        setBusyLabel(`Penulisan (${t.progress}%): ${t.resultSummary || 'Menyusun artikel...'}`)
      );

      let firstId = '';
      for (const art of result.articles) {
        const id = await createArticleWithVersion(activeWorkspace.id, {
          profileId: activeProfile.id,
          title: art.title,
          subtitle: art.subtitle,
          slug: art.slug,
          contentType: art.contentType,
          language: activeWorkspace.language,
          transparencyLabel: art.transparencyLabel,
          summary: art.summary,
          content: art.content,
          seoTitle: art.seoTitle,
          metaDescription: art.metaDescription,
          tags: art.tags,
          versionHash: art.versionHash,
          sources: art.sources,
          claims: art.claims,
          originalityNote: art.originalityNote,
          changeNote: 'Draft awal dibuat oleh AI Journalist',
        });
        if (!firstId) firstId = id;
      }

      if (firstId) setSelectedArticleId(firstId);
      setGenTopic('');
      notify(`${result.articles.length} draft artikel baru siap ditinjau di Article Studio.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat artikel.', 'error');
    } finally {
      setBusyLabel('');
    }
  };

  const handleRunFactCheck = async () => {
    if (!activeWorkspace || !selectedArticle) return;
    const confirmed = await confirmAction({
      title: 'Jalankan Fact Check AI?',
      message: `AI Fact Checker akan mengaudit setiap klaim dalam "${title || selectedArticle.title}" terhadap Knowledge Base dan mendeteksi potensi PII.`,
      confirmLabel: 'Jalankan Fact Check',
    });
    if (!confirmed) return;
    setBusyLabel('AI Fact Checker sedang mengaudit setiap klaim...');
    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/articles/fact-check', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          profileId: activeProfile?.id || '',
          title,
          content,
          context: buildWorkspaceContext(),
        },
      });

      const { result } = await pollTaskUntilDone<{
        overallRisk: 'low' | 'medium' | 'high';
        summary: string;
        claims: ArticleClaim[];
        piiWarnings: string[];
      }>(activeWorkspace.id, taskId, (t) =>
        setBusyLabel(`Fact Check (${t.progress}%): ${t.resultSummary || 'Memeriksa bukti...'}`)
      );

      setClaims(result.claims);
      setFactCheckSummary(`Risiko: ${result.overallRisk.toUpperCase()} — ${result.summary}`);
      setPiiWarnings(result.piiWarnings || []);
      setInspectorTab('claims');
      notify('Audit klaim selesai. Simpan versi baru untuk mengunci hasil audit.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Fact check gagal.', 'error');
    } finally {
      setBusyLabel('');
    }
  };

  const handleRunEditorRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !selectedArticle || !reviseInstruction.trim()) return;
    const confirmed = await confirmAction({
      title: 'Jalankan Revisi AI Editor?',
      message: `AI Editor akan merevisi judul, subjudul, dan isi naskah sesuai instruksi:\n"${reviseInstruction.trim().slice(0, 120)}${reviseInstruction.trim().length > 120 ? '...' : ''}"`,
      confirmLabel: 'Revisi Naskah',
    });
    if (!confirmed) return;
    setBusyLabel('AI Editor memeriksa struktur, kejelasan, dan orisinalitas...');
    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/articles/revise', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          profileId: activeProfile?.id || '',
          articleId: selectedArticle.id,
          title,
          subtitle,
          content,
          instruction: reviseInstruction.trim(),
          existingTitles: articles.filter((a) => a.id !== selectedArticle.id).map((a) => a.title),
          context: buildWorkspaceContext(),
        },
      });

      const { result } = await pollTaskUntilDone<{
        editorialAssessment: string;
        revisedTitle: string;
        revisedSubtitle: string;
        revisedContent: string;
        changeNote: string;
        originalityNote: string;
      }>(activeWorkspace.id, taskId, (t) =>
        setBusyLabel(`Editor (${t.progress}%): ${t.resultSummary || 'Merevisi naskah...'}`)
      );

      setTitle(result.revisedTitle);
      setSubtitle(result.revisedSubtitle);
      setContent(result.revisedContent);
      setChangeNote(result.changeNote);
      setOriginalityNote(result.originalityNote);
      setReviseInstruction('');
      notify(`Revisi selesai (${result.editorialAssessment.slice(0, 80)}). Klik Simpan Versi Baru.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Revisi AI Editor gagal.', 'error');
    } finally {
      setBusyLabel('');
    }
  };

  const handleSubmitToApprovalCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !selectedArticle) return;
    const platform = mediaPlatforms.find((p) => p.id === targetPlatformId) || mediaPlatforms[0];
    if (!platform) {
      notify('Tambahkan platform media di Media Discovery terlebih dahulu.', 'error');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Kirim Artikel ke Approval Center?',
      message: `Artikel "${selectedArticle.title}" (v${selectedArticle.currentVersion}) akan diajukan untuk publikasi ke ${platform.name} (${platform.submissionMethod}).${
        unverifiedClaimsCount > 0 ? `\n\nPerhatian: Masih terdapat ${unverifiedClaimsCount} klaim belum terverifikasi.` : ''
      }`,
      confirmLabel: 'Kirim ke Antrean Approval',
      tone: unverifiedClaimsCount > 0 ? 'warning' : 'primary',
    });
    if (!confirmed) return;

    try {
      const { versionHash, payloadHash } = await apiRequest<{
        versionHash: string;
        payloadHash: string;
      }>('/approvals/compute-hash', {
        method: 'POST',
        body: {
          articleId: selectedArticle.id,
          title: selectedArticle.title,
          subtitle: selectedArticle.subtitle,
          content: selectedArticle.content,
          transparencyLabel: selectedArticle.transparencyLabel,
          versionNumber: selectedArticle.currentVersion,
          platformId: platform.id,
          submissionMethod: platform.submissionMethod,
          sharedDataSummary,
        },
      });

      const reqId = await createPublicationRequestDoc(activeWorkspace.id, {
        articleId: selectedArticle.id,
        articleTitle: selectedArticle.title,
        versionNumber: selectedArticle.currentVersion,
        versionHash,
        platformId: platform.id,
        platformName: platform.name,
        submissionMethod: platform.submissionMethod,
        costStatus: platform.costStatus,
        transparencyLabel: selectedArticle.transparencyLabel,
        sharedDataSummary,
        payloadHash,
      });

      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'publication_request.created',
        targetType: 'publication_request',
        targetId: reqId,
        summary: `Artikel "${selectedArticle.title}" (v${selectedArticle.currentVersion}) diajukan ke Approval Center untuk ${platform.name}.`,
      });

      setApprovalModalOpen(false);
      notify('Pengajuan berhasil dikirim ke Approval Center.', 'success');
      setActiveSection('approval_center');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal membuat pengajuan approval.', 'error');
    }
  };

  const unverifiedClaimsCount = useMemo(
    () => claims.filter((c) => !c.publishable || c.verificationStatus === 'unverified' || c.verificationStatus === 'conflicting').length,
    [claims]
  );

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {/* Top Action Bar */}
      <div className="bg-white border border-slate-200 rounded-md px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-base font-semibold text-slate-900">Article Studio</h1>
          <span className="text-xs text-slate-500">Versi immutable & Fact-Checking</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!activeProfile) {
                notify('Buat profil subjek di Knowledge Base terlebih dahulu sebelum membuat artikel.', 'info');
                setActiveSection('knowledge');
                return;
              }
              setGenOpen(true);
            }}
            disabled={Boolean(busyLabel)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Generate Editorial Plan & Artikel
          </button>
          {selectedArticle && (
            <>
              <button
                type="button"
                onClick={handleRunFactCheck}
                disabled={Boolean(busyLabel)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 border border-slate-300 bg-white rounded hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Fact Check AI
              </button>
              <button
                type="button"
                onClick={handleSaveNewVersion}
                disabled={saving || Boolean(busyLabel)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 border border-slate-300 bg-white rounded hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Simpan Versi Baru
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetPlatformId(mediaPlatforms[0]?.id || '');
                  setApprovalModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded hover:bg-emerald-900 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                Ajukan ke Approval Center
              </button>
            </>
          )}
        </div>
      </div>

      {busyLabel && (
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex items-center gap-2.5 text-xs text-slate-700">
          <Loader2 className="w-4 h-4 animate-spin text-[#1E3A5F]" />
          <span>{busyLabel}</span>
        </div>
      )}

      {/* Main Studio 3-Pane Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Article List */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Daftar Artikel ({articles.length})
            </span>
          </div>
          <div className="divide-y divide-slate-200 max-h-[680px] overflow-y-auto">
            {articles.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => setSelectedArticleId(art.id)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  selectedArticle?.id === art.id
                    ? 'bg-slate-50 font-medium text-slate-900'
                    : 'text-slate-700 hover:bg-slate-50/70'
                }`}
              >
                <p className="text-sm line-clamp-2">{art.title}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  v{art.currentVersion} · {art.transparencyLabel} · {art.status}
                </p>
              </button>
            ))}
            {articles.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                Belum ada draft artikel. Klik <strong>Generate Editorial Plan & Artikel</strong>{' '}
                untuk membuat draft berbasis Knowledge Base.
              </div>
            )}
          </div>
        </aside>

        {/* Center: Editor & Preview */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md overflow-hidden">
          {!selectedArticle ? (
            <div className="p-12 text-center">
              <Sparkles className="w-5 h-5 text-slate-400 mx-auto" />
              <p className="mt-2 text-sm font-medium text-slate-900">Pilih atau Buat Artikel</p>
              <p className="mt-1 text-xs text-slate-500">
                1–5 sudut pandang orisinal berbasis Knowledge Base.
              </p>
            </div>
          ) : (
            <div className="p-5 space-y-4">
              {/* Preview Toggle */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="text-xs text-slate-500 font-mono">
                  v{selectedArticle.currentVersion} · {selectedArticle.versionHash.slice(0, 12)}
                </div>
                <div className="flex items-center gap-1 border border-slate-200 rounded p-0.5 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('edit')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded ${
                      previewMode === 'edit' ? 'bg-white text-slate-900 font-medium shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Eye className="w-3 h-3" /> Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('desktop')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded ${
                      previewMode === 'desktop' ? 'bg-white text-slate-900 font-medium shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Monitor className="w-3 h-3" /> Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('mobile')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded ${
                      previewMode === 'mobile' ? 'bg-white text-slate-900 font-medium shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Smartphone className="w-3 h-3" /> Mobile
                  </button>
                </div>
              </div>

              {previewMode === 'edit' ? (
                <div className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Judul Artikel</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full text-base font-semibold text-slate-900 border border-slate-300 rounded px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Subjudul / Deck</label>
                    <input
                      type="text"
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      className="w-full text-sm text-slate-700 border border-slate-300 rounded px-3 py-1.5"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Jenis Konten</label>
                      <select
                        value={contentType}
                        onChange={(e) => setContentType(e.target.value as ArticleContentType)}
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-2 bg-white"
                      >
                        {CONTENT_TYPES.map((ct) => (
                          <option key={ct.value} value={ct.value}>
                            {ct.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Label Transparansi (Wajib)
                      </label>
                      <input
                        type="text"
                        value={transparencyLabel}
                        onChange={(e) => setTransparencyLabel(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Bahasa</label>
                      <select
                        value={language}
                        onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-2 bg-white"
                      >
                        <option value="id">Indonesia (id)</option>
                        <option value="en">English (en)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Isi Artikel (Markdown)
                    </label>
                    <textarea
                      rows={16}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      className="w-full text-sm font-mono leading-relaxed text-slate-800 border border-slate-300 rounded px-3 py-2.5 focus:outline-none focus:border-[#1E3A5F]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">SEO Title</label>
                      <input
                        type="text"
                        value={seoTitle}
                        onChange={(e) => setSeoTitle(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">URL Slug</label>
                      <input
                        type="text"
                        value={slug}
                        onChange={(e) => setSlug(e.target.value)}
                        className="w-full text-xs font-mono border border-slate-300 rounded px-2.5 py-1.5"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Meta Description
                      </label>
                      <input
                        type="text"
                        value={metaDescription}
                        onChange={(e) => setMetaDescription(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Tag (pisahkan koma)
                      </label>
                      <input
                        type="text"
                        value={tagsText}
                        onChange={(e) => setTagsText(e.target.value)}
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Catatan Perubahan Versi (Opsional)
                      </label>
                      <input
                        type="text"
                        value={changeNote}
                        onChange={(e) => setChangeNote(e.target.value)}
                        placeholder="Contoh: Memperjelas rujukan proyek dan menghapus klaim ambigu"
                        className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={`mx-auto border border-slate-200 rounded-md p-6 bg-white ${
                    previewMode === 'mobile' ? 'max-w-[375px]' : 'w-full'
                  }`}
                >
                  <p className="text-xs font-medium uppercase tracking-wider text-[#1E3A5F]">
                    Transparansi Konten: {transparencyLabel}
                  </p>
                  <h1 className="mt-2 text-2xl font-bold text-slate-900 leading-tight">{title}</h1>
                  {subtitle && <p className="mt-2 text-sm text-slate-600">{subtitle}</p>}
                  <hr className="my-4 border-slate-200" />
                  <MarkdownRenderer content={content} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Inspector (Claims, Sources, Editor AI, Versions) */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="grid grid-cols-4 border-b border-slate-200 text-xs font-medium">
            {[
              { id: 'claims', label: 'Klaim' },
              { id: 'sources', label: 'Sumber' },
              { id: 'editor', label: 'Editor' },
              { id: 'versions', label: 'Versi' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setInspectorTab(t.id as typeof inspectorTab)}
                className={`py-2.5 text-center border-b-2 transition-colors ${
                  inspectorTab === t.id
                    ? 'border-[#1E3A5F] text-slate-900 bg-slate-50'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 max-h-[640px] overflow-y-auto space-y-3">
            {inspectorTab === 'claims' && (
              <>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    Audit Klaim ({claims.length})
                  </span>
                  <span
                    className={
                      unverifiedClaimsCount > 0
                        ? 'text-amber-800 font-medium'
                        : 'text-emerald-700 font-medium'
                    }
                  >
                    {unverifiedClaimsCount} perlu konfirmasi
                  </span>
                </div>
                {factCheckSummary && (
                  <p className="text-xs text-slate-700 p-2.5 bg-slate-50 border border-slate-200 rounded">
                    {factCheckSummary}
                  </p>
                )}
                {piiWarnings.length > 0 && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                    <p className="font-semibold">Peringatan PII:</p>
                    <ul className="list-disc pl-4 mt-1 space-y-0.5">
                      {piiWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {claims.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Klik <strong>Fact Check AI</strong> di atas untuk mengaudit setiap klaim terhadap
                    Knowledge Base.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {claims.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 border border-slate-200 rounded bg-[#F8F9FA] space-y-1"
                      >
                        <div className="flex items-start gap-1.5">
                          {c.publishable ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 mt-0.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 mt-0.5 shrink-0" />
                          )}
                          <p className="text-xs text-slate-900 leading-snug">{c.claimText}</p>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Status: {c.verificationStatus} · Bukti: {c.sourceRef}
                        </p>
                        {c.conflictNote && (
                          <p className="text-[11px] text-rose-700">{c.conflictNote}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {inspectorTab === 'sources' && (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900">Catatan Orisinalitas</p>
                  <p className="text-xs text-slate-600 mt-1">
                    {originalityNote || 'Belum ada catatan orisinalitas.'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900">Rujukan Sumber ({sources.length})</p>
                  {sources.length === 0 ? (
                    <p className="text-xs text-slate-500 mt-1">Belum ada daftar rujukan eksplisit.</p>
                  ) : (
                    <ul className="mt-1.5 space-y-2">
                      {sources.map((s, i) => (
                        <li key={i} className="text-xs border border-slate-200 rounded p-2.5">
                          <p className="font-medium text-slate-900">{s.title}</p>
                          {s.note && <p className="text-slate-600 mt-0.5">{s.note}</p>}
                          {s.url && (
                            <a
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#1E3A5F] hover:underline break-all"
                            >
                              {s.url}
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {inspectorTab === 'editor' && (
              <form onSubmit={handleRunEditorRevision} className="space-y-3">
                <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-[#1E3A5F]" />
                  Revisi AI Editor
                </p>
                <textarea
                  rows={4}
                  required
                  value={reviseInstruction}
                  onChange={(e) => setReviseInstruction(e.target.value)}
                  placeholder="Contoh: Perkuat bagian pembuka agar lebih ringkas dan profesional untuk pembaca teknologi..."
                  className="w-full text-xs border border-slate-300 rounded p-2.5"
                />
                <button
                  type="submit"
                  disabled={Boolean(busyLabel) || !selectedArticle}
                  className="w-full py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50"
                >
                  Jalankan Revisi AI Editor
                </button>
              </form>
            )}

            {inspectorTab === 'versions' && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#1E3A5F]" />
                  Riwayat Versi Immutable ({versions.length})
                </p>
                {versions.map((v) => (
                  <div key={v.id} className="p-2.5 border border-slate-200 rounded bg-[#F8F9FA]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">Versi {v.versionNumber}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {v.versionHash.slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 mt-1">{v.changeNote}</p>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: `Muat Versi ${v.versionNumber} ke Editor?`,
                          message: `Judul dan isi editor saat ini akan digantikan oleh Versi ${v.versionNumber}. Perubahan yang belum disimpan ke versi baru akan tertimpa di editor.`,
                          confirmLabel: 'Muat Versi',
                          tone: 'warning',
                        });
                        if (!ok) return;
                        setTitle(v.title);
                        setContent(v.content);
                        notify(`Isi versi ${v.versionNumber} dimuat ke editor (belum disimpan).`, 'info');
                      }}
                      className="mt-2 text-[11px] font-medium text-[#1E3A5F] hover:underline"
                    >
                      Muat versi ini ke editor
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Generate Articles Modal */}
      {genOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleGenerateArticles}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Generate Editorial Plan & Draft Artikel
              </h3>
              <button
                type="button"
                onClick={() => setGenOpen(false)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Topik / Instruksi Editorial
              </label>
              <textarea
                rows={3}
                required
                value={genTopic}
                onChange={(e) => setGenTopic(e.target.value)}
                placeholder="Contoh: Susun artikel perjalanan pengembangan software dan studi kasus proyek utama berdasarkan Knowledge Base..."
                className="w-full text-sm border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Konten</label>
                <select
                  value={genType}
                  onChange={(e) => setGenType(e.target.value as ArticleContentType)}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
                >
                  {CONTENT_TYPES.map((ct) => (
                    <option key={ct.value} value={ct.value}>
                      {ct.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jumlah Sudut Pandang (1–5)
                </label>
                <select
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} Artikel Orisinal
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={genWithResearch}
                onChange={(e) => setGenWithResearch(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Jalankan AI Researcher (Google Search Grounding) terlebih dahulu untuk memperkaya
                konteks sumber publik.
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGenOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49]"
              >
                Mulai Penulisan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Submit to Approval Center Modal */}
      {approvalModalOpen && selectedArticle && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitToApprovalCenter}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Ajukan Publikasi ke Approval Center
              </h3>
              <button
                type="button"
                onClick={() => setApprovalModalOpen(false)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs space-y-1">
              <p className="font-semibold text-slate-900">{selectedArticle.title}</p>
              <p className="text-slate-600">
                Versi {selectedArticle.currentVersion} · Label: {selectedArticle.transparencyLabel}
              </p>
              {unverifiedClaimsCount > 0 && (
                <p className="text-amber-800 font-medium pt-1">
                  Perhatian: Terdapat {unverifiedClaimsCount} klaim yang belum terverifikasi pada
                  artikel ini.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Platform Media Tujuan
              </label>
              <select
                required
                value={targetPlatformId}
                onChange={(e) => setTargetPlatformId(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
              >
                {mediaPlatforms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.submissionMethod} · {p.costStatus})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ringkasan Data yang Akan Dibagikan ke Platform Eksternal
              </label>
              <textarea
                rows={2}
                required
                value={sharedDataSummary}
                onChange={(e) => setSharedDataSummary(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApprovalModalOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49]"
              >
                Kirim ke Antrean Approval
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
