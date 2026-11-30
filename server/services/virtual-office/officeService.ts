import crypto from 'crypto';
import type {
  AgentAnimationState,
  AgentId,
  OfficeRoomDefinition,
  RealtimeTaskEvent,
  TaskStatus,
  VirtualOfficeAgentState,
} from '../../../src/types/presspilot.ts';
import { eventBus } from '../../core/eventBus.ts';

export const OFFICE_ROOMS: OfficeRoomDefinition[] = [
  {
    id: 'lobby',
    name: 'Reception & Main Lobby',
    shortName: 'Main Lobby',
    purpose: 'Pintu masuk ruang redaksi PressPilot AI & papan ringkasan operasional.',
    center: [0, 0, 10],
    size: [14, 6],
    cameraPos: [0, 7.5, 19],
    cameraTarget: [0, 1.2, 8],
    accentHex: '#475569',
  },
  {
    id: 'ceo_office',
    name: 'CEO Command Office',
    shortName: 'CEO Office',
    purpose: 'Orkestrasi instruksi, prioritas editorial, dan penyusunan laporan eksekutif.',
    center: [-10, 0, -9],
    size: [8, 7],
    cameraPos: [-10, 6.2, -0.5],
    cameraTarget: [-10, 1.1, -9],
    accentHex: '#1E3A5F',
  },
  {
    id: 'research_dept',
    name: 'Research Department',
    shortName: 'Research',
    purpose: 'Penelusuran sumber primer publik, riset topik, dan penyusunan research brief.',
    center: [0, 0, -9],
    size: [9, 7],
    cameraPos: [0, 6.2, -0.5],
    cameraTarget: [0, 1.1, -9],
    accentHex: '#0F766E',
  },
  {
    id: 'newsroom',
    name: 'Newsroom & Writing Room',
    shortName: 'Newsroom',
    purpose: 'Penyusunan editorial plan, outline, dan penulisan artikel orisinal berbasis fakta.',
    center: [10, 0, -9],
    size: [8, 7],
    cameraPos: [10, 6.2, -0.5],
    cameraTarget: [10, 1.1, -9],
    accentHex: '#2563EB',
  },
  {
    id: 'editorial_room',
    name: 'Editorial & Fact-Check Desk',
    shortName: 'Editorial & Fact-Check',
    purpose: 'Pemeriksaan klaim terhadap sumber, audit konflik fakta, dan revisi kualitas bahasa.',
    center: [-10, 0, 0.5],
    size: [8, 7],
    cameraPos: [-10, 6.2, 9],
    cameraTarget: [-10, 1.1, 0.5],
    accentHex: '#B45309',
  },
  {
    id: 'meeting_room',
    name: 'Editorial Meeting Room',
    shortName: 'Meeting Room',
    purpose: 'Koordinasi lintas agent saat menyusun rencana editorial multi-artikel.',
    center: [0, 0, 0.5],
    size: [9, 7],
    cameraPos: [0, 6.5, 9.2],
    cameraTarget: [0, 1.0, 0.5],
    accentHex: '#334155',
  },
  {
    id: 'media_relations',
    name: 'Media Relations & Discovery Room',
    shortName: 'Media Relations',
    purpose: 'Pencarian tempat publikasi gratis & tanpa login, verifikasi kebijakan media, serta persiapan submission.',
    center: [10, 0, 0.5],
    size: [8, 7],
    cameraPos: [10, 6.2, 9],
    cameraTarget: [10, 1.1, 0.5],
    accentHex: '#7C3AED',
  },
  {
    id: 'seo_lab',
    name: 'SEO & Search Lab',
    shortName: 'SEO Lab',
    purpose: 'Metadata SEO, sitemap, dan pemantauan indeksasi jujur berbasis sumber resmi.',
    center: [-10, 0, 10],
    size: [8, 6],
    cameraPos: [-10, 6.0, 18],
    cameraTarget: [-10, 1.1, 10],
    accentHex: '#059669',
  },
  {
    id: 'analytics_room',
    name: 'Analytics & Legal Review',
    shortName: 'Analytics & Legal',
    purpose: 'Analisis performa publikasi serta peninjauan privasi, transparansi, dan kebijakan.',
    center: [10, 0, 10],
    size: [8, 6],
    cameraPos: [10, 6.0, 18],
    cameraTarget: [10, 1.1, 10],
    accentHex: '#4F46E5',
  },
  {
    id: 'server_ops',
    name: 'Server & Operations Room',
    shortName: 'Server Ops',
    purpose: 'Antrean task backend, konektor terenkripsi, dan log audit sistem.',
    center: [18, 0, -4.5],
    size: [5, 10],
    cameraPos: [25, 6.0, 2.5],
    cameraTarget: [18, 1.2, -4.5],
    accentHex: '#0284C7',
  },
];

