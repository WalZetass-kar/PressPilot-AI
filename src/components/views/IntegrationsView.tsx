import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Plug, Trash2 } from 'lucide-react';
import { usePressPilot } from '../../context/PressPilotContext';
import { apiRequest } from '../../lib/api';
import {
  appendAuditLog,
  createConnectedAccountDoc,
  deleteConnectedAccountDoc,
} from '../../lib/firestoreStore';
import type { ConnectorType } from '../../types/presspilot';

interface ConnectorCapability {
  connectorType: ConnectorType;
  officialApi: boolean;
  supportsAutoPublish: boolean;
  supportsDraftSubmission: boolean;
  supportsStatusCheck: boolean;
  authMethod: string;
  notes: string;
}

export function IntegrationsView() {
  const {
    user,
    activeWorkspace,
    mediaPlatforms,
    connectedAccounts,
    notify,
    confirmAction,
  } = usePressPilot();

  const [capabilities, setCapabilities] = useState<ConnectorCapability[]>([]);
  const [serverAccountIds, setServerAccountIds] = useState<Set<string> | null>(null);
  const [gscStatus, setGscStatus] = useState<{ statusLabel: string; disclaimer: string } | null>(null);
  const [connecting, setConnecting] = useState<ConnectorType | null>(null);

  // WordPress form
  const [wpUrl, setWpUrl] = useState('');
  const [wpUser, setWpUser] = useState('');
  const [wpPass, setWpPass] = useState('');

  // DEV.to form
  const [devApiKey, setDevApiKey] = useState('');

  // Blogger form
  const [bloggerBlogId, setBloggerBlogId] = useState('');
  const [bloggerToken, setBloggerToken] = useState('');

  useEffect(() => {
    if (!activeWorkspace) return;
    void apiRequest<{
      capabilities: ConnectorCapability[];
      connectedAccounts: Array<{ accountId: string }>;
    }>(`/connectors?workspaceId=${encodeURIComponent(activeWorkspace.id)}`)
      .then((res) => {
        setCapabilities(res.capabilities);
        setServerAccountIds(new Set((res.connectedAccounts || []).map((a) => a.accountId)));
      })
      .catch(() => {});
    void apiRequest<{ statusLabel: string; disclaimer: string }>('/seo/gsc-status')
      .then(setGscStatus)
      .catch(() => {});
  }, [activeWorkspace]);

  const findPlatformIdFor = (type: ConnectorType): { id: string; name: string } => {
    const mapDomain: Record<ConnectorType, string> = {
      wordpress: 'wordpress',
      devto: 'dev.to',
      blogger: 'blogger',
      manual: '',
    };
    const found = mediaPlatforms.find((p) => p.domain.toLowerCase().includes(mapDomain[type]));
    return {
      id: found?.id || type,
      name:
        found?.name ||
        (type === 'wordpress'
          ? 'WordPress REST API v2'
          : type === 'devto'
          ? 'DEV Community (DEV.to)'
          : 'Google Blogger API v3'),
    };
  };

  const handleConnect = async (
    connectorType: ConnectorType,
    credentials: Record<string, string>
  ) => {
    if (!activeWorkspace) return;
    const plat = findPlatformIdFor(connectorType);
    const confirmed = await confirmAction({
      title: `Verifikasi & Hubungkan ${plat.name}?`,
      message: `Kredensial konektor akan diverifikasi ke API resmi dan disimpan terenkripsi AES-256-GCM di server untuk workspace "${activeWorkspace.name}".`,
      confirmLabel: 'Verifikasi & Hubungkan',
    });
    if (!confirmed) return;
    setConnecting(connectorType);
    try {
      const res = await apiRequest<{
        ok: boolean;
        accountId: string;
        accountLabel: string;
        endpointUrl: string;
        lastVerifiedAt: string;
        message: string;
      }>(`/connectors/${connectorType}/connect`, {
        method: 'POST',
        body: {
          workspaceId: activeWorkspace.id,
          platformId: plat.id,
          platformName: plat.name,
          credentials,
        },
      });

      // Store ONLY safe metadata in Firestore (secrets stay AES-256-GCM encrypted in server vault)
      await createConnectedAccountDoc(activeWorkspace.id, {
        accountId: res.accountId,
        platformId: plat.id,
        platformName: plat.name,
        connectorType,
        accountLabel: res.accountLabel,
        endpointUrl: res.endpointUrl || '',
        lastVerifiedAt: res.lastVerifiedAt,
      });

      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'connector.connected',
        targetType: 'connected_account',
        targetId: res.accountId,
        summary: `Konektor ${plat.name} terverifikasi dan dihubungkan (${res.accountLabel}).`,
      });

      if (connectorType === 'wordpress') {
        setWpPass('');
      } else if (connectorType === 'devto') {
        setDevApiKey('');
      } else if (connectorType === 'blogger') {
        setBloggerToken('');
      }

      setServerAccountIds((prev) => {
        const next = new Set(prev || []);
        next.add(res.accountId);
        return next;
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Verifikasi konektor gagal.', 'error');
    } finally {
      setConnecting(null);
    }
  };

  const handleDisconnect = async (accountId: string, label: string) => {
    if (!activeWorkspace) return;
    const confirmed = await confirmAction({
      title: 'Putuskan Konektor Akun?',
      message: `Koneksi "${label}" akan diputuskan dan kredensial terenkripsi di server akan dihapus permanen.`,
      confirmLabel: 'Putuskan Konektor',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await apiRequest(
        `/connected-accounts/${encodeURIComponent(accountId)}?workspaceId=${encodeURIComponent(activeWorkspace.id)}`,
        { method: 'DELETE' }
      );
      await deleteConnectedAccountDoc(activeWorkspace.id, accountId);
      await appendAuditLog(activeWorkspace.id, {
        actorType: 'user',
        actorId: user?.uid || 'owner',
        action: 'connector.disconnected',
        targetType: 'connected_account',
        targetId: accountId,
        summary: `Konektor ${label} diputuskan dan kredensial terenkripsi dihapus dari server.`,
      });
      notify(`Akun ${label} berhasil diputuskan.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal memutuskan konektor.', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="bg-white border border-slate-200 rounded-md p-5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Media Connectors
        </p>
        <h1 className="mt-0.5 text-lg font-semibold text-slate-900">
          Konektor Publikasi Resmi
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Kredensial dienkripsi AES-256-GCM di server dan hanya digunakan setelah Approval Center.
        </p>
      </div>

      {/* Connected Accounts List */}
      <div className="bg-white border border-slate-200 rounded-md">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Akun Terhubung ({connectedAccounts.length})
          </h2>
        </div>
        {connectedAccounts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Belum ada konektor API terhubung. Hubungkan di bawah atau gunakan paket manual.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {connectedAccounts.map((acc) => {
              const missingServerVault =
                serverAccountIds !== null && !serverAccountIds.has(acc.id);
              return (
                <div
                  key={acc.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2
                        className={`w-4 h-4 ${
                          missingServerVault ? 'text-amber-600' : 'text-emerald-700'
                        }`}
                      />
                      {acc.accountLabel}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {acc.platformName} · Tipe: {acc.connectorType} · Terverifikasi:{' '}
                      {acc.lastVerifiedAt}
                    </p>
                    {missingServerVault && (
                      <p className="text-xs text-amber-700 mt-1">
                        Kredensial terenkripsi di server belum tersinkron — silakan putuskan lalu hubungkan ulang agar siap publikasi.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDisconnect(acc.id, acc.accountLabel)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 rounded hover:bg-rose-50 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Putuskan
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Real Official Connector Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* WordPress */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleConnect('wordpress', {
              endpointUrl: wpUrl.trim(),
              username: wpUser.trim(),
              applicationPassword: wpPass.trim(),
            });
          }}
          className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Plug className="w-4 h-4 text-[#1E3A5F]" />
              <h3 className="text-sm font-semibold text-slate-900">WordPress REST API v2</h3>
            </div>
            <p className="text-xs text-slate-500">REST API v2 · Application Password</p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">URL Situs WordPress</label>
              <input
                type="url"
                required
                value={wpUrl}
                onChange={(e) => setWpUrl(e.target.value)}
                placeholder="https://blog-anda.com"
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
              <input
                type="text"
                required
                value={wpUser}
                onChange={(e) => setWpUser(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Application Password</label>
              <input
                type="password"
                required
                value={wpPass}
                onChange={(e) => setWpPass(e.target.value)}
                placeholder="xxxx xxxx xxxx xxxx"
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={connecting === 'wordpress'}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50"
          >
            {connecting === 'wordpress' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
            Verifikasi & Hubungkan WordPress
          </button>
        </form>

        {/* DEV Community */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleConnect('devto', { apiKey: devApiKey.trim() });
          }}
          className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Plug className="w-4 h-4 text-[#1E3A5F]" />
              <h3 className="text-sm font-semibold text-slate-900">DEV Community (Forem API)</h3>
            </div>
            <p className="text-xs text-slate-500">Forem API · dev.to/api/articles</p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">DEV Community API Key</label>
              <input
                type="password"
                required
                value={devApiKey}
                onChange={(e) => setDevApiKey(e.target.value)}
                placeholder="Buat di dev.to/settings/extensions"
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={connecting === 'devto'}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50"
          >
            {connecting === 'devto' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
            Verifikasi & Hubungkan DEV.to
          </button>
        </form>

        {/* Google Blogger */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleConnect('blogger', {
              blogId: bloggerBlogId.trim(),
              oauthAccessToken: bloggerToken.trim(),
            });
          }}
          className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Plug className="w-4 h-4 text-[#1E3A5F]" />
              <h3 className="text-sm font-semibold text-slate-900">Google Blogger API v3</h3>
            </div>
            <p className="text-xs text-slate-500">Blogger API v3 · Blog ID & OAuth Token</p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Blog ID</label>
              <input
                type="text"
                required
                value={bloggerBlogId}
                onChange={(e) => setBloggerBlogId(e.target.value)}
                placeholder="Contoh: 2399953..."
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OAuth Access Token</label>
              <input
                type="password"
                required
                value={bloggerToken}
                onChange={(e) => setBloggerToken(e.target.value)}
                placeholder="ya29...."
                className="w-full text-xs border border-slate-300 rounded px-3 py-2"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={connecting === 'blogger'}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50"
          >
            {connecting === 'blogger' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
            Verifikasi & Hubungkan Blogger
          </button>
        </form>
      </div>

      {/* Connector Capabilities Matrix & GSC Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Registri Kapabilitas Konektor Modular
          </h2>
          <div className="divide-y divide-slate-200 text-xs">
            {capabilities.map((cap) => (
              <div key={cap.connectorType} className="py-2.5">
                <p className="font-semibold text-slate-900 uppercase">
                  {cap.connectorType} · {cap.officialApi ? 'API Resmi' : 'Paket Manual'}
                </p>
                <p className="text-slate-600 mt-0.5">{cap.authMethod}</p>
                <p className="text-slate-500 mt-0.5">{cap.notes}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Google Search Console API</h2>
          <p className="text-xs font-medium text-slate-800">
            Status: {gscStatus?.statusLabel || 'Belum Terhubung'}
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            {gscStatus?.disclaimer ||
              'Data impresi, klik, dan status indeksasi resmi hanya ditampilkan ketika properti situs terverifikasi melalui Google Search Console API.'}
          </p>
        </div>
      </div>
    </div>
  );
}
