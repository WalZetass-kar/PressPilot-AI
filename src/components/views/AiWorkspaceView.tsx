import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FilePlus2,
  Globe,
  Link2,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { onSnapshot, query, where } from 'firebase/firestore';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest, pollTaskUntilDone } from '../../lib/api';
import {
  appendAuditLog,
  createArticleWithVersion,
  createConversationDoc,
  createDocumentDoc,
  createFactDoc,
  createMediaPlatformDoc,
  createMessageDoc,
  deleteConversationDoc,
  deleteMessageDoc,
  workspaceCollectionRef,
} from '../../lib/firestoreStore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { collection } from 'firebase/firestore';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type {
  AgentId,
  ArticleClaim,
  ArticleContentType,
  ChatMessage,
  FactCategory,
  SourceRef,
} from '../../types/presspilot';

interface SuggestedAction {
  type: 'research' | 'generate_article' | 'discover_media' | 'open_approval' | 'none';
  label?: string;
  topic?: string;
  articleCount?: number;
}

const AGENT_OPTIONS: Array<{ id: AgentId; label: string }> = [
  { id: 'ceo', label: 'AI CEO / Orchestrator' },
  { id: 'researcher', label: 'AI Researcher' },
  { id: 'journalist', label: 'AI Journalist' },
  { id: 'editor', label: 'AI Editor' },
  { id: 'fact_checker', label: 'AI Fact Checker' },
  { id: 'media_relations', label: 'AI Media Relations' },
  { id: 'publication_scout', label: 'AI Publication Scout (Gratis & Tanpa Login)' },
  { id: 'seo_specialist', label: 'AI SEO Specialist' },
  { id: 'data_analyst', label: 'AI Data Analyst' },
  { id: 'legal_reviewer', label: 'AI Legal & Policy Reviewer' },
];

