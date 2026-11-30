import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers,
  MessageSquare,
  Moon,
  Play,
  RotateCcw,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePressPilot, type QualityMode } from '../../context/PressPilotContext';
import { apiRequest, pollTaskUntilDone } from '../../lib/api';
import { createMediaPlatformDoc } from '../../lib/firestoreStore';
import type { AgentAnimationState, AgentId, MediaPlatform, RoomId } from '../../types/presspilot';
import { OfficeAmbienceAudio } from './officeAudio';
import { VirtualOffice3DCanvas } from './VirtualOffice3DCanvas';

function stateLabel(state: AgentAnimationState): string {
  switch (state) {
    case 'typing':
      return 'Mengetik / Menyusun';
    case 'reading':
      return 'Membaca & Riset';
    case 'thinking':
      return 'Menganalisis';
    case 'collaborating':
      return 'Koordinasi Tim';
    case 'meeting':
      return 'Sesi Rapat';
    case 'waiting_approval':
      return 'Menunggu Approval';
    case 'error':
      return 'Kendala / Error';
    case 'completed':
      return 'Selesai';
    default:
      return 'Idle';
  }
}

function stateTextColor(state: AgentAnimationState): string {
  switch (state) {
    case 'typing':
    case 'reading':
    case 'thinking':
    case 'collaborating':
    case 'meeting':
      return 'text-emerald-700';
    case 'waiting_approval':
      return 'text-amber-700';
    case 'error':
      return 'text-red-700';
    default:
      return 'text-slate-500';
  }
}

