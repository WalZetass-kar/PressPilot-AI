import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  Edit3,
  FileText,
  Globe,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest, pollTaskUntilDone } from '../../lib/api';
import {
  appendAuditLog,
  createDocumentDoc,
  createFactDoc,
  createProfileDoc,
  deleteDocumentDoc,
  deleteFactDoc,
  deleteProfileDoc,
  updateDocumentDoc,
  updateFactDoc,
  updateProfileDoc,
} from '../../lib/firestoreStore';
import type {
  FactCategory,
  KnowledgeDocument,
  ProfileVisibility,
  SensitivityLevel,
  VerificationStatus,
} from '../../types/presspilot';

const FACT_CATEGORIES: Array<{ value: FactCategory; label: string }> = [
  { value: 'identity', label: 'Identitas' },
  { value: 'education', label: 'Pendidikan' },
  { value: 'experience', label: 'Pengalaman' },
  { value: 'organization', label: 'Organisasi' },
  { value: 'project', label: 'Proyek' },
  { value: 'skill', label: 'Keahlian' },
  { value: 'achievement', label: 'Prestasi' },
  { value: 'story', label: 'Cerita / Perjalanan' },
  { value: 'portfolio', label: 'Portofolio' },
];

const SENSITIVITY_LABELS: Record<SensitivityLevel, string> = {
  private: 'Privat (Dilarang untuk publikasi)',
  workspace_only: 'Workspace Only (Referensi internal)',
  approved_for_publication: 'Disetujui untuk Publikasi',
};

const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: 'Terverifikasi',
  user_confirmed: 'Dikonfirmasi Pengguna',
  unverified: 'Belum Diverifikasi',
  conflicting: 'Konflik Fakta',
  rejected: 'Ditolak',
};