export function AiWorkspaceView() {
  const {
    user,
    activeWorkspace,
    activeProfile,
    conversations,
    articles,
    mediaPlatforms,
    chatTargetAgentId,
    setChatTargetAgentId,
    setActiveSection,
    setSelectedArticleId,
    buildWorkspaceContext,
    notify,
    confirmAction,
  } = usePressPilot();

  const [activeConvId, setActiveConvId] = useState<string>('');
  const [convListOpen, setConvListOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [lastSuggestedAction, setLastSuggestedAction] = useState<SuggestedAction | null>(null);
  const [runningTask, setRunningTask] = useState<{
    taskId: string;
    label: string;
    progress: number;
    detail: string;
  } | null>(null);
  const [urlDialogOpen, setUrlDialogOpen] = useState(false);
  const [quickUrl, setQuickUrl] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (conversations.length === 0) {
      if (activeConvId) setActiveConvId('');
      return;
    }
    if (!conversations.some((c) => c.id === activeConvId)) {
      setActiveConvId(conversations[0].id);
    }
  }, [conversations, activeConvId]);

  useEffect(() => {
    if (!user || !user.emailVerified || !activeWorkspace || !activeConvId) {
      setMessages([]);
      return;
    }
    const convExists = conversations.some((c) => c.id === activeConvId);
    if (!convExists) {
      setMessages([]);
      return;
    }
    const path = `workspaces/${activeWorkspace.id}/conversations/${activeConvId}/messages`;
    const q = query(
      collection(db, 'workspaces', activeWorkspace.id, 'conversations', activeConvId, 'messages'),
      where('ownerId', '==', user.uid),
      where('workspaceId', '==', activeWorkspace.id),
      where('conversationId', '==', activeConvId)
    );
    const toMillis = (ts: unknown): number => {
      if (!ts) return Number.MAX_SAFE_INTEGER;
      if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      if (typeof (ts as { seconds?: number }).seconds === 'number') {
        return (ts as { seconds: number }).seconds * 1000;
      }
      return 0;
    };
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatMessage, 'id'>),
          }))
          .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return () => unsub();
  }, [user, activeWorkspace, activeConvId, conversations]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const ensureConversation = async (firstPrompt?: string): Promise<string> => {
    if (activeConvId && conversations.some((c) => c.id === activeConvId)) {
      return activeConvId;
    }
    if (!activeWorkspace) throw new Error('Workspace tidak aktif.');
    const title = firstPrompt
      ? firstPrompt.slice(0, 64)
      : `Sesi ${AGENT_OPTIONS.find((a) => a.id === chatTargetAgentId)?.label || 'AI'}`;
    const id = await createConversationDoc(activeWorkspace.id, {
      profileId: activeProfile?.id || '',
      title,
      agentId: chatTargetAgentId,
    });
    setActiveConvId(id);
    return id;
  };

  const handleNewConversation = async () => {
    if (!activeWorkspace) return;
    const confirmed = await confirmAction({
      title: 'Buat Percakapan Baru?',
      message: `Sesi chat baru akan dibuat dengan target agent ${AGENT_OPTIONS.find((a) => a.id === chatTargetAgentId)?.label || chatTargetAgentId}.`,
      confirmLabel: 'Buat Percakapan',
    });
    if (!confirmed) return;
    const id = await createConversationDoc(activeWorkspace.id, {
      profileId: activeProfile?.id || '',
      title: `Percakapan baru (${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })})`,
      agentId: chatTargetAgentId,
    });
    setActiveConvId(id);
    setLastSuggestedAction(null);
  };

  const handleDeleteConversation = async (convId: string, convTitle: string) => {
    if (!activeWorkspace) return;
    const confirmed = await confirmAction({
      title: 'Hapus Percakapan?',
      message: `Percakapan "${convTitle}" beserta seluruh riwayat pesan di dalamnya akan dihapus permanen.`,
      confirmLabel: 'Hapus Percakapan',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await deleteConversationDoc(activeWorkspace.id, convId);
      if (activeConvId === convId) {
        const remaining = conversations.filter((c) => c.id !== convId);
        setActiveConvId(remaining[0]?.id || '');
        setMessages([]);
        setLastSuggestedAction(null);
      }
      notify('Percakapan berhasil dihapus.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus percakapan.', 'error');
    }
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!activeWorkspace || !activeConvId) return;
    const preview = msg.content.replace(/\s+/g, ' ').trim().slice(0, 90);
    const confirmed = await confirmAction({
      title: 'Hapus Pesan Chat?',
      message: `Pesan "${preview}${msg.content.length > 90 ? '...' : ''}" akan dihapus permanen dari percakapan ini.`,
      confirmLabel: 'Hapus Pesan',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await deleteMessageDoc(activeWorkspace.id, activeConvId, msg.id);
      notify('Pesan dihapus.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus pesan.', 'error');
    }
  };

  const handleSendMessage = async (promptOverride?: string) => {
    const text = (promptOverride ?? inputText).trim();
    if (!text || !activeWorkspace || sending) return;
    const agentLabel = AGENT_OPTIONS.find((a) => a.id === chatTargetAgentId)?.label || chatTargetAgentId;
    const confirmed = await confirmAction({
      title: `Kirim Instruksi ke ${agentLabel}?`,
      message: `"${text.slice(0, 140)}${text.length > 140 ? '...' : ''}"`,
      confirmLabel: 'Kirim Instruksi',
    });
    if (!confirmed) return;

    setSending(true);
    setLastSuggestedAction(null);
    if (!promptOverride) setInputText('');

    try {
      const convId = await ensureConversation(text);
      await createMessageDoc(activeWorkspace.id, convId, {
        role: 'user',
        content: text,
        agentId: chatTargetAgentId,
      });

      const history = messages.slice(-12).map((m) => ({
        role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: m.content,
      }));

      const res = await apiRequest<{
        taskId: string;
        reply: string;
        suggestedAction?: SuggestedAction;
        sources: SourceRef[];
        warnings: string[];
      }>('/chat', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          profileId: activeProfile?.id || '',
          agentId: chatTargetAgentId,
          message: text,
          history,
          context: buildWorkspaceContext(),
        },
      });

      await createMessageDoc(activeWorkspace.id, convId, {
        role: 'assistant',
        content: res.reply,
        agentId: chatTargetAgentId,
        sources: res.sources || [],
        warnings: res.warnings || [],
        taskId: res.taskId || '',
      });

      if (res.suggestedAction && res.suggestedAction.type !== 'none') {
        setLastSuggestedAction(res.suggestedAction);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengirim pesan ke agent.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleQuickUpload = async (file: File) => {
    if (!activeWorkspace || !activeProfile) {
      notify('Buat atau pilih profil terlebih dahulu sebelum mengunggah dokumen.', 'error');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Unggah & Ekstrak Dokumen?',
      message: `File "${file.name}" (${(file.size / 1024).toFixed(1)} KB) akan diproses untuk ekstraksi teks, deteksi PII, dan kandidat fakta ke Knowledge Base ${activeProfile.displayName}.`,
      confirmLabel: 'Unggah & Proses',
    });
    if (!confirmed) return;
    const formData = new FormData();
    formData.append('workspaceId', activeWorkspace.id);
    formData.append('profileId', activeProfile.id);
    formData.append('profileName', activeProfile.displayName);
    formData.append('file', file);

    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/knowledge/upload', {
        method: 'POST',
        formData,
      });
      setRunningTask({
        taskId,
        label: `Ekstraksi dokumen: ${file.name}`,
        progress: 15,
        detail: 'Memproses ekstraksi teks, OCR, & deteksi PII...',
      });

      const { result } = await pollTaskUntilDone<{
        extractedText: string;
        summary: string;
        piiFlags: string[];
        facts: Array<{
          factText: string;
          category: FactCategory;
          sourceReference: string;
          containsSensitivePii: boolean;
        }>;
      }>(activeWorkspace.id, taskId, (t) =>
        setRunningTask({
          taskId,
          label: `Ekstraksi dokumen: ${file.name}`,
          progress: t.progress,
          detail: t.resultSummary || 'Sedang mengekstrak fakta terstruktur...',
        })
      );

      const docId = await createDocumentDoc(activeWorkspace.id, {
        profileId: activeProfile.id,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        sensitivity: result.piiFlags.length > 0 ? 'private' : 'workspace_only',
        status: 'processed',
        extractedText: result.extractedText,
        summary: result.summary,
        sourceUrl: '',
        piiFlags: result.piiFlags,
      });

      for (const f of result.facts) {
        await createFactDoc(activeWorkspace.id, {
          profileId: activeProfile.id,
          documentId: docId,
          factText: f.factText,
          category: f.category,
          sourceReference: f.sourceReference,
          verificationStatus: 'unverified',
          sensitivity: f.containsSensitivePii ? 'private' : 'workspace_only',
        });
      }

      const convId = await ensureConversation(`Unggah dokumen ${file.name}`);
      await createMessageDoc(activeWorkspace.id, convId, {
        role: 'system',
        content: `Dokumen **${file.name}** berhasil diproses ke Personal Knowledge Base (${result.facts.length} kandidat fakta diekstrak, ${result.piiFlags.length} peringatan privasi). Konfirmasi fakta di Knowledge Base sebelum publikasi.`,
        agentId: 'researcher',
        warnings: result.piiFlags,
        taskId,
      });

      notify(`Dokumen ${file.name} berhasil diproses (${result.facts.length} fakta).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengunggah dokumen.', 'error');
    } finally {
      setRunningTask(null);
    }
  };

  const handleQuickUrlIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !quickUrl.trim()) return;
    if (!activeProfile) {
      notify('Buat atau pilih profil subjek di Knowledge Base terlebih dahulu.', 'error');
      return;
    }
    const targetUrl = quickUrl.trim();
    const confirmed = await confirmAction({
      title: 'Ekstrak Tautan Publik ke Knowledge Base?',
      message: `URL "${targetUrl}" akan diambil, diperiksa keamanannya, dan diekstrak menjadi kandidat fakta untuk ${activeProfile.displayName}.`,
      confirmLabel: 'Ekstrak URL',
    });
    if (!confirmed) return;
    setUrlDialogOpen(false);
    setQuickUrl('');

    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/knowledge/url', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          profileId: activeProfile.id,
          profileName: activeProfile.displayName,
          url: targetUrl,
        },
      });
      setRunningTask({
        taskId,
        label: `Ekstraksi URL: ${targetUrl}`,
        progress: 20,
        detail: 'Memeriksa keamanan URL & mengambil konten publik...',
      });

      const { result } = await pollTaskUntilDone<{
        title: string;
        extractedText: string;
        summary: string;
        piiFlags: string[];
        facts: Array<{
          factText: string;
          category: FactCategory;
          sourceReference: string;
          containsSensitivePii: boolean;
        }>;
      }>(activeWorkspace.id, taskId, (t) =>
        setRunningTask({
          taskId,
          label: `Ekstraksi URL: ${targetUrl}`,
          progress: t.progress,
          detail: t.resultSummary || 'Menyusun kandidat fakta...',
        })
      );

      const docId = await createDocumentDoc(activeWorkspace.id, {
        profileId: activeProfile.id,
        fileName: result.title || targetUrl,
        mimeType: 'text/html',
        sizeBytes: result.extractedText.length,
        sensitivity: result.piiFlags.length > 0 ? 'private' : 'workspace_only',
        status: 'processed',
        extractedText: result.extractedText,
        summary: result.summary,
        sourceUrl: targetUrl,
        piiFlags: result.piiFlags,
      });

      for (const f of result.facts) {
        await createFactDoc(activeWorkspace.id, {
          profileId: activeProfile.id,
          documentId: docId,
          factText: f.factText,
          category: f.category,
          sourceReference: f.sourceReference,
          verificationStatus: 'unverified',
          sensitivity: f.containsSensitivePii ? 'private' : 'workspace_only',
        });
      }

      const convId = await ensureConversation(`Tautan ${targetUrl}`);
      await createMessageDoc(activeWorkspace.id, convId, {
        role: 'system',
        content: `Tautan **${result.title}** berhasil diimpor ke Knowledge Base (${result.facts.length} kandidat fakta).`,
        agentId: 'researcher',
        sources: [{ title: result.title, url: targetUrl }],
        warnings: result.piiFlags,
        taskId,
      });
      notify(`URL berhasil diproses (${result.facts.length} fakta).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses URL.', 'error');
    } finally {
      setRunningTask(null);
    }
  };

  const handleRunSuggestedAction = async (action: SuggestedAction) => {
    if (!activeWorkspace) return;
    if (action.type === 'open_approval') {
      setActiveSection('approval_center');
      return;
    }
    if ((action.type === 'research' || action.type === 'generate_article') && !activeProfile) {
      notify('Buat atau pilih profil subjek di Knowledge Base terlebih dahulu.', 'error');
      return;
    }

    const subjectLabel = activeProfile?.displayName || 'Profil Utama';
    const actionConfirmed = await confirmAction({
      title: 'Jalankan Alur Kerja AI?',
      message:
        action.type === 'research'
          ? `AI Researcher akan menyusun Research Brief untuk topik "${action.topic || subjectLabel}".`
          : action.type === 'generate_article'
          ? `AI Journalist akan menulis ${action.articleCount || 1} draft artikel baru ke Article Studio.`
          : `AI Media Relations akan mencari platform media baru sesuai topik "${action.topic || 'umum'}".`,
      confirmLabel: 'Jalankan',
    });
    if (!actionConfirmed) return;

    if (action.type === 'research' && activeProfile) {
      try {
        const { taskId } = await apiRequest<{ taskId: string }>('/research', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            profileId: activeProfile.id,
            topic: action.topic || `Profil dan karya ${activeProfile.displayName}`,
            context: buildWorkspaceContext(),
          },
        });
        setRunningTask({
          taskId,
          label: 'AI Researcher menyusun Research Brief',
          progress: 20,
          detail: 'Menelusuri sumber primer dengan Google Search Grounding...',
        });

        const { result } = await pollTaskUntilDone<{
          researchQuestion: string;
          summary: string;
          sources: Array<{ title: string; url: string; publisher: string; qualityNote: string }>;
          unknowns: string[];
          recommendedAngles: Array<{ title: string; angle: string }>;
        }>(activeWorkspace.id, taskId, (t) =>
          setRunningTask({
            taskId,
            label: 'AI Researcher menyusun Research Brief',
            progress: t.progress,
            detail: t.resultSummary || 'Menyintesis sumber publik...',
          })
        );

        const convId = await ensureConversation();
        const angleList = result.recommendedAngles
          .map((a, i) => `${i + 1}. **${a.title}** — ${a.angle}`)
          .join('\n');
        await createMessageDoc(activeWorkspace.id, convId, {
          role: 'assistant',
          content: `### Research Brief: ${result.researchQuestion}\n\n${result.summary}\n\n**Rekomendasi Sudut Pandang:**\n${angleList || '- Belum ada rekomendasi sudut pandang.'}`,
          agentId: 'researcher',
          sources: result.sources.map((s) => ({
            title: s.title,
            url: s.url,
            publisher: s.publisher,
            note: s.qualityNote,
          })),
          warnings: result.unknowns,
          taskId,
        });
        notify('Research Brief selesai disusun.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Riset gagal dijalankan.', 'error');
      } finally {
        setRunningTask(null);
      }
      return;
    }

    if (action.type === 'generate_article' && activeProfile) {
      const count = action.articleCount || 1;
      try {
        const { taskId } = await apiRequest<{ taskId: string }>('/articles/generate', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            profileId: activeProfile.id,
            instruction: action.topic || `Susun artikel faktual untuk ${activeProfile.displayName}`,
            contentType: 'contributor' as ArticleContentType,
            count,
            existingTitles: articles.map((a) => a.title),
            context: buildWorkspaceContext(),
          },
        });
        setRunningTask({
          taskId,
          label: `AI Journalist menulis ${count} artikel`,
          progress: 20,
          detail: 'Menyusun Editorial Plan & draft orisinal berbasis Knowledge Base...',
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
          setRunningTask({
            taskId,
            label: `AI Journalist menulis ${count} artikel`,
            progress: t.progress,
            detail: t.resultSummary || 'Menyusun draft...',
          })
        );

        let firstArtId = '';
        for (const draft of result.articles) {
          const artId = await createArticleWithVersion(activeWorkspace.id, {
            profileId: activeProfile.id,
            title: draft.title,
            subtitle: draft.subtitle,
            slug: draft.slug,
            contentType: draft.contentType,
            language: activeWorkspace.language,
            transparencyLabel: draft.transparencyLabel,
            summary: draft.summary,
            content: draft.content,
            seoTitle: draft.seoTitle,
            metaDescription: draft.metaDescription,
            tags: draft.tags,
            versionHash: draft.versionHash,
            sources: draft.sources,
            claims: draft.claims,
            originalityNote: draft.originalityNote,
            changeNote: 'Draft awal dibuat melalui AI Workspace',
          });
          if (!firstArtId) firstArtId = artId;
        }

        await appendAuditLog(activeWorkspace.id, {
          actorType: 'agent',
          actorId: 'journalist',
          action: 'article.generated',
          targetType: 'article',
          targetId: firstArtId || 'batch',
          summary: `${result.articles.length} draft artikel dibuat. Belum diterbitkan — menunggu review & Approval Center.`,
        });

        const convId = await ensureConversation();
        await createMessageDoc(activeWorkspace.id, convId, {
          role: 'assistant',
          content: `**${result.articles.length} draft artikel** selesai disimpan ke Article Studio:\n${result.articles
            .map((a, i) => `${i + 1}. **${a.title}** (${a.transparencyLabel})`)
            .join('\n')}\n\nSilakan tinjau, jalankan Fact Checker, lalu ajukan ke Approval Center sebelum publikasi.`,
          agentId: 'journalist',
          taskId,
        });

        if (firstArtId) {
          setSelectedArticleId(firstArtId);
        }
        notify(`${result.articles.length} draft artikel disimpan di Article Studio.`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gagal membuat draft artikel.', 'error');
      } finally {
        setRunningTask(null);
      }
      return;
    }

    if (action.type === 'discover_media') {
      const topicText =
        action.topic || 'Platform publikasi konten baru gratis dan tanpa login Indonesia dan global';
      const isScout =
        chatTargetAgentId === 'publication_scout' ||
        /(gratis|free|tanpa login|no.?login|tanpa daftar|anonim)/i.test(topicText);
      const discoveryAgent: 'media_relations' | 'publication_scout' = isScout
        ? 'publication_scout'
        : 'media_relations';
      const runningLabel = isScout
        ? 'AI Publication Scout mencari tempat publikasi gratis & tanpa login'
        : 'AI Media Relations mencari platform media';

      try {
        const { taskId } = await apiRequest<{ taskId: string }>('/media/discover', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            query: topicText,
            freeOnly: isScout,
            preferNoLogin: isScout,
            assignedAgentId: discoveryAgent,
          },
        });
        setRunningTask({
          taskId,
          label: runningLabel,
          progress: 20,
          detail: isScout
            ? 'Memverifikasi platform gratis & syarat login/tanpa login...'
            : 'Memverifikasi pedoman kontributor & status API resmi...',
        });

        const { result } = await pollTaskUntilDone<{
          platforms: Array<{
            name: string;
            domain: string;
            country: string;
            language: string;
            category: string;
            platformType: 'self_hosted_blog' | 'community' | 'news_media' | 'journal' | 'press_release';
            submissionMethod:
              | 'official_api'
              | 'official_integration'
              | 'allowed_browser_automation'
              | 'editorial_submission'
              | 'email_submission'
              | 'manual_only'
              | 'unsupported'
              | 'unknown';
            costStatus: 'free_verified' | 'paid' | 'freemium' | 'unknown';
            accountRequired: boolean;
            contentPolicy: string;
            policyUrl: string;
            officialApi: boolean;
            autoPublishSupported: boolean;
            editorialApprovalRequired: boolean;
            maxLength: number;
            verificationStatus: 'verified' | 'needs_verification' | 'policy_restricted';
            notes: string;
          }>;
          sources: SourceRef[];
        }>(activeWorkspace.id, taskId, (t) =>
          setRunningTask({
            taskId,
            label: runningLabel,
            progress: t.progress,
            detail: t.resultSummary || 'Mengklasifikasi metode pengiriman...',
          })
        );

        const today = new Date().toISOString().slice(0, 10);
        let added = 0;
        for (const p of result.platforms) {
          if (mediaPlatforms.some((existing) => existing.domain.toLowerCase() === p.domain.toLowerCase())) {
            continue;
          }
          await createMediaPlatformDoc(activeWorkspace.id, { ...p, verifiedAt: today });
          added++;
        }

        const convId = await ensureConversation();
        await createMessageDoc(activeWorkspace.id, convId, {
          role: 'assistant',
          content: `Ditemukan **${result.platforms.length} platform publikasi** (${added} baru ditambahkan ke direktori Media Discovery):\n${result.platforms
            .map(
              (p) =>
                `- **${p.name}** (${p.domain}) — Biaya: ${p.costStatus}, Login: ${
                  p.accountRequired ? 'Perlu Akun' : 'Tanpa Login'
                }, Metode: ${p.submissionMethod}`
            )
            .join('\n')}`,
          agentId: discoveryAgent,
          sources: result.sources,
          taskId,
        });
        notify(`${added} platform baru ditambahkan ke Media Discovery.`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gagal menjalankan Media Discovery.', 'error');
      } finally {
        setRunningTask(null);
      }
    }
  };

  const handleCancelRunningTask = async () => {
    if (!activeWorkspace || !runningTask) return;
    const confirmed = await confirmAction({
      title: 'Batalkan Tugas Berjalan?',
      message: `Tugas "${runningTask.label}" saat ini berada di progres ${runningTask.progress}%. Permintaan pembatalan akan dikirim ke server.`,
      confirmLabel: 'Ya, Batalkan',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await apiRequest(`/tasks/${encodeURIComponent(runningTask.taskId)}/cancel`, {
        method: 'POST',
        body: { workspaceId: activeWorkspace.id },
      });
      notify('Permintaan pembatalan tugas dikirim.', 'info');
    } catch {
      // ignore
    }
  };

  // Prevent unused import lint
  void workspaceCollectionRef;

  return (
    <div className="relative w-full max-w-7xl mx-auto flex-1 min-h-0 h-full bg-white border border-slate-200 rounded-md flex overflow-hidden">
      {/* Mobile Backdrop when conversation list is open */}
      {convListOpen && (
        <div
          className="md:hidden fixed inset-0 z-20 bg-slate-900/30"
          onClick={() => setConvListOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Left Conversation Sidebar */}
      {convListOpen && (
        <aside className="absolute md:static inset-y-0 left-0 z-30 md:z-auto w-64 border-r border-slate-200 flex flex-col bg-[#F8F9FA] min-h-0 shrink-0 shadow-lg md:shadow-none">
          <div className="p-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Percakapan
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-white border border-slate-300 rounded text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Baru
              </button>
              <button
                type="button"
                onClick={() => setConvListOpen(false)}
                className="md:hidden p-1 text-slate-500 hover:text-slate-800 rounded hover:bg-slate-200/60"
                title="Tutup daftar percakapan"
                aria-label="Tutup daftar percakapan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200">
            {conversations.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center transition-colors ${
                  c.id === activeConvId
                    ? 'bg-white text-slate-900'
                    : 'text-slate-600 hover:bg-white/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveConvId(c.id);
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      setConvListOpen(false);
                    }
                  }}
                  className={`flex-1 min-w-0 text-left px-3.5 py-3 ${
                    c.id === activeConvId ? 'font-medium' : ''
                  }`}
                >
                  <p className="text-sm truncate">{c.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {AGENT_OPTIONS.find((a) => a.id === c.agentId)?.label || c.agentId}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteConversation(c.id, c.title)}
                  className="mr-2 p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                  title="Hapus percakapan"
                  aria-label={`Hapus percakapan ${c.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {conversations.length === 0 && (
              <div className="p-4 text-xs text-slate-500">
                Belum ada riwayat percakapan. Ketik instruksi di panel kanan untuk memulai.
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Main Chat Panel */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Top Control Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setConvListOpen((v) => !v)}
              className="p-1.5 rounded border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 shrink-0"
              title={convListOpen ? 'Tutup daftar percakapan' : 'Buka daftar percakapan'}
              aria-label={convListOpen ? 'Tutup daftar percakapan' : 'Buka daftar percakapan'}
            >
              {convListOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {activeConversation?.title || 'AI Editorial Workspace'}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {activeProfile?.displayName || 'Belum dipilih'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeConversation && (
              <button
                type="button"
                onClick={() => void handleDeleteConversation(activeConversation.id, activeConversation.title)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded hover:bg-rose-50 whitespace-nowrap shrink-0"
                title="Hapus percakapan aktif"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Hapus Chat</span>
              </button>
            )}
            <label htmlFor="agent-select" className="text-xs text-slate-500 sr-only">
              Pilih Agent
            </label>
            <select
              id="agent-select"
              value={chatTargetAgentId}
              onChange={(e) => setChatTargetAgentId(e.target.value as AgentId)}
              className="text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded px-2.5 py-1.5"
            >
              {AGENT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
              title="Unggah PDF, DOCX, TXT, MD, JPG, PNG"
            >
              <Paperclip className="w-3.5 h-3.5" />
              Dokumen
            </button>
            <button
              type="button"
              onClick={() => setUrlDialogOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              URL
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleQuickUpload(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Inline URL Attachment Bar */}
        {urlDialogOpen && (
          <form
            onSubmit={handleQuickUrlIngest}
            className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0"
          >
            <Globe className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              type="url"
              required
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="Tempel URL publik (portofolio, GitHub, artikel blog, profil resmi)..."
              className="flex-1 text-sm bg-white border border-slate-300 rounded px-3 py-1.5 focus:outline-none focus:border-[#1E3A5F]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
            >
              Ekstrak ke Knowledge Base
            </button>
            <button
              type="button"
              onClick={() => setUrlDialogOpen(false)}
              className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-900"
            >
              Tutup
            </button>
          </form>
        )}

        {/* Active Background Task Progress Strip */}
        {runningTask && (
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#1E3A5F] shrink-0" />
                <p className="text-xs font-semibold text-slate-900 truncate">{runningTask.label}</p>
                <span className="text-xs font-mono text-slate-600 tabular-nums">
                  {runningTask.progress}%
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5 truncate">{runningTask.detail}</p>
              <div className="mt-1.5 h-1.5 w-full bg-slate-200 rounded overflow-hidden">
                <div
                  className="h-full bg-[#1E3A5F] transition-all"
                  style={{ width: `${Math.min(100, Math.max(5, runningTask.progress))}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelRunningTask}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 bg-white rounded hover:bg-rose-50 whitespace-nowrap shrink-0"
            >
              <XCircle className="w-3.5 h-3.5" />
              Batalkan
            </button>
          </div>
        )}

        {/* Message Stream */}
        <div
          className={`flex-1 min-h-0 px-5 ${
            messages.length === 0
              ? 'overflow-hidden flex items-center justify-center'
              : 'overflow-y-auto py-4 space-y-4'
          }`}
        >
          {messages.length === 0 ? (
            <div className="max-w-md text-center space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900">
                AI Editorial Workspace
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Pilih agent di kanan atas lalu tulis instruksi Anda di bawah untuk memulai percakapan.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`group flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-1">
                    <span>
                      {isUser
                        ? 'Anda'
                        : AGENT_OPTIONS.find((a) => a.id === msg.agentId)?.label || msg.agentId}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMessage(msg)}
                      className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      title="Hapus pesan"
                      aria-label="Hapus pesan"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div
                    className={`max-w-3xl rounded-md px-4 py-3 border ${
                      isUser
                        ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                        : 'bg-[#F8F9FA] text-slate-800 border-slate-200'
                    }`}
                  >
                    {isUser ? (
                      <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    ) : (
                      <MarkdownRenderer content={msg.content} />
                    )}

                    {/* Sources */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Sumber Terverifikasi
                        </p>
                        {msg.sources.map((s, idx) => (
                          <div key={idx} className="text-xs text-slate-700 flex items-center gap-1.5">
                            <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                            {s.url ? (
                              <a
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#1E3A5F] hover:underline truncate"
                              >
                                {s.title || s.url}
                              </a>
                            ) : (
                              <span>{s.title}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Warnings */}
                    {msg.warnings && msg.warnings.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-amber-200 bg-amber-50/70 -mx-4 -mb-3 px-4 py-2.5 rounded-b-md">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 mt-0.5 shrink-0" />
                          <div className="space-y-1 text-xs text-amber-900">
                            {msg.warnings.map((w, idx) => (
                              <p key={idx}>{w}</p>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#1E3A5F]" />
              <span>Agent sedang menyusun respons berdasarkan konteks Knowledge Base...</span>
            </div>
          )}

          {/* Contextual Workflow Action Bar */}
          {lastSuggestedAction && lastSuggestedAction.type !== 'none' && !runningTask && (
            <div className="max-w-3xl bg-white border border-slate-300 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold text-slate-900">
                Tindakan Alur Kerja Tersedia
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunSuggestedAction(lastSuggestedAction)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
                >
                  {lastSuggestedAction.type === 'open_approval' ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <FilePlus2 className="w-3.5 h-3.5" />
                  )}
                  {lastSuggestedAction.label || 'Jalankan Tugas'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('article_studio')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Buka Studio
                </button>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendMessage();
          }}
          className="p-3.5 sm:p-4 border-t border-slate-200 bg-white shrink-0"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder="Tulis instruksi editorial, riset, artikel, atau media... (Enter untuk kirim)"
              className="flex-1 resize-none text-sm bg-[#F8F9FA] border border-slate-300 rounded-md px-3.5 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-[#1E3A5F] text-white rounded-md hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              Kirim
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
