import React, { useMemo, useState } from 'react';
import { ExternalLink, Globe, Loader2, Plus, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest, pollTaskUntilDone } from '../../lib/api';
import {
  appendAuditLog,
  createMediaPlatformDoc,
  deleteMediaPlatformDoc,
} from '../../lib/firestoreStore';
import type {
  CostStatus,
  MediaPlatform,
  PlatformType,
  SubmissionMethod,
} from '../../types/presspilot';

const SUBMISSION_LABELS: Record<SubmissionMethod, string> = {
  official_api: 'Official API (Konektor Tersedia)',
  official_integration: 'Integrasi Resmi',
  allowed_browser_automation: 'Otomasi Diizinkan',
  editorial_submission: 'Editorial Submission (Manual)',
  email_submission: 'Email Redaksi (Manual)',
  manual_only: 'Manual Only (Tanpa Auto-Publish)',
  unsupported: 'Tidak Didukung',
  unknown: 'Belum Diverifikasi',
};

const COST_LABELS: Record<CostStatus, string> = {
  free_verified: 'Gratis Terverifikasi',
  freemium: 'Freemium',
  paid: 'Berbayar',
  unknown: 'Belum Diverifikasi',
};

export function MediaDiscoveryView() {
  const { user, activeWorkspace, mediaPlatforms, notify, confirmAction } = usePressPilot();

  const [searchText, setSearchText] = useState('');
  const [costFilter, setCostFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [loginFilter, setLoginFilter] = useState<string>('all');
  const [selectedPlatform, setSelectedPlatform] = useState<MediaPlatform | null>(null);

  // AI Discovery form
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverCountry, setDiscoverCountry] = useState('Indonesia & Global');
  const [preferFreeNoLogin, setPreferFreeNoLogin] = useState(true);
  const [discovering, setDiscovering] = useState(false);
  const [discoverProgress, setDiscoverProgress] = useState('');

  // Custom Platform Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [customCountry, setCustomCountry] = useState('Indonesia');
  const [customLanguage, setCustomLanguage] = useState('id');
  const [customCategory, setCustomCategory] = useState('Teknologi & Opini');
  const [customType, setCustomType] = useState<PlatformType>('community');
  const [customMethod, setCustomMethod] = useState<SubmissionMethod>('manual_only');
  const [customCost, setCustomCost] = useState<CostStatus>('free_verified');
  const [customAccountRequired, setCustomAccountRequired] = useState(false);
  const [customPolicyUrl, setCustomPolicyUrl] = useState('');
  const [customPolicy, setCustomPolicy] = useState('');

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return mediaPlatforms.filter((p) => {
      if (costFilter !== 'all' && p.costStatus !== costFilter) return false;
      if (methodFilter === 'api' && !p.officialApi) return false;
      if (methodFilter === 'manual' && p.officialApi) return false;
      if (loginFilter === 'no_login' && p.accountRequired) return false;
      if (loginFilter === 'login_required' && !p.accountRequired) return false;
      if (
        q &&
        !`${p.name} ${p.domain} ${p.category} ${p.country} ${p.contentPolicy}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mediaPlatforms, searchText, costFilter, methodFilter, loginFilter]);

  const executeDiscovery = async (queryText: string, useFreeNoLoginScout: boolean) => {
    if (!activeWorkspace || !queryText.trim()) return;
    const confirmed = await confirmAction({
      title: useFreeNoLoginScout
        ? 'Jalankan Tari Kusuma (Scout Gratis & Tanpa Login)?'
        : 'Jalankan AI Media Discovery?',
      message: useFreeNoLoginScout
        ? `Karyawan khusus Tari Kusuma akan mencari tempat publikasi konten baru yang GRATIS dan memprioritaskan TANPA LOGIN untuk "${queryText.trim()}" (${discoverCountry}).`
        : `AI Media Relations akan mencari dan memverifikasi pedoman platform media untuk kueri "${queryText.trim()}" (${discoverCountry}).`,
      confirmLabel: 'Mulai Pencarian',
    });
    if (!confirmed) return;
    setDiscovering(true);
    setDiscoverProgress(
      useFreeNoLoginScout
        ? 'Menugaskan Tari Kusuma (Publication Scout) mencari tempat gratis & tanpa login...'
        : 'Menugaskan AI Media Relations & Google Search Grounding...'
    );
    try {
      const { taskId } = await apiRequest<{ taskId: string }>('/media/discover', {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          query: queryText.trim(),
          country: discoverCountry,
          freeOnly: useFreeNoLoginScout,
          preferNoLogin: useFreeNoLoginScout,
          assignedAgentId: useFreeNoLoginScout ? 'publication_scout' : 'media_relations',
        },
      });

      const { result } = await pollTaskUntilDone<{
        platforms: Array<Omit<MediaPlatform, 'id' | 'ownerId' | 'workspaceId' | 'verifiedAt'>>;
      }>(activeWorkspace.id, taskId, (t) =>
        setDiscoverProgress(`${t.progress}% — ${t.resultSummary || 'Memverifikasi pedoman...'}`)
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
      setDiscoverQuery('');
      notify(`Media Discovery selesai: ${added} platform baru ditambahkan ke direktori.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Media Discovery gagal.', 'error');
    } finally {
      setDiscovering(false);
      setDiscoverProgress('');
    }
  };

  const handleRunDiscovery = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeDiscovery(discoverQuery, preferFreeNoLogin);
  };

  const handleQuickScoutFreeNoLogin = async () => {
    const queryToUse =
      discoverQuery.trim() ||
      'platform publikasi artikel blog tulisan baru gratis tanpa login atau tanpa registrasi akun';
    await executeDiscovery(queryToUse, true);
  };

  const handleAddCustomPlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !customName.trim() || !customDomain.trim()) return;
    const confirmed = await confirmAction({
      title: 'Simpan Platform Media Baru?',
      message: `Platform "${customName.trim()}" (${customDomain.trim()}) dengan metode "${SUBMISSION_LABELS[customMethod]}" akan ditambahkan ke direktori.`,
      confirmLabel: 'Simpan Platform',
    });
    if (!confirmed) return;
    try {
      const isOfficialApi = customMethod === 'official_api';
      await createMediaPlatformDoc(activeWorkspace.id, {
        name: customName.trim(),
        domain: customDomain.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
        country: customCountry,
        language: customLanguage,
        category: customCategory,
        platformType: customType,
        submissionMethod: customMethod,
        costStatus: customCost,
        accountRequired: customAccountRequired,
        contentPolicy: customPolicy.trim() || 'Periksa pedoman resmi platform sebelum mengirim.',
        policyUrl: customPolicyUrl.trim(),
        officialApi: isOfficialApi,
        autoPublishSupported: isOfficialApi,
        editorialApprovalRequired: customMethod === 'editorial_submission',
        maxLength: 20000,
        verifiedAt: new Date().toISOString().slice(0, 10),
        verificationStatus: customPolicyUrl.trim() ? 'verified' : 'needs_verification',
        notes: isOfficialApi
          ? 'Konektor API resmi dapat dihubungkan di halaman Integrations.'
          : customAccountRequired
          ? 'Platform manual — PressPilot AI menyiapkan paket submission manual.'
          : 'Platform gratis tanpa login — publikasi langsung atau lewat formulir terbuka.',
      });
      setAddModalOpen(false);
      setCustomName('');
      setCustomDomain('');
      setCustomPolicy('');
      setCustomPolicyUrl('');
      setCustomAccountRequired(false);
      notify('Platform media kustom berhasil ditambahkan.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menambah platform.', 'error');
    }
  };

  const handleDeletePlatform = async (platform: MediaPlatform) => {
    if (!activeWorkspace) return;
    const confirmed = await confirmAction({
      title: 'Hapus Platform Media?',
      message: `Platform "${platform.name}" (${platform.domain}) akan dihapus dari direktori workspace.`,
      confirmLabel: 'Hapus Platform',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await deleteMediaPlatformDoc(activeWorkspace.id, platform.id);
      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'media_platform.deleted',
        targetType: 'media_platform',
        targetId: platform.id,
        summary: `Platform "${platform.name}" (${platform.domain}) dihapus dari direktori.`,
      });
      if (selectedPlatform?.id === platform.id) {
        setSelectedPlatform(null);
      }
      notify(`Platform ${platform.name} dihapus.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus platform.', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header & AI Discovery Bar */}
      <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Media Discovery
            </p>
            <h1 className="mt-0.5 text-lg font-semibold text-slate-900">
              Direktori Platform & Kebijakan Kontributor
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Memisahkan platform ber-API resmi (WordPress, DEV.to, Blogger) dan submission manual.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Platform Manual
          </button>
        </div>

        <form onSubmit={handleRunDiscovery} className="space-y-2.5 pt-2 border-t border-slate-200">
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="flex-1 flex items-center gap-2 border border-slate-300 rounded px-3 py-1.5 bg-[#F8F9FA]">
              <Globe className="w-4 h-4 text-slate-500 shrink-0" />
              <input
                type="text"
                required
                value={discoverQuery}
                onChange={(e) => setDiscoverQuery(e.target.value)}
                placeholder="Cari tempat publikasi gratis / tanpa login (misal: situs publish artikel instan tanpa daftar)..."
                className="w-full text-sm bg-transparent focus:outline-none text-slate-900"
              />
            </div>
            <input
              type="text"
              value={discoverCountry}
              onChange={(e) => setDiscoverCountry(e.target.value)}
              placeholder="Negara / Wilayah"
              className="md:w-44 text-sm border border-slate-300 rounded px-3 py-1.5"
            />
            <button
              type="submit"
              disabled={discovering}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              {preferFreeNoLogin ? 'Cari (Tari · Gratis & Tanpa Login)' : 'AI Media Discovery'}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={preferFreeNoLogin}
                onChange={(e) => setPreferFreeNoLogin(e.target.checked)}
                className="rounded border-slate-300 text-[#0D9488] focus:ring-[#0D9488]"
              />
              <span>
                Tugaskan <strong>Tari Kusuma</strong> (Prioritas tempat publikasi baru{' '}
                <strong>Gratis &amp; Tanpa Login</strong>)
              </span>
            </label>
            <button
              type="button"
              disabled={discovering}
              onClick={() => void handleQuickScoutFreeNoLogin()}
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Search className="w-3 h-3" />
              Scout Otomatis: Gratis &amp; Tanpa Login
            </button>
          </div>
        </form>
        {discoverProgress && (
          <p className="text-xs font-mono text-slate-600">{discoverProgress}</p>
        )}
      </div>

      {/* Filters & Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 border border-slate-300 rounded px-3 py-1.5 w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filter nama, domain, kategori..."
              className="text-xs w-full focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={costFilter}
              onChange={(e) => setCostFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white text-slate-700"
            >
              <option value="all">Semua Status Biaya</option>
              <option value="free_verified">Gratis Terverifikasi</option>
              <option value="freemium">Freemium</option>
              <option value="paid">Berbayar</option>
              <option value="unknown">Belum Diverifikasi</option>
            </select>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white text-slate-700"
            >
              <option value="all">Semua Metode Kirim</option>
              <option value="api">API Resmi Saja</option>
              <option value="manual">Manual / Redaksi Saja</option>
            </select>
            <select
              value={loginFilter}
              onChange={(e) => setLoginFilter(e.target.value)}
              className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white text-slate-700"
            >
              <option value="all">Semua Akses Akun</option>
              <option value="no_login">Tanpa Login Saja</option>
              <option value="login_required">Perlu Akun / Login</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8F9FA] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">Platform & Domain</th>
                <th className="py-3 px-4">Wilayah / Kategori</th>
                <th className="py-3 px-4">Metode Pengiriman</th>
                <th className="py-3 px-4">Biaya</th>
                <th className="py-3 px-4">Verifikasi</th>
                <th className="py-3 px-5 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-3.5 px-5">
                    <p className="font-medium text-slate-900">{p.name}</p>
                    <p className="text-xs font-mono text-slate-500">{p.domain}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600">
                    <p>{p.country} · {p.language}</p>
                    <p className="text-slate-500 mt-0.5">{p.category}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <span className={p.officialApi ? 'font-medium text-emerald-700' : 'text-slate-700'}>
                      {SUBMISSION_LABELS[p.submissionMethod] || p.submissionMethod}
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {p.autoPublishSupported ? 'Mendukung API publish (wajib approval)' : 'Manual submission package'}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-700">
                    <p>{COST_LABELS[p.costStatus] || p.costStatus}</p>
                    <p
                      className={`text-[11px] mt-0.5 font-medium ${
                        p.accountRequired ? 'text-slate-500' : 'text-teal-700'
                      }`}
                    >
                      {p.accountRequired ? 'Perlu Login / Akun' : 'Tanpa Login'}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums">
                    <p>{p.verificationStatus}</p>
                    <p className="text-[11px] text-slate-400">{p.verifiedAt || '-'}</p>
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedPlatform(p)}
                        className="px-2.5 py-1 text-xs font-medium text-[#1E3A5F] border border-slate-300 rounded hover:bg-white whitespace-nowrap shrink-0"
                      >
                        Kebijakan
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePlatform(p)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 border border-slate-200 rounded"
                        title="Hapus Platform"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                    Tidak ada platform media yang cocok dengan filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Platform Policy Detail Drawer */}
      {selectedPlatform && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{selectedPlatform.name}</h3>
                <p className="text-xs font-mono text-slate-500">{selectedPlatform.domain}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlatform(null)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-sm flex-1">
              <div className="grid grid-cols-2 gap-3 p-3.5 bg-[#F8F9FA] border border-slate-200 rounded text-xs">
                <div>
                  <p className="text-slate-500">Metode Pengiriman</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {SUBMISSION_LABELS[selectedPlatform.submissionMethod]}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Status Biaya</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {COST_LABELS[selectedPlatform.costStatus]}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">API Resmi</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {selectedPlatform.officialApi ? 'Ya (Terverifikasi)' : 'Tidak Tersedia'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Kebutuhan Login</p>
                  <p
                    className={`font-medium mt-0.5 ${
                      selectedPlatform.accountRequired ? 'text-slate-900' : 'text-teal-700'
                    }`}
                  >
                    {selectedPlatform.accountRequired ? 'Perlu Akun / Login' : 'Tanpa Login (Langsung)'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Moderasi Redaksi</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {selectedPlatform.editorialApprovalRequired ? 'Diperlukan' : 'Langsung / Akun Pribadi'}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Ringkasan Kebijakan Konten
                </p>
                <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                  {selectedPlatform.contentPolicy}
                </p>
              </div>

              {selectedPlatform.notes && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Catatan Verifikasi & Batasan
                  </p>
                  <p className="mt-1 text-sm text-slate-700">{selectedPlatform.notes}</p>
                </div>
              )}

              {selectedPlatform.policyUrl && (
                <a
                  href={selectedPlatform.policyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E3A5F] hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Dokumen Pedoman Resmi ({selectedPlatform.policyUrl})
                </a>
              )}

              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-600 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1E3A5F] shrink-0" />
                <span>Platform tanpa API resmi diproses sebagai paket pengiriman manual.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Custom Platform Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCustomPlatform}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-md p-6 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Tambah Platform Media</h3>
              <button type="button" onClick={() => setAddModalOpen(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Platform</label>
                <input
                  type="text"
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full text-sm border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Domain</label>
                <input
                  type="text"
                  required
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  placeholder="contoh.com"
                  className="w-full text-sm border border-slate-300 rounded px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Metode Pengiriman</label>
                <select
                  value={customMethod}
                  onChange={(e) => setCustomMethod(e.target.value as SubmissionMethod)}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-2 bg-white"
                >
                  {Object.entries(SUBMISSION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status Biaya</label>
                <select
                  value={customCost}
                  onChange={(e) => setCustomCost(e.target.value as CostStatus)}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-2 bg-white"
                >
                  {Object.entries(COST_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Negara</label>
                <input
                  type="text"
                  value={customCountry}
                  onChange={(e) => setCustomCountry(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tipe Platform</label>
                <select
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value as PlatformType)}
                  className="w-full text-xs border border-slate-300 rounded px-2.5 py-2 bg-white"
                >
                  <option value="self_hosted_blog">Self-Hosted Blog</option>
                  <option value="community">Komunitas</option>
                  <option value="news_media">Media Berita</option>
                  <option value="journal">Jurnal</option>
                  <option value="press_release">Siaran Pers</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">URL Pedoman Kontributor</label>
              <input
                type="url"
                value={customPolicyUrl}
                onChange={(e) => setCustomPolicyUrl(e.target.value)}
                placeholder="https://..."
                className="w-full text-xs border border-slate-300 rounded px-3 py-1.5"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ringkasan Kebijakan</label>
              <textarea
                rows={2}
                value={customPolicy}
                onChange={(e) => setCustomPolicy(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded px-3 py-1.5"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={customAccountRequired}
                onChange={(e) => setCustomAccountRequired(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Memerlukan login / pendaftaran akun untuk menerbitkan</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded"
              >
                Simpan Platform
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
