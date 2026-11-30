import React, { useEffect, useMemo, useState } from 'react';
import { Lock, Save, Search, ShieldCheck } from 'lucide-react';
import { usePressPilot, type QualityMode } from '../../context/PressPilotContext';
import { appendAuditLog, updateWorkspaceDoc } from '../../lib/firestoreStore';
import type { LanguageCode } from '../../types/presspilot';

export function SettingsView() {
  const {
    user,
    activeWorkspace,
    auditLogs,
    quality3D,
    setQuality3D,
    reducedMotion,
    setReducedMotion,
    notify,
    confirmAction,
  } = usePressPilot();

  const [wsName, setWsName] = useState(activeWorkspace?.name || '');
  const [wsLang, setWsLang] = useState<LanguageCode>(activeWorkspace?.language || 'id');
  const [saving, setSaving] = useState(false);
  const [logSearch, setLogSearch] = useState('');

  useEffect(() => {
    if (activeWorkspace) {
      setWsName(activeWorkspace.name);
      setWsLang(activeWorkspace.language);
    }
  }, [activeWorkspace?.id, activeWorkspace?.name, activeWorkspace?.language]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs
      .filter(
        (l) =>
          !q ||
          `${l.action} ${l.targetType} ${l.summary} ${l.actorId}`.toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [auditLogs, logSearch]);

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !wsName.trim()) return;
    const confirmed = await confirmAction({
      title: 'Simpan Pengaturan Workspace?',
      message: `Nama workspace akan menjadi "${wsName.trim()}" dengan bahasa editorial "${wsLang}".`,
      confirmLabel: 'Simpan Pengaturan',
    });
    if (!confirmed) return;
    setSaving(true);
    try {
      await updateWorkspaceDoc(activeWorkspace.id, {
        name: wsName.trim(),
        language: wsLang,
      });
      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'workspace.updated',
        targetType: 'workspace',
        targetId: activeWorkspace.id,
        summary: `Pengaturan workspace diperbarui (nama: ${wsName.trim()}, bahasa: ${wsLang}).`,
      });
      notify('Pengaturan workspace berhasil disimpan.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Workspace Preferences */}
        <form
          onSubmit={handleSaveWorkspace}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">Pengaturan Workspace</h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Workspace</label>
            <input
              type="text"
              required
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              className="w-full text-sm border border-slate-300 rounded px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bahasa Utama Editorial</label>
            <select
              value={wsLang}
              onChange={(e) => setWsLang(e.target.value as LanguageCode)}
              className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
            >
              <option value="id">Bahasa Indonesia (id)</option>
              <option value="en">English (en)</option>
            </select>
          </div>
          <div className="p-3 bg-[#F8F9FA] border border-slate-200 rounded flex items-center gap-2.5 text-xs">
            <Lock className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Approval Required (Terkunci)</p>
              <p className="text-slate-500">Publikasi otomatis tanpa persetujuan dinonaktifkan di server & Firestore Rules.</p>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            Simpan Pengaturan
          </button>
        </form>

        {/* Virtual Office 3D & Accessibility */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Preferensi AI Virtual Office 3D & Aksesibilitas
          </h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Kualitas Render 3D WebGL
            </label>
            <select
              value={quality3D}
              onChange={async (e) => {
                const nextQuality = e.target.value as QualityMode;
                if (nextQuality === quality3D) return;
                const ok = await confirmAction({
                  title: 'Ubah Kualitas Render 3D?',
                  message: `Kualitas render WebGL Virtual Office 3D akan diubah ke "${nextQuality.toUpperCase()}".`,
                  confirmLabel: 'Terapkan',
                });
                if (ok) setQuality3D(nextQuality);
              }}
              className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
            >
              <option value="low">Low (Hemat GPU / Perangkat Ringan)</option>
              <option value="medium">Medium (Seimbang — Rekomendasi)</option>
              <option value="high">High (Detail Penuh & Bayangan Halus)</option>
            </select>
          </div>
          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={reducedMotion}
              onChange={async (e) => {
                const nextVal = e.target.checked;
                const ok = await confirmAction({
                  title: nextVal ? 'Aktifkan Reduced Motion?' : 'Nonaktifkan Reduced Motion?',
                  message: nextVal
                    ? 'Animasi kamera dan pergerakan karakter di Virtual Office 3D akan dikurangi.'
                    : 'Animasi penuh di Virtual Office 3D akan diaktifkan kembali.',
                  confirmLabel: nextVal ? 'Aktifkan' : 'Nonaktifkan',
                });
                if (ok) setReducedMotion(nextVal);
              }}
              className="mt-1"
            />
            <span>
              Aktifkan <strong>Reduced Motion</strong> (mengurangi animasi kamera dan karakter di
              Virtual Office 3D).
            </span>
          </label>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-600 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#1E3A5F] shrink-0" />
            <span>Kunci API Gemini dikelola di sisi server via environment variables.</span>
          </div>
        </div>
      </div>

      {/* Immutable Audit Log Viewer */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Immutable Audit Log ({auditLogs.length})
            </h2>
            <p className="text-xs text-slate-500">Rekaman permanen dokumen, versi, approval, dan publikasi.</p>
          </div>
          <div className="flex items-center gap-2 border border-slate-300 rounded px-3 py-1.5 w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Cari aksi atau ringkasan..."
              className="text-xs w-full focus:outline-none"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8F9FA] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-5">Aksi</th>
                <th className="py-2.5 px-4">Aktor</th>
                <th className="py-2.5 px-4">Target</th>
                <th className="py-2.5 px-5">Ringkasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="py-3 px-5 font-mono text-slate-900">{log.action}</td>
                  <td className="py-3 px-4 text-slate-600">
                    {log.actorType} · {log.actorId.slice(0, 12)}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500">
                    {log.targetType}:{log.targetId.slice(0, 12)}
                  </td>
                  <td className="py-3 px-5 text-slate-700">{log.summary}</td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                    Belum ada log audit yang cocok.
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