export function KnowledgeBaseView() {
  const {
    user,
    activeWorkspace,
    profiles,
    activeProfile,
    setActiveProfileId,
    documents,
    facts,
    notify,
    confirmAction,
  } = usePressPilot();

  const [tab, setTab] = useState<'documents' | 'facts'>('documents');
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [selectedDoc, setSelectedDoc] = useState<KnowledgeDocument | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Fact filters & manual fact form
  const [factCategoryFilter, setFactCategoryFilter] = useState<string>('all');
  const [factStatusFilter, setFactStatusFilter] = useState<string>('all');
  const [showAddFact, setShowAddFact] = useState(false);
  const [newFactText, setNewFactText] = useState('');
  const [newFactCat, setNewFactCat] = useState<FactCategory>('experience');
  const [newFactSource, setNewFactSource] = useState('Input langsung pengguna');
  const [newFactSensitivity, setNewFactSensitivity] = useState<SensitivityLevel>('approved_for_publication');

  // Profile Modal
  const [profileModalMode, setProfileModalMode] = useState<'create' | 'edit' | null>(null);
  const [profName, setProfName] = useState('');
  const [profHeadline, setProfHeadline] = useState('');
  const [profBio, setProfBio] = useState('');
  const [profVisibility, setProfVisibility] = useState<ProfileVisibility>('workspace_only');
  const [profWebsite, setProfWebsite] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const profileDocs = useMemo(
    () => documents.filter((d) => !activeProfile || d.profileId === activeProfile.id),
    [documents, activeProfile]
  );

  const profileFacts = useMemo(() => {
    return facts.filter((f) => {
      if (activeProfile && f.profileId !== activeProfile.id) return false;
      if (factCategoryFilter !== 'all' && f.category !== factCategoryFilter) return false;
      if (factStatusFilter !== 'all' && f.verificationStatus !== factStatusFilter) return false;
      return true;
    });
  }, [facts, activeProfile, factCategoryFilter, factStatusFilter]);

  const openProfileModal = (mode: 'create' | 'edit') => {
    setProfileModalMode(mode);
    if (mode === 'edit' && activeProfile) {
      setProfName(activeProfile.displayName);
      setProfHeadline(activeProfile.headline);
      setProfBio(activeProfile.bio);
      setProfVisibility(activeProfile.visibility);
      setProfWebsite(activeProfile.websiteUrl);
    } else {
      setProfName('');
      setProfHeadline('');
      setProfBio('');
      setProfVisibility('workspace_only');
      setProfWebsite('');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !profName.trim()) return;
    const confirmed = await confirmAction({
      title: profileModalMode === 'edit' ? 'Simpan Perubahan Profil?' : 'Buat Profil Subjek Baru?',
      message:
        profileModalMode === 'edit'
          ? `Perubahan pada profil "${profName.trim()}" akan disimpan ke Knowledge Base.`
          : `Profil subjek baru "${profName.trim()}" akan dibuat di workspace ini.`,
      confirmLabel: 'Simpan Profil',
    });
    if (!confirmed) return;
    try {
      if (profileModalMode === 'edit' && activeProfile) {
        await updateProfileDoc(activeWorkspace.id, activeProfile.id, {
          displayName: profName,
          headline: profHeadline,
          bio: profBio,
          visibility: profVisibility,
          websiteUrl: profWebsite,
        });
        notify('Profil subjek diperbarui.', 'success');
      } else {
        const id = await createProfileDoc(activeWorkspace.id, {
          displayName: profName,
          headline: profHeadline,
          bio: profBio,
          visibility: profVisibility,
          websiteUrl: profWebsite,
        });
        setActiveProfileId(id);
        notify(`Profil "${profName}" berhasil dibuat.`, 'success');
      }
      setProfileModalMode(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan profil.', 'error');
    }
  };

  const handleDeleteActiveProfile = async () => {
    if (!activeWorkspace || !activeProfile) return;
    const confirmed = await confirmAction({
      title: 'Hapus Profil Subjek?',
      message: `Profil "${activeProfile.displayName}" akan dihapus dari workspace. Dokumen dan fakta yang terkait tetap tersimpan di database.`,
      confirmLabel: 'Hapus Profil',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const deletedName = activeProfile.displayName;
      const deletedId = activeProfile.id;
      await deleteProfileDoc(activeWorkspace.id, deletedId);
      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'profile.deleted',
        targetType: 'profile',
        targetId: deletedId,
        summary: `Profil subjek "${deletedName}" dihapus.`,
      });
      notify(`Profil "${deletedName}" dihapus.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus profil.', 'error');
    }
  };

  const handleUploadFile = async (file: File) => {
    if (!activeWorkspace || !activeProfile) {
      notify('Pilih atau buat profil subjek terlebih dahulu.', 'error');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Unggah & Ekstrak Dokumen?',
      message: `Dokumen "${file.name}" (${(file.size / 1024).toFixed(1)} KB) akan diunggah untuk OCR/ekstraksi teks, deteksi PII, dan ekstraksi fakta ke profil "${activeProfile.displayName}".`,
      confirmLabel: 'Unggah & Ekstrak',
    });
    if (!confirmed) return;
    setUploading(true);
    setUploadStatus(`Mengunggah ${file.name}...`);
    try {
      const formData = new FormData();
      formData.append('workspaceId', activeWorkspace.id);
      formData.append('profileId', activeProfile.id);
      formData.append('profileName', activeProfile.displayName);
      formData.append('file', file);

      const { taskId } = await apiRequest<{ taskId: string }>('/knowledge/upload', {
        method: 'POST',
        formData,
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
        setUploadStatus(`${t.progress}% — ${t.resultSummary || 'Mengekstrak teks & PII...'}`)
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

      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'document.uploaded',
        targetType: 'document',
        targetId: docId,
        summary: `Dokumen "${file.name}" diunggah untuk ${activeProfile.displayName} (${result.facts.length} kandidat fakta, ${result.piiFlags.length} peringatan PII).`,
      });

      notify(`Berhasil mengekstrak ${result.facts.length} fakta dari ${file.name}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memproses dokumen.', 'error');
    } finally {
      setUploading(false);
      setUploadStatus('');
    }
  };

  const handleIngestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !activeProfile || !urlInput.trim()) return;
    const confirmed = await confirmAction({
      title: 'Impor & Ekstrak Tautan Publik?',
      message: `URL "${urlInput.trim()}" akan diambil dan diekstrak menjadi dokumen sumber serta kandidat fakta untuk "${activeProfile.displayName}".`,
      confirmLabel: 'Ekstrak URL',
    });
    if (!confirmed) return;
    setUploading(true);
    setUploadStatus(`Memverifikasi dan mengambil ${urlInput.trim()}...`);
    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/knowledge/url', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          profileId: activeProfile.id,
          profileName: activeProfile.displayName,
          url: urlInput.trim(),
        },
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
        setUploadStatus(`${t.progress}% — ${t.resultSummary || 'Mengekstrak fakta...'}`)
      );

      const docId = await createDocumentDoc(activeWorkspace.id, {
        profileId: activeProfile.id,
        fileName: result.title || urlInput.trim(),
        mimeType: 'text/html',
        sizeBytes: result.extractedText.length,
        sensitivity: result.piiFlags.length > 0 ? 'private' : 'workspace_only',
        status: 'processed',
        extractedText: result.extractedText,
        summary: result.summary,
        sourceUrl: urlInput.trim(),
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

      setUrlInput('');
      notify(`URL "${result.title}" berhasil ditambahkan (${result.facts.length} fakta).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengambil URL.', 'error');
    } finally {
      setUploading(false);
      setUploadStatus('');
    }
  };

  const handleAddManualFact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !activeProfile || !newFactText.trim()) return;
    const confirmed = await confirmAction({
      title: 'Simpan Fakta Manual?',
      message: `Fakta ini akan disimpan sebagai "Dikonfirmasi Pengguna" (${SENSITIVITY_LABELS[newFactSensitivity]}) untuk profil "${activeProfile.displayName}".`,
      confirmLabel: 'Simpan Fakta',
      tone: newFactSensitivity === 'approved_for_publication' ? 'warning' : 'primary',
    });
    if (!confirmed) return;
    try {
      await createFactDoc(activeWorkspace.id, {
        profileId: activeProfile.id,
        documentId: '',
        factText: newFactText.trim(),
        category: newFactCat,
        sourceReference: newFactSource.trim() || 'Konfirmasi langsung pengguna',
        verificationStatus: 'user_confirmed',
        sensitivity: newFactSensitivity,
      });
      setNewFactText('');
      setShowAddFact(false);
      notify('Fakta terkonfirmasi ditambahkan ke Knowledge Base.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menambah fakta.', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Profile Selector & Header */}
      <div className="bg-white border border-slate-200 rounded-md p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Personal Knowledge Base · Multi-Profil Subjek
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            {profiles.length > 0 ? (
              <select
                value={activeProfile?.id || ''}
                onChange={(e) => setActiveProfileId(e.target.value)}
                className="text-base font-semibold text-slate-900 bg-white border border-slate-300 rounded px-3 py-1.5"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                Belum ada profil subjek — klik Profil Baru untuk memulai
              </span>
            )}
            <button
              type="button"
              onClick={() => openProfileModal('edit')}
              disabled={!activeProfile}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Profil
            </button>
            <button
              type="button"
              onClick={() => openProfileModal('create')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A5F] border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Profil Baru
            </button>
            {activeProfile && (
              <button
                type="button"
                onClick={() => void handleDeleteActiveProfile()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded hover:bg-rose-50 whitespace-nowrap shrink-0"
                title="Hapus Profil Aktif"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus
              </button>
            )}
          </div>
          {activeProfile && (
            <p className="mt-2 text-sm text-slate-600">
              {activeProfile.headline} · Visibilitas: {activeProfile.visibility}
            </p>
          )}
        </div>

        <div className="flex items-center gap-6 text-right shrink-0">
          <div>
            <p className="text-xs text-slate-500">Dokumen</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums">{profileDocs.length}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Fakta Terkonfirmasi</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums">
              {
                facts.filter(
                  (f) =>
                    (!activeProfile || f.profileId === activeProfile.id) &&
                    (f.verificationStatus === 'verified' ||
                      f.verificationStatus === 'user_confirmed')
                ).length
              }{' '}
              <span className="text-sm font-normal text-slate-400">
                / {facts.filter((f) => !activeProfile || f.profileId === activeProfile.id).length}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Ingestion Bar: File Upload + Public URL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleUploadFile(f);
          }}
          className="lg:col-span-6 bg-white border border-dashed border-slate-300 rounded-md p-5 flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">Unggah Dokumen / Foto</p>
            <p className="text-xs text-slate-500 mt-0.5">
              PDF, DOCX, TXT, MD, JPG, PNG (maks. 25 MB) · Deteksi PII otomatis
            </p>
          </div>
          <button
            type="button"
            disabled={uploading || !activeProfile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Pilih File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,.jpg,.jpeg,.png"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadFile(f);
              e.target.value = '';
            }}
          />
        </div>

        <form
          onSubmit={handleIngestUrl}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-2.5"
        >
          <div>
            <p className="text-sm font-semibold text-slate-900">Impor Tautan Publik</p>
            <p className="text-xs text-slate-500 mt-0.5">Website pribadi, GitHub, atau portofolio (SSRF-guarded)</p>
          </div>
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="url"
              required
              disabled={!activeProfile}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={
                activeProfile
                  ? 'https://github.com/username atau https://portofolio.dev'
                  : 'Buat profil subjek dahulu untuk mengimpor URL'
              }
              className="flex-1 text-sm border border-slate-300 rounded px-3 py-1.5 focus:outline-none focus:border-[#1E3A5F] disabled:bg-slate-100"
            />
            <button
              type="submit"
              disabled={uploading || !activeProfile || !urlInput.trim()}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Ekstrak URL
            </button>
          </div>
        </form>
      </div>

      {uploading && (
        <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex items-center gap-2.5 text-xs text-slate-700">
          <Loader2 className="w-4 h-4 animate-spin text-[#1E3A5F]" />
          <span>{uploadStatus || 'Memproses sumber dokumen...'}</span>
        </div>
      )}

      {/* Tabs: Documents vs Structured Facts */}
      <div className="bg-white border border-slate-200 rounded-md">
        <div className="px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setTab('documents')}
              className={`py-3.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === 'documents'
                  ? 'border-[#1E3A5F] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              Dokumen Sumber ({profileDocs.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('facts')}
              className={`py-3.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === 'facts'
                  ? 'border-[#1E3A5F] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              Fakta Terstruktur & Verifikasi (
              {facts.filter((f) => !activeProfile || f.profileId === activeProfile.id).length})
            </button>
          </div>

          {tab === 'facts' && (
            <div className="flex flex-wrap items-center gap-2 py-2">
              <select
                value={factCategoryFilter}
                onChange={(e) => setFactCategoryFilter(e.target.value)}
                className="text-xs border border-slate-300 rounded px-2 py-1 text-slate-700 bg-white"
              >
                <option value="all">Semua Kategori</option>
                {FACT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                value={factStatusFilter}
                onChange={(e) => setFactStatusFilter(e.target.value)}
                className="text-xs border border-slate-300 rounded px-2 py-1 text-slate-700 bg-white"
              >
                <option value="all">Semua Status</option>
                {Object.entries(VERIFICATION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!activeProfile}
                onClick={() => setShowAddFact((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Fakta Manual
              </button>
            </div>
          )}
        </div>

        {/* Add Manual Fact Form */}
        {tab === 'facts' && showAddFact && (
          <form
            onSubmit={handleAddManualFact}
            className="p-5 bg-slate-50 border-b border-slate-200 space-y-3"
          >
            <p className="text-xs font-semibold text-slate-900">
              Tambahkan Fakta Terkonfirmasi untuk {activeProfile?.displayName}
            </p>
            <textarea
              rows={2}
              required
              value={newFactText}
              onChange={(e) => setNewFactText(e.target.value)}
              placeholder="Contoh: Mengembangkan aplikasi manajemen data berbasis TypeScript sejak 2024."
              className="w-full text-sm bg-white border border-slate-300 rounded px-3 py-2 focus:outline-none focus:border-[#1E3A5F]"
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={newFactCat}
                onChange={(e) => setNewFactCat(e.target.value as FactCategory)}
                className="text-xs bg-white border border-slate-300 rounded px-2.5 py-2"
              >
                {FACT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    Kategori: {c.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newFactSource}
                onChange={(e) => setNewFactSource(e.target.value)}
                placeholder="Referensi sumber..."
                className="text-xs bg-white border border-slate-300 rounded px-2.5 py-2"
              />
              <select
                value={newFactSensitivity}
                onChange={(e) => setNewFactSensitivity(e.target.value as SensitivityLevel)}
                className="text-xs bg-white border border-slate-300 rounded px-2.5 py-2"
              >
                {Object.entries(SENSITIVITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49]"
              >
                Simpan Fakta
              </button>
              <button
                type="button"
                onClick={() => setShowAddFact(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
              >
                Batal
              </button>
            </div>
          </form>
        )}

        {/* Tab Body */}
        {tab === 'documents' ? (
          profileDocs.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-5 h-5 text-slate-400 mx-auto" />
              <p className="mt-2 text-sm font-medium text-slate-800">Belum ada dokumen</p>
              <p className="mt-1 text-xs text-slate-500">
                Unggah CV, catatan, atau URL untuk mengekstrak fakta terstruktur.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {profileDocs.map((d) => (
                <div
                  key={d.id}
                  className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 truncate">{d.fileName}</p>
                      {d.piiFlags && d.piiFlags.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          {d.piiFlags.length} peringatan PII
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {d.mimeType} · {(d.sizeBytes / 1024).toFixed(1)} KB · Status: {d.status} ·{' '}
                      {SENSITIVITY_LABELS[d.sensitivity]}
                    </p>
                    {d.summary && (
                      <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">{d.summary}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={d.sensitivity}
                      onChange={async (e) => {
                        if (!activeWorkspace) return;
                        const nextVal = e.target.value as SensitivityLevel;
                        if (nextVal === d.sensitivity) return;
                        const ok = await confirmAction({
                          title: 'Ubah Sensitivitas Dokumen?',
                          message: `Sensitivitas dokumen "${d.fileName}" akan diubah menjadi "${SENSITIVITY_LABELS[nextVal]}".`,
                          confirmLabel: 'Ubah Sensitivitas',
                          tone: nextVal === 'approved_for_publication' ? 'warning' : 'primary',
                        });
                        if (!ok) return;
                        await updateDocumentDoc(activeWorkspace.id, d.id, {
                          sensitivity: nextVal,
                        });
                        notify('Sensitivitas dokumen diperbarui.', 'success');
                      }}
                      className="text-xs border border-slate-300 rounded px-2 py-1 bg-white text-slate-700"
                    >
                      <option value="private">Privat</option>
                      <option value="workspace_only">Workspace Only</option>
                      <option value="approved_for_publication">Boleh untuk Publikasi</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDoc(d);
                        setRenameValue(d.fileName);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-white whitespace-nowrap shrink-0"
                    >
                      Pratinjau
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeWorkspace) return;
                        const next = d.status === 'archived' ? 'processed' : 'archived';
                        const ok = await confirmAction({
                          title: next === 'archived' ? 'Arsipkan Dokumen?' : 'Aktifkan Dokumen?',
                          message:
                            next === 'archived'
                              ? `Dokumen "${d.fileName}" akan diarsipkan dan tidak disertakan dalam konteks penulisan.`
                              : `Dokumen "${d.fileName}" akan diaktifkan kembali sebagai referensi aktif.`,
                          confirmLabel: next === 'archived' ? 'Arsipkan' : 'Aktifkan',
                          tone: 'warning',
                        });
                        if (!ok) return;
                        await updateDocumentDoc(activeWorkspace.id, d.id, { status: next });
                        notify(next === 'archived' ? 'Dokumen diarsipkan.' : 'Dokumen diaktifkan.', 'info');
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-800 border border-slate-200 rounded"
                      title="Arsipkan / Aktifkan"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeWorkspace) return;
                        const ok = await confirmAction({
                          title: 'Hapus Dokumen Permanen?',
                          message: `Dokumen "${d.fileName}" akan dihapus dari Knowledge Base. Tindakan ini tidak dapat dibatalkan.`,
                          confirmLabel: 'Hapus Dokumen',
                          tone: 'danger',
                        });
                        if (!ok) return;
                        await deleteDocumentDoc(activeWorkspace.id, d.id);
                        notify('Dokumen dihapus.', 'info');
                      }}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 border border-slate-200 rounded"
                      title="Hapus Dokumen"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : profileFacts.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-600">
              Belum ada fakta yang cocok dengan filter saat ini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {profileFacts.map((f) => (
              <div
                key={f.id}
                className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-900 leading-relaxed">{f.factText}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Kategori: {FACT_CATEGORIES.find((c) => c.value === f.category)?.label || f.category}{' '}
                    · Sumber: {f.sourceReference || 'Tanpa referensi'} · Status:{' '}
                    <span
                      className={
                        f.verificationStatus === 'verified' || f.verificationStatus === 'user_confirmed'
                          ? 'font-medium text-emerald-700'
                          : f.verificationStatus === 'conflicting' || f.verificationStatus === 'rejected'
                          ? 'font-medium text-rose-700'
                          : 'font-medium text-amber-700'
                      }
                    >
                      {VERIFICATION_LABELS[f.verificationStatus]}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {f.verificationStatus !== 'user_confirmed' && f.verificationStatus !== 'verified' && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeWorkspace) return;
                        const ok = await confirmAction({
                          title: 'Konfirmasi Fakta untuk Publikasi?',
                          message: `Fakta "${f.factText.slice(0, 120)}${f.factText.length > 120 ? '...' : ''}" akan ditandai Dikonfirmasi Pengguna dan boleh dirujuk untuk publikasi.`,
                          confirmLabel: 'Konfirmasi Fakta',
                        });
                        if (!ok) return;
                        await updateFactDoc(activeWorkspace.id, f.id, {
                          verificationStatus: 'user_confirmed',
                          sensitivity: 'approved_for_publication',
                        });
                        notify('Fakta dikonfirmasi untuk rujukan publikasi.', 'success');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3 h-3" />
                      Konfirmasi
                    </button>
                  )}

                  <select
                    value={f.verificationStatus}
                    onChange={async (e) => {
                      if (!activeWorkspace) return;
                      const nextStatus = e.target.value as VerificationStatus;
                      if (nextStatus === f.verificationStatus) return;
                      const ok = await confirmAction({
                        title: 'Ubah Status Verifikasi Fakta?',
                        message: `Status verifikasi fakta akan diubah menjadi "${VERIFICATION_LABELS[nextStatus]}".`,
                        confirmLabel: 'Ubah Status',
                        tone: nextStatus === 'rejected' ? 'danger' : 'primary',
                      });
                      if (!ok) return;
                      await updateFactDoc(activeWorkspace.id, f.id, {
                        verificationStatus: nextStatus,
                      });
                      notify('Status verifikasi fakta diperbarui.', 'info');
                    }}
                    className="text-xs border border-slate-300 rounded px-2 py-1 bg-white text-slate-700"
                  >
                    {Object.entries(VERIFICATION_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>

                  <select
                    value={f.sensitivity}
                    onChange={async (e) => {
                      if (!activeWorkspace) return;
                      const nextSens = e.target.value as SensitivityLevel;
                      if (nextSens === f.sensitivity) return;
                      const ok = await confirmAction({
                        title: 'Ubah Sensitivitas Fakta?',
                        message: `Tingkat sensitivitas fakta akan diubah menjadi "${SENSITIVITY_LABELS[nextSens]}".`,
                        confirmLabel: 'Ubah Sensitivitas',
                        tone: nextSens === 'approved_for_publication' ? 'warning' : 'primary',
                      });
                      if (!ok) return;
                      await updateFactDoc(activeWorkspace.id, f.id, {
                        sensitivity: nextSens,
                      });
                      notify('Sensitivitas fakta diperbarui.', 'info');
                    }}
                    className="text-xs border border-slate-300 rounded px-2 py-1 bg-white text-slate-700"
                  >
                    <option value="private">Privat</option>
                    <option value="workspace_only">Workspace</option>
                    <option value="approved_for_publication">Boleh Publikasi</option>
                  </select>

                  <button
                    type="button"
                    onClick={async () => {
                      if (!activeWorkspace) return;
                      const ok = await confirmAction({
                        title: 'Hapus Fakta Permanen?',
                        message: `Fakta "${f.factText.slice(0, 120)}${f.factText.length > 120 ? '...' : ''}" akan dihapus dari Knowledge Base.`,
                        confirmLabel: 'Hapus Fakta',
                        tone: 'danger',
                      });
                      if (!ok) return;
                      await deleteFactDoc(activeWorkspace.id, f.id);
                      notify('Fakta dihapus.', 'info');
                    }}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 border border-slate-200 rounded"
                    title="Hapus Fakta"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Document Preview Drawer */}
      {selectedDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                Detail Dokumen Sumber
              </h3>
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nama Dokumen</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    className="flex-1 text-sm border border-slate-300 rounded px-3 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!activeWorkspace || !renameValue.trim()) return;
                      const ok = await confirmAction({
                        title: 'Simpan Perubahan Nama Dokumen?',
                        message: `Nama dokumen "${selectedDoc.fileName}" akan diubah menjadi "${renameValue.trim()}".`,
                        confirmLabel: 'Simpan Nama',
                      });
                      if (!ok) return;
                      await updateDocumentDoc(activeWorkspace.id, selectedDoc.id, {
                        fileName: renameValue.trim(),
                      });
                      setSelectedDoc({ ...selectedDoc, fileName: renameValue.trim() });
                      notify('Nama dokumen diperbarui.', 'success');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded whitespace-nowrap shrink-0"
                  >
                    Simpan Nama
                  </button>
                </div>
              </div>

              {selectedDoc.piiFlags && selectedDoc.piiFlags.length > 0 && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="w-4 h-4" />
                    Deteksi Potensi Data Pribadi Sensitif (PII)
                  </div>
                  <ul className="mt-1.5 list-disc pl-5 text-xs text-amber-900 space-y-1">
                    {selectedDoc.piiFlags.map((flag, i) => (
                      <li key={i}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Ringkasan Ekstraksi
                </p>
                <p className="mt-1 text-sm text-slate-700 leading-relaxed">{selectedDoc.summary}</p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Teks Hasil Ekstraksi / OCR
                </p>
                <pre className="mt-1.5 p-3.5 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-96 overflow-y-auto">
                  {selectedDoc.extractedText || 'Tidak ada teks terekstrak.'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Profile Modal */}
      {profileModalMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {profileModalMode === 'edit' ? 'Edit Profil Subjek' : 'Buat Profil Subjek Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setProfileModalMode(null)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Tampilan</label>
              <input
                type="text"
                required
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                placeholder="Masukkan nama lengkap atau subjek profil"
                className="w-full text-sm border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Headline / Peran</label>
              <input
                type="text"
                value={profHeadline}
                onChange={(e) => setProfHeadline(e.target.value)}
                placeholder="Software Engineer & Penulis Teknologi"
                className="w-full text-sm border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bio Ringkas Faktual</label>
              <textarea
                rows={3}
                value={profBio}
                onChange={(e) => setProfBio(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Visibilitas</label>
                <select
                  value={profVisibility}
                  onChange={(e) => setProfVisibility(e.target.value as ProfileVisibility)}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
                >
                  <option value="private">Private</option>
                  <option value="workspace_only">Workspace Only</option>
                  <option value="approved_public">Approved Public</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Situs Web (Opsional)</label>
                <input
                  type="url"
                  value={profWebsite}
                  onChange={(e) => setProfWebsite(e.target.value)}
                  placeholder="https://..."
                  className="w-full text-sm border border-slate-300 rounded px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProfileModalMode(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49]"
              >
                Simpan Profil
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