const BASE_AGENT_DEFINITIONS: Omit<
  VirtualOfficeAgentState,
  'status' | 'activeTaskId' | 'activeTaskTitle' | 'progress' | 'lastActivityAt' | 'lastResultSummary' | 'recentTasks'
>[] = [
  {
    id: 'ceo',
    name: 'Arga Pratama',
    roleTitle: 'AI CEO / Orchestrator',
    department: 'Executive & Orchestration',
    roomId: 'ceo_office',
    description:
      'Menerima instruksi pengguna, memecah rencana kerja editorial, menugaskan agent spesialis, dan menyusun laporan akhir tanpa pernah melewati Approval Mode.',
    capabilities: ['Task Orchestration', 'Editorial Strategy', 'Dependency Planning', 'Executive Reporting'],
    accentColor: '#1E3A5F',
  },
  {
    id: 'researcher',
    name: 'Nadia Sari',
    roleTitle: 'AI Researcher',
    department: 'Research Department',
    roomId: 'research_dept',
    description:
      'Menelusuri sumber primer publik, memisahkan fakta dari opini, dan menyusun Research Brief lengkap dengan rujukan URL.',
    capabilities: ['Public Source Search', 'Primary Source Verification', 'Research Briefs', 'Topic Discovery'],
    accentColor: '#0F766E',
  },
  {
    id: 'journalist',
    name: 'Raka Mahendra',
    roleTitle: 'AI Journalist',
    department: 'Newsroom / Writing Room',
    roomId: 'newsroom',
    description:
      'Menyusun outline dan menulis artikel orisinal multi-sudut pandang berdasarkan fakta terverifikasi di Knowledge Base.',
    capabilities: ['Editorial Planning', 'Multi-Angle Drafting', 'Profile & Feature Writing', 'Press Releases'],
    accentColor: '#2563EB',
  },
  {
    id: 'editor',
    name: 'Sinta Wijaya',
    roleTitle: 'AI Editor',
    department: 'Editorial & Fact-Check',
    roomId: 'editorial_room',
    description:
      'Meninjau struktur, kejelasan bahasa, konsistensi nada, duplikasi internal, serta mengeksekusi revisi sesuai arahan pengguna.',
    capabilities: ['Structural Editing', 'Originality Audit', 'Clarity Revision', 'Style Consistency'],
    accentColor: '#D97706',
  },
  {
    id: 'fact_checker',
    name: 'Bima Santoso',
    roleTitle: 'AI Fact Checker',
    department: 'Editorial & Fact-Check',
    roomId: 'editorial_room',
    description:
      'Memeriksa setiap klaim terhadap dokumen dan sumber terverifikasi, menandai konflik, serta mencegah kutipan atau prestasi fiktif.',
    capabilities: ['Claim Verification', 'Source Attribution', 'Conflict Detection', 'Anti-Fabrication Guard'],
    accentColor: '#B45309',
  },
  {
    id: 'media_relations',
    name: 'Laras Putri',
    roleTitle: 'AI Media Relations',
    department: 'Media Relations',
    roomId: 'media_relations',
    description:
      'Mencari platform publikasi yang sah, memverifikasi syarat kontribusi & status biaya, serta menyiapkan paket submission setelah approval.',
    capabilities: ['Media Discovery', 'Policy Verification', 'Submission Packaging', 'Connector Validation'],
    accentColor: '#7C3AED',
  },
  {
    id: 'publication_scout',
    name: 'Tari Kusuma',
    roleTitle: 'AI Free & No-Login Publication Scout',
    department: 'Media Relations & Discovery',
    roomId: 'media_relations',
    description:
      'Karyawan khusus pencari tempat publikasi konten baru yang 100% gratis, memprioritaskan platform instan tanpa login/registrasi maupun portal kontributor gratis terverifikasi.',
    capabilities: ['Free Platform Scouting', 'No-Login Publishing Search', 'Guest Portal Discovery', 'Cost & Login Verification'],
    accentColor: '#0D9488',
  },
  {
    id: 'seo_specialist',
    name: 'Dimas Nugroho',
    roleTitle: 'AI SEO Specialist',
    department: 'SEO Laboratory',
    roomId: 'seo_lab',
    description:
      'Mengelola metadata SEO, sitemap website pengguna, dan pelacakan status publikasi vs indeksasi secara jujur tanpa janji ranking.',
    capabilities: ['SEO Metadata', 'Sitemap Generation', 'Honest Index Monitoring', 'Search Console Readiness'],
    accentColor: '#059669',
  },
  {
    id: 'data_analyst',
    name: 'Clara Halim',
    roleTitle: 'AI Data Analyst',
    department: 'Analytics & Legal',
    roomId: 'analytics_room',
    description:
      'Mengolah metrik publikasi aktual dari database workspace dan menyajikan laporan kinerja secara transparan.',
    capabilities: ['Publication Analytics', 'Workspace Metrics', 'Trend Reporting', 'Approval Funnel Audit'],
    accentColor: '#4F46E5',
  },
  {
    id: 'legal_reviewer',
    name: 'Reza Darmawan',
    roleTitle: 'AI Legal & Policy Reviewer',
    department: 'Analytics & Legal',
    roomId: 'analytics_room',
    description:
      'Menandai risiko privasi PII, transparansi label konten, hak cipta, dan kepatuhan kebijakan platform sebelum pengiriman.',
    capabilities: ['PII Privacy Guard', 'Transparency Labeling', 'Platform Policy Audit', 'Consent Verification'],
    accentColor: '#334155',
  },
];