export const VirtualOfficeView: React.FC = () => {
  const {
    activeWorkspace,
    activeProfile,
    officeRooms,
    officeAgents,
    articles,
    mediaPlatforms,
    publicationRequests,
    realtimeEvents,
    quality3D,
    setQuality3D,
    reducedMotion,
    setActiveSection,
    openAgentChat,
    buildWorkspaceContext,
    notify,
    confirmAction,
  } = usePressPilot();

  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [activeRoomId, setActiveRoomId] = useState<RoomId | 'overview'>('overview');
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [assigning, setAssigning] = useState(false);
  const [assignPrompt, setAssignPrompt] = useState('');
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [nightMode, setNightMode] = useState(false);
  const audioEngineRef = useRef<OfficeAmbienceAudio | null>(null);

  const selectedAgent = useMemo(
    () => officeAgents.find((a) => a.id === selectedAgentId) || null,
    [officeAgents, selectedAgentId]
  );

  // Real CEO Command Center telemetry strictly derived from backend state & Firestore
  const commandMetrics = useMemo(() => {
    const working = officeAgents.filter((a) =>
      ['typing', 'reading', 'thinking', 'collaborating', 'meeting'].includes(a.status)
    ).length;
    const idle = officeAgents.filter((a) => a.status === 'idle' || a.status === 'completed').length;
    const errored = officeAgents.filter((a) => a.status === 'error').length;
    const waitingApproval = publicationRequests.filter((p) => p.status === 'pending_approval').length;
    const published = publicationRequests.filter((p) => p.status === 'published').length;
    return {
      totalAgents: officeAgents.length,
      working,
      idle,
      errored,
      waitingApproval,
      draftsReady: articles.filter((a) => a.status === 'draft' || a.status === 'needs_review').length,
      published,
    };
  }, [officeAgents, publicationRequests, articles]);

  useEffect(() => {
    audioEngineRef.current?.setActivityLevel(commandMetrics.working);
  }, [commandMetrics.working]);

  useEffect(() => {
    audioEngineRef.current?.setNightMode(nightMode);
  }, [nightMode]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
    };
  }, []);

  const handleToggleAudio = async () => {
    if (!audioEngineRef.current) {
      audioEngineRef.current = new OfficeAmbienceAudio();
    }
    if (audioEnabled) {
      audioEngineRef.current.stop();
      setAudioEnabled(false);
      return;
    }
    const ok = await audioEngineRef.current.start();
    if (ok) {
      audioEngineRef.current.setActivityLevel(commandMetrics.working);
      setAudioEnabled(true);
    } else {
      notify('Audio browser tidak tersedia pada perangkat ini.', 'info');
    }
  };

  const handleAssignTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !activeWorkspace || !assignPrompt.trim()) return;
    const confirmed = await confirmAction({
      title: `Tugaskan ${selectedAgent.name}?`,
      message: `Agent (${selectedAgent.roleTitle}) akan menjalankan instruksi:\n"${assignPrompt.trim().slice(0, 140)}${assignPrompt.trim().length > 140 ? '...' : ''}"`,
      confirmLabel: 'Kirim Tugas',
    });
    if (!confirmed) return;
    setAssigning(true);
    try {
      const ctx = buildWorkspaceContext();
      if (selectedAgent.id === 'researcher') {
        await apiRequest('/research', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            profileId: activeProfile?.id || '',
            topic: assignPrompt.trim(),
            context: ctx,
          },
        });
      } else if (selectedAgent.id === 'media_relations' || selectedAgent.id === 'publication_scout') {
        const isScout = selectedAgent.id === 'publication_scout';
        const { taskId } = await apiRequest<{ taskId: string }>('/media/discover', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            query: assignPrompt.trim(),
            freeOnly: isScout,
            preferNoLogin: isScout,
            assignedAgentId: selectedAgent.id,
          },
        });
        void pollTaskUntilDone<{
          platforms: Array<Omit<MediaPlatform, 'id' | 'ownerId' | 'workspaceId' | 'verifiedAt'>>;
        }>(activeWorkspace.id, taskId)
          .then(async ({ result }) => {
            const today = new Date().toISOString().slice(0, 10);
            let added = 0;
            for (const p of result.platforms) {
              if (
                mediaPlatforms.some(
                  (existing) => existing.domain.toLowerCase() === p.domain.toLowerCase()
                )
              ) {
                continue;
              }
              await createMediaPlatformDoc(activeWorkspace.id, { ...p, verifiedAt: today });
              added++;
            }
            notify(
              `${selectedAgent.name} selesai: ${added} platform baru ditambahkan ke Media Discovery.`,
              'success'
            );
          })
          .catch(() => {
            // Task failure is already visible in realtime events / agent state
          });
      } else if (selectedAgent.id === 'journalist' && activeProfile) {
        await apiRequest('/articles/generate', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            profileId: activeProfile.id,
            instruction: assignPrompt.trim(),
            contentType: 'contributor',
            count: 1,
            existingTitles: articles.map((a) => a.title),
            context: ctx,
          },
        });
      } else {
        await apiRequest('/chat', {
          method: 'POST',
          body: {
            workspaceId: activeWorkspace.id,
            profileId: activeProfile?.id || '',
            agentId: selectedAgent.id,
            message: assignPrompt.trim(),
            history: [],
            context: ctx,
          },
        });
      }
      notify(`Tugas dikirim ke ${selectedAgent.name} (${selectedAgent.roleTitle}).`, 'success');
      setAssignPrompt('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal menugaskan agent.', 'error');
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div
      className={`relative w-full h-[calc(100vh-56px)] overflow-hidden select-none transition-colors duration-500 ${
        nightMode ? 'bg-[#0B1324]' : 'bg-[#E8EFF7]'
      }`}
    >
      {/* Main Full-Bleed 3D Viewport or 2D Floorplan Fallback */}
      {viewMode === '3d' ? (
        <VirtualOffice3DCanvas
          rooms={officeRooms}
          agents={officeAgents}
          selectedAgentId={selectedAgentId}
          activeRoomId={activeRoomId}
          quality={quality3D}
          reducedMotion={reducedMotion}
          nightMode={nightMode}
          resetSignal={resetSignal}
          onSelectAgent={(id) => setSelectedAgentId(id)}
          onWebglFallback={() => {
            setViewMode('2d');
            notify('WebGL tidak tersedia pada perangkat ini. Beralih ke mode Denah 2D.', 'info');
          }}
        />
      ) : (
        <div
          className={`w-full h-full overflow-y-auto p-6 pb-28 transition-colors duration-300 ${
            nightMode ? 'bg-slate-950 text-slate-100' : 'bg-[#F8F9FA] text-slate-900'
          }`}
        >
          <div className="max-w-6xl mx-auto">
            <div className="mb-5 flex items-baseline justify-between gap-4">
              <h2
                className={`font-display text-base font-semibold ${
                  nightMode ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                Denah Operasional Kantor (2D)
              </h2>
              <span className={`text-xs ${nightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                Sinkron real-time dengan backend
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {officeRooms.map((room) => {
                const roomAgents = officeAgents.filter((a) => a.roomId === room.id);
                return (
                  <div
                    key={room.id}
                    className={`border rounded-lg p-4 flex flex-col justify-between gap-3 transition-colors duration-300 ${
                      nightMode
                        ? 'bg-slate-900 border-slate-800'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: room.accentHex }}
                            aria-hidden="true"
                          />
                          <h3
                            className={`font-display text-sm font-semibold truncate ${
                              nightMode ? 'text-slate-100' : 'text-slate-900'
                            }`}
                          >
                            {room.name}
                          </h3>
                        </div>
                        <span
                          className={`font-mono text-xs tabular-nums shrink-0 ${
                            nightMode ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          {roomAgents.length} agent
                        </span>
                      </div>
                      <p
                        className={`text-xs mt-1 leading-relaxed ${
                          nightMode ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        {room.purpose}
                      </p>
                    </div>
                    {roomAgents.length > 0 ? (
                      <div
                        className={`space-y-2 pt-2 border-t ${
                          nightMode ? 'border-slate-800' : 'border-slate-100'
                        }`}
                      >
                        {roomAgents.map((agent) => {
                          const isAgentActive = ['typing', 'reading', 'thinking', 'collaborating', 'meeting'].includes(
                            agent.status
                          );
                          return (
                            <button
                              key={agent.id}
                              type="button"
                              onClick={() => setSelectedAgentId(agent.id)}
                              className={`w-full text-left p-2.5 rounded-md border transition-all duration-300 ease-out ${
                                selectedAgentId === agent.id
                                  ? nightMode
                                    ? 'border-amber-400/70 bg-slate-800 shadow-xs'
                                    : 'border-[#1E3A5F] bg-slate-50 shadow-xs'
                                  : nightMode
                                  ? 'border-slate-800 hover:bg-slate-800/70 hover:border-slate-700'
                                  : 'border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-sm font-medium ${
                                    nightMode ? 'text-slate-100' : 'text-slate-900'
                                  }`}
                                >
                                  {agent.name}
                                </span>
                                <span
                                  className={`text-xs font-medium transition-colors duration-300 ${stateTextColor(agent.status)}`}
                                >
                                  {stateLabel(agent.status)}
                                </span>
                              </div>
                              <div
                                className={`text-xs mt-0.5 ${
                                  nightMode ? 'text-slate-400' : 'text-slate-500'
                                }`}
                              >
                                {agent.roleTitle}
                                {agent.activeTaskTitle ? ` · ${agent.activeTaskTitle}` : ''}
                              </div>
                              <div
                                className={`mt-1.5 h-1 w-full rounded-full overflow-hidden ${
                                  nightMode ? 'bg-slate-800' : 'bg-slate-100'
                                }`}
                              >
                                <div
                                  className={`h-full transition-all duration-700 ease-out ${
                                    isAgentActive
                                      ? 'bg-emerald-500'
                                      : nightMode
                                      ? 'bg-slate-700'
                                      : 'bg-slate-300'
                                  }`}
                                  style={{
                                    width: isAgentActive ? `${Math.max(18, agent.progress)}%` : '22%',
                                  }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 pt-2 border-t border-slate-100">
                        Area kolaborasi bersama
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Top-Left Compact CEO Command Center Header (Solid surface, no backdrop-filter over WebGL) */}
      <div className="absolute top-3.5 left-3.5 z-10 flex flex-wrap items-center gap-3 bg-white/95 border border-slate-200 rounded-md px-3.5 py-2 shadow-sm max-w-[calc(100%-1.75rem)]">
        <button
          type="button"
          onClick={() => setActiveSection('overview')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Dashboard
        </button>
        <span className="text-slate-300" aria-hidden="true">|</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
          <span>
            Agent: <strong className="text-slate-900 font-mono">{commandMetrics.totalAgents}</strong>
          </span>
          <span>
            Aktif: <strong className="text-emerald-700 font-mono">{commandMetrics.working}</strong>
          </span>
          <span>
            Idle: <strong className="text-slate-700 font-mono">{commandMetrics.idle}</strong>
          </span>
          <span>
            Menunggu Approval:{' '}
            <strong className="text-amber-700 font-mono">{commandMetrics.waitingApproval}</strong>
          </span>
          <span>
            Terbit: <strong className="text-slate-900 font-mono">{commandMetrics.published}</strong>
          </span>
          {commandMetrics.errored > 0 && (
            <span>
              Error: <strong className="text-red-700 font-mono">{commandMetrics.errored}</strong>
            </span>
          )}
        </div>
      </div>

      {/* Employee Profile Drawer (only opens when an agent is clicked) */}
      {selectedAgent && (
        <div className="absolute top-4 right-4 bottom-24 z-20 w-full max-w-sm bg-white border border-slate-200 rounded-lg shadow-lg flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                {selectedAgent.name}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {selectedAgent.roleTitle} · {selectedAgent.department}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAgentId(null)}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              aria-label="Tutup panel agent"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="flex items-center justify-between text-xs pb-3 border-b border-slate-100">
              <span className="text-slate-500">Status Backend</span>
              <span className={`font-medium ${stateTextColor(selectedAgent.status)}`}>
                {stateLabel(selectedAgent.status)}
              </span>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-900 mb-1">Peran & Tanggung Jawab</h4>
              <p className="text-xs text-slate-600 leading-relaxed">{selectedAgent.description}</p>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-900 mb-1">Kemampuan</h4>
              <p className="text-xs text-slate-600">
                {selectedAgent.capabilities.join(' · ')}
              </p>
            </div>

            <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
              <h4 className="text-xs font-semibold text-slate-900">Tugas Aktif</h4>
              {selectedAgent.activeTaskTitle ? (
                <div className="mt-1.5 space-y-1.5">
                  <p className="text-xs text-slate-700">{selectedAgent.activeTaskTitle}</p>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1E3A5F] transition-all duration-300"
                      style={{ width: `${selectedAgent.progress}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                    Progres: {selectedAgent.progress}%
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 mt-1">Tidak ada tugas aktif.</p>
              )}
            </div>

            {/* Assign real backend task to this agent */}
            <form onSubmit={handleAssignTask} className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-semibold text-slate-900">
                Tugaskan Agent
              </label>
              <textarea
                rows={2}
                value={assignPrompt}
                onChange={(e) => setAssignPrompt(e.target.value)}
                placeholder={`Instruksi untuk ${selectedAgent.roleTitle}...`}
                className="w-full text-xs rounded-md border border-slate-300 px-2.5 py-2 text-slate-900 focus:outline-none focus:border-[#1E3A5F]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={assigning || !assignPrompt.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1E3A5F] hover:bg-[#162D4A] rounded-md disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {assigning ? 'Menjalankan...' : 'Assign Task'}
                </button>
                <button
                  type="button"
                  onClick={() => openAgentChat(selectedAgent.id)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Chat
                </button>
              </div>
            </form>

            {/* Recent Task History */}
            <div className="pt-2 border-t border-slate-100">
              <h4 className="text-xs font-semibold text-slate-900 mb-2">Riwayat Tugas</h4>
              {selectedAgent.recentTasks.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada riwayat tugas.</p>
              ) : (
                <div className="space-y-2">
                  {selectedAgent.recentTasks.slice(0, 5).map((t) => (
                    <div key={t.taskId} className="text-xs border-b border-slate-100 pb-2 last:border-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800 truncate">{t.title}</span>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">{t.status}</span>
                      </div>
                      {t.summary && <p className="text-[11px] text-slate-500 mt-0.5">{t.summary}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero center viewport occlusion) */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 w-[min(920px,95vw)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded shadow-sm hover:bg-slate-50 whitespace-nowrap"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {dockCollapsed ? 'Kontrol Kantor' : 'Sembunyikan'}
        </button>

        {!dockCollapsed && (
          <div className="w-full bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 flex flex-col gap-2">
            {/* Row 1: Room Navigation */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setActiveRoomId('overview')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  activeRoomId === 'overview'
                    ? 'bg-[#1E3A5F] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Semua Ruangan
              </button>
              {officeRooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setActiveRoomId(room.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    activeRoomId === room.id
                      ? 'bg-[#1E3A5F] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: activeRoomId === room.id ? '#FFFFFF' : room.accentHex }}
                    aria-hidden="true"
                  />
                  {room.shortName}
                </button>
              ))}
            </div>

            {/* Row 2: Quick Agent Picker + Quality + 2D/3D Switch + Reset Camera */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
                <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {officeAgents.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setSelectedAgentId(a.id);
                      setActiveRoomId(a.roomId);
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                      selectedAgentId === a.id
                        ? 'border-[#1E3A5F] bg-slate-100 text-slate-900'
                        : 'border-slate-200 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {a.name.split(' ')[0]}
                    {['typing', 'reading', 'thinking', 'collaborating', 'meeting'].includes(a.status)
                      ? ' (Aktif)'
                      : ''}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
                  <Cpu className="w-3.5 h-3.5 text-slate-500 ml-1.5" />
                  {(['low', 'medium', 'high'] as QualityMode[]).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQuality3D(q)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap ${
                        quality3D === q ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {q === 'low' ? 'Low' : q === 'medium' ? 'Med' : 'High'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setNightMode((m) => !m)}
                  aria-label={nightMode ? 'Aktifkan mode siang kantor' : 'Aktifkan mode malam kantor'}
                  aria-pressed={nightMode}
                  title={nightMode ? 'Mode Malam: Aktif' : 'Mode Siang: Aktif'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                    nightMode
                      ? 'bg-slate-900 text-amber-300'
                      : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                  }`}
                >
                  {nightMode ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                  {nightMode ? 'Malam' : 'Siang'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleAudio()}
                  aria-label={audioEnabled ? 'Matikan suara suasana kantor' : 'Aktifkan suara suasana kantor'}
                  aria-pressed={audioEnabled}
                  title={audioEnabled ? 'Suara Kantor: Aktif' : 'Suara Kantor: Mati'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                    audioEnabled
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                  }`}
                >
                  {audioEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  Audio
                </button>

                <button
                  type="button"
                  onClick={() => setViewMode((m) => (m === '3d' ? '2d' : '3d'))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5" />
                  {viewMode === '3d' ? 'Mode 2D' : 'Mode 3D'}
                </button>

                {viewMode === '3d' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRoomId('overview');
                      setResetSignal((n) => n + 1);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset View
                  </button>
                )}
              </div>
            </div>

            {realtimeEvents.length > 0 && (
              <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-1.5 truncate">
                Event terbaru ({realtimeEvents[0].agentId}): {realtimeEvents[0].message}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
