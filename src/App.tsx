import React, { useState } from 'react';
import {
  Activity,
  Building2,
  FileText,
  FolderOpen,
  Globe,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Plug,
  Send,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmDialog } from './components/ConfirmDialog';
import { PressPilotProvider, usePressPilot } from './context/PressPilotContext';
import { OverviewView } from './components/views/OverviewView';
import { AiWorkspaceView } from './components/views/AiWorkspaceView';
import { VirtualOfficeView } from './components/virtual-office/VirtualOfficeView';
import { KnowledgeBaseView } from './components/views/KnowledgeBaseView';
import { ArticleStudioView } from './components/views/ArticleStudioView';
import { MediaDiscoveryView } from './components/views/MediaDiscoveryView';
import { ApprovalCenterView } from './components/views/ApprovalCenterView';
import { PublicationsView } from './components/views/PublicationsView';
import { SeoMonitoringView } from './components/views/SeoMonitoringView';
import { IntegrationsView } from './components/views/IntegrationsView';
import { SettingsView } from './components/views/SettingsView';
import type { LanguageCode, NavSection } from './types/presspilot';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workspace', label: 'AI Workspace', icon: MessageSquare },
  { id: 'virtual_office', label: 'Virtual Office 3D', icon: Building2 },
  { id: 'knowledge', label: 'Knowledge Base', icon: FolderOpen },
  { id: 'article_studio', label: 'Article Studio', icon: FileText },
  { id: 'media_discovery', label: 'Media Discovery', icon: Globe },
  { id: 'approval_center', label: 'Approval Center', icon: ShieldCheck },
  { id: 'publications', label: 'Publications', icon: Send },
  { id: 'seo_monitoring', label: 'SEO Monitoring', icon: Activity },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function AuthGate() {
  const { signInWithGoogle } = usePressPilot();
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
      <div className="max-w-sm w-full bg-white border border-slate-200 rounded-md p-6 space-y-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded bg-[#1E3A5F] text-white flex items-center justify-center font-bold text-sm shrink-0">
            PP
          </div>
          <div>
            <h1 className="text-base font-semibold text-slate-900 tracking-tight">PressPilot AI</h1>
            <p className="text-xs text-slate-500">Masuk untuk membuka workspace editorial</p>
          </div>
        </div>

        <button
          type="button"
          disabled={signingIn}
          onClick={handleLogin}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50 transition-colors"
        >
          {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
          Masuk dengan Google
        </button>

        <p className="text-[11px] text-slate-500 text-center">
          Approval Mode aktif · Kredensial terenkripsi AES-256-GCM
        </p>
      </div>
    </div>
  );
}

function WorkspaceOnboarding() {
  const { user, createWorkspace, logout, confirmAction } = usePressPilot();
  const [name, setName] = useState('');
  const [language, setLanguage] = useState<LanguageCode>('id');
  const [creating, setCreating] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const ok = await confirmAction({
      title: 'Buat Workspace Baru?',
      message: `Workspace "${name.trim()}" akan dibuat dengan bahasa editorial "${language}".`,
      confirmLabel: 'Buat Workspace',
    });
    if (!ok) return;
    setCreating(true);
    try {
      await createWorkspace(name.trim(), language);
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmLogout = async () => {
    const ok = await confirmAction({
      title: 'Keluar dari Akun?',
      message: `Anda akan keluar dari sesi ${user?.email || 'akun saat ini'}.`,
      confirmLabel: 'Keluar',
      tone: 'warning',
    });
    if (ok) await logout();
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
      <form
        onSubmit={handleSubmit}
        className="max-w-lg w-full bg-white border border-slate-200 rounded-md p-7 space-y-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Setup Awal
            </p>
            <h1 className="text-lg font-semibold text-slate-900 mt-0.5">Buat Workspace</h1>
          </div>
          <button
            type="button"
            onClick={() => void handleConfirmLogout()}
            className="text-xs text-slate-500 hover:text-slate-800"
          >
            Keluar
          </button>
        </div>

        <p className="text-xs text-slate-600">
          Akun: <strong>{user?.email}</strong>
        </p>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Nama Workspace</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Masukkan nama workspace..."
            className="w-full text-sm border border-slate-300 rounded px-3 py-2"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Bahasa Editorial</label>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageCode)}
            className="w-full text-sm border border-slate-300 rounded px-3 py-2 bg-white"
          >
            <option value="id">Bahasa Indonesia (id)</option>
            <option value="en">English (en)</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={creating}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-sm font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] disabled:opacity-50"
        >
          {creating && <Loader2 className="w-4 h-4 animate-spin" />}
          Buat Workspace
        </button>
      </form>
    </div>
  );
}