class VirtualOfficeService {
  private workspaceAgents = new Map<string, Map<AgentId, VirtualOfficeAgentState>>();

  private ensureWorkspace(workspaceId: string): Map<AgentId, VirtualOfficeAgentState> {
    let map = this.workspaceAgents.get(workspaceId);
    if (!map) {
      map = new Map<AgentId, VirtualOfficeAgentState>();
      for (const def of BASE_AGENT_DEFINITIONS) {
        map.set(def.id, {
          ...def,
          status: 'idle',
          activeTaskId: null,
          activeTaskTitle: null,
          progress: 0,
          lastActivityAt: null,
          lastResultSummary: null,
          recentTasks: [],
        });
      }
      this.workspaceAgents.set(workspaceId, map);
    }
    return map;
  }

  getAgents(workspaceId: string): VirtualOfficeAgentState[] {
    return Array.from(this.ensureWorkspace(workspaceId).values());
  }

  getAgent(workspaceId: string, agentId: AgentId): VirtualOfficeAgentState | undefined {
    return this.ensureWorkspace(workspaceId).get(agentId);
  }

  getRooms(): OfficeRoomDefinition[] {
    return OFFICE_ROOMS;
  }

  updateAgentForTask(params: {
    workspaceId: string;
    agentId: AgentId;
    taskId: string;
    correlationId: string;
    title: string;
    status: TaskStatus;
    animationState: AgentAnimationState;
    progress: number;
    eventType: RealtimeTaskEvent['eventType'];
    message: string;
    resultSummary?: string;
    result?: unknown;
  }) {
    const map = this.ensureWorkspace(params.workspaceId);
    const agent = map.get(params.agentId);
    if (!agent) return;

    const now = new Date().toISOString();
    const isTerminal =
      params.status === 'completed' ||
      params.status === 'failed' ||
      params.status === 'cancelled';

    agent.status = isTerminal ? (params.status === 'failed' ? 'error' : 'idle') : params.animationState;
    agent.activeTaskId = isTerminal ? null : params.taskId;
    agent.activeTaskTitle = isTerminal ? null : params.title;
    agent.progress = isTerminal ? (params.status === 'completed' ? 100 : params.progress) : params.progress;
    agent.lastActivityAt = now;
    if (params.resultSummary) {
      agent.lastResultSummary = params.resultSummary;
    }

    const existingHistory = agent.recentTasks.find((t) => t.taskId === params.taskId);
    if (existingHistory) {
      existingHistory.status = params.status;
      if (isTerminal) existingHistory.endedAt = now;
      if (params.resultSummary) existingHistory.summary = params.resultSummary;
    } else {
      agent.recentTasks.unshift({
        taskId: params.taskId,
        title: params.title,
        status: params.status,
        startedAt: now,
        endedAt: isTerminal ? now : undefined,
        summary: params.resultSummary,
      });
      if (agent.recentTasks.length > 15) agent.recentTasks.pop();
    }

    const event: RealtimeTaskEvent = {
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      workspaceId: params.workspaceId,
      taskId: params.taskId,
      correlationId: params.correlationId,
      agentId: params.agentId,
      eventType: params.eventType,
      status: params.status,
      animationState: agent.status,
      progress: agent.progress,
      title: params.title,
      message: params.message,
      timestamp: now,
      result: params.result,
    };

    eventBus.emitEvent(event, this.getAgents(params.workspaceId));

    // If an error occurred, keep error indicator briefly on the agent then allow next task to clear it naturally
    return event;
  }
}

export const virtualOfficeService = new VirtualOfficeService();