function PressPilotShell() {
  const {
    user,
    authLoading,
    logout,
    workspaces,
    activeWorkspace,
    setActiveWorkspaceId,
    profiles,
    activeProfile,
    setActiveProfileId,
    publicationRequests,
    activeSection,
    setActiveSection,
    toast,
    confirmAction,
  } = usePressPilot();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);

  const handleConfirmLogout = async () => {
    const ok = await confirmAction({
      title: 'Keluar dari Akun?',
      message: `Anda akan keluar dari workspace "${activeWorkspace?.name || 'PressPilot AI'}" (${user?.email || ''}).`,
      confirmLabel: 'Keluar',
      tone: 'warning',
    });
    if (ok) await logout();
  };

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setDesktopSidebarOpen((prev) => !prev);
    } else {
      setMobileMenuOpen((prev) => !prev);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center gap-2 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#1E3A5F]" />
        Memuat PressPilot AI...
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (workspaces.length === 0 || !activeWorkspace) {
    return <WorkspaceOnboarding />;
  }

  const pendingApprovalCount = publicationRequests.filter(
    (r) => r.status === 'pending_approval'
  ).length;

  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return <OverviewView />;
      case 'workspace':
        return <AiWorkspaceView />;
      case 'virtual_office':
        return <VirtualOfficeView />;
      case 'knowledge':
        return <KnowledgeBaseView />;
      case 'article_studio':
        return <ArticleStudioView />;
      case 'media_discovery':
        return <MediaDiscoveryView />;
      case 'approval_center':
        return <ApprovalCenterView />;
      case 'publications':
        return <PublicationsView />;
      case 'seo_monitoring':
        return <SeoMonitoringView />;
      case 'integrations':
        return <IntegrationsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <OverviewView />;
    }
  };

  const renderSidebar = (collapsed: boolean) => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div
        className={`h-14 border-b border-slate-200 flex items-center shrink-0 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded bg-[#1E3A5F] text-white flex items-center justify-center font-bold text-xs shrink-0">
            PP
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">PressPilot AI</p>
              <p className="text-[11px] text-slate-500 truncate">Digital Newsroom</p>
            </div>
          )}
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-500"
            aria-label="Tutup menu navigasi"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Workspace & Profile Selectors (shown when expanded) */}
      {!collapsed && (
        <div className="p-3 border-b border-slate-200 space-y-2 bg-[#F8F9FA]">
          {workspaces.length > 1 && (
            <select
              value={activeWorkspace.id}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="w-full text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded px-2 py-1.5"
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Profil Subjek Aktif
            </label>
            <select
              value={activeProfile?.id || ''}
              onChange={(e) => setActiveProfileId(e.target.value)}
              className="w-full text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded px-2 py-1.5"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const showPending = item.id === 'approval_center' && pendingApprovalCount > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveSection(item.id);
                setMobileMenuOpen(false);
              }}
              title={
                collapsed
                  ? showPending
                    ? `${item.label} (${pendingApprovalCount})`
                    : item.label
                  : undefined
              }
              aria-label={item.label}
              className={`relative w-full flex items-center text-xs font-medium rounded transition-colors whitespace-nowrap ${
                collapsed ? 'justify-center px-0 py-2.5' : 'justify-between gap-2 px-3 py-2'
              } ${
                active
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 truncate">
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && showPending && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    active ? 'text-white/90' : 'text-amber-800 font-semibold'
                  }`}
                >
                  {pendingApprovalCount}
                </span>
              )}
              {collapsed && showPending && (
                <span
                  className={`absolute top-1 right-1.5 text-[9px] font-mono font-semibold leading-none tabular-nums ${
                    active ? 'text-amber-200' : 'text-amber-700'
                  }`}
                >
                  {pendingApprovalCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* User Footer */}
      <div
        className={`border-t border-slate-200 flex items-center bg-white ${
          collapsed ? 'justify-center p-2.5' : 'justify-between gap-2 p-3'
        }`}
      >
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-900 truncate">
              {user.displayName || user.email}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => void handleConfirmLogout()}
          title={`Keluar (${user.email})`}
          aria-label="Keluar"
          className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  const isFullBleed = activeSection === 'virtual_office';
  const isSingleScreen = activeSection === 'workspace';

  return (
    <div className="h-screen flex bg-[#F8F9FA] overflow-hidden">
      {/* Desktop Collapsible Sidebar (expands to w-60, collapses to w-16 icon rail) */}
      <aside
        className={`hidden lg:block shrink-0 h-full overflow-hidden transition-[width] duration-200 ease-out ${
          desktopSidebarOpen ? 'lg:w-60' : 'lg:w-16'
        }`}
      >
        {renderSidebar(!desktopSidebarOpen)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{renderSidebar(false)}</div>
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Header */}
        <header className="h-14 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleToggleSidebar}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-slate-200 rounded transition-colors shrink-0"
              aria-label="Buka atau tutup sidebar navigasi"
              aria-expanded={desktopSidebarOpen || mobileMenuOpen}
              title="Buka / tutup sidebar"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0 flex items-baseline gap-2.5">
              <p className="text-sm font-semibold text-slate-900 truncate">{currentNav.label}</p>
              <span className="hidden sm:inline text-xs text-slate-400 truncate">
                {activeWorkspace.name}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {pendingApprovalCount > 0 && activeSection !== 'approval_center' && (
              <button
                type="button"
                onClick={() => setActiveSection('approval_center')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-900 rounded hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {pendingApprovalCount} Menunggu Approval
              </button>
            )}
            {activeSection !== 'workspace' && (
              <button
                type="button"
                onClick={() => setActiveSection('workspace')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E3A5F] text-white rounded hover:bg-[#162C49] whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                AI Workspace
              </button>
            )}
          </div>
        </header>

        {/* Active Section Viewport */}
        {isFullBleed ? (
          <main className="flex-1 min-h-0 relative overflow-hidden">{renderSection()}</main>
        ) : isSingleScreen ? (
          <main className="flex-1 min-h-0 overflow-hidden p-3 sm:p-4 flex flex-col">
            {renderSection()}
          </main>
        ) : (
          <main className="flex-1 overflow-y-auto p-4 sm:p-6">{renderSection()}</main>
        )}
      </div>

      {/* Global Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-md border text-xs font-medium shadow-sm ${
            toast.tone === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-900'
              : toast.tone === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-white border-slate-300 text-slate-800'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PressPilotProvider>
        <PressPilotShell />
        <ConfirmDialog />
      </PressPilotProvider>
    </ErrorBoundary>
  );
}
