import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { auth, db, googleAuthProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiRequest, buildWebSocketUrl } from '../lib/api';
import {
  appendAuditLog,
  createWorkspaceDoc,
  deleteMediaPlatformDoc,
  deleteProfileDoc,
} from '../lib/firestoreStore';
import type {
  AgentId,
  Article,
  AuditLog,
  ConnectedAccount,
  Conversation,
  KnowledgeDocument,
  KnowledgeFact,
  MediaPlatform,
  NavSection,
  OfficeRoomDefinition,
  Profile,
  PublicationRequest,
  RealtimeTaskEvent,
  SeoCheck,
  VirtualOfficeAgentState,
  Workspace,
} from '../types/presspilot';

export type QualityMode = 'low' | 'medium' | 'high';

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'warning' | 'danger';
}

interface PressPilotContextValue {
  user: User | null;
  authLoading: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;

  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  setActiveWorkspaceId: (id: string) => void;
  createWorkspace: (name: string, language: 'id' | 'en') => Promise<string>;

  profiles: Profile[];
  activeProfile: Profile | null;
  setActiveProfileId: (id: string) => void;

  documents: KnowledgeDocument[];
  facts: KnowledgeFact[];
  conversations: Conversation[];
  articles: Article[];
  mediaPlatforms: MediaPlatform[];
  connectedAccounts: ConnectedAccount[];
  publicationRequests: PublicationRequest[];
  seoChecks: SeoCheck[];
  auditLogs: AuditLog[];

  // Real-time Virtual Office & Backend Task State
  officeRooms: OfficeRoomDefinition[];
  officeAgents: VirtualOfficeAgentState[];
  realtimeEvents: RealtimeTaskEvent[];
  wsConnected: boolean;

  // Global UI navigation & preferences
  activeSection: NavSection;
  setActiveSection: (s: NavSection) => void;
  selectedArticleId: string | null;
  setSelectedArticleId: (id: string | null) => void;
  chatTargetAgentId: AgentId;
  setChatTargetAgentId: (id: AgentId) => void;
  quality3D: QualityMode;
  setQuality3D: (q: QualityMode) => void;
  reducedMotion: boolean;
  setReducedMotion: (v: boolean) => void;
  openAgentChat: (agentId: AgentId) => void;

  // Workspace Context builder for AI calls
  buildWorkspaceContext: () => {
    profileName: string;
    profileHeadline: string;
    profileBio: string;
    language: 'id' | 'en';
    approvedFacts: Array<{
      id: string;
      factText: string;
      category: string;
      sourceReference: string;
      verificationStatus: string;
    }>;
    documentSummaries: Array<{
      fileName: string;
      summary: string;
      sensitivity: string;
    }>;
    stats: {
      articlesCount: number;
      pendingApprovals: number;
      publishedCount: number;
      platformsCount: number;
    };
  };
  toast: { message: string; tone: 'info' | 'success' | 'error' } | null;
  notify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  confirmDialog: ConfirmDialogOptions | null;
  confirmAction: (options: ConfirmDialogOptions) => Promise<boolean>;
  resolveConfirm: (confirmed: boolean) => void;
}

const PressPilotContext = createContext<PressPilotContextValue | null>(null);

const LEGACY_SEEDED_PROFILE_HEADLINE =
  'Subjek Publikasi Utama (Lengkapi bio & unggah dokumen di Knowledge Base)';

const LEGACY_SEEDED_PLATFORM_NOTES = new Set([
  'Konektor API resmi tersedia. Memerlukan URL situs WordPress + Application Password.',
  'Konektor Forem API resmi tersedia. Gunakan API key dari pengaturan akun DEV Anda.',
  'Konektor Blogger API v3 tersedia. Memerlukan Blog ID dan OAuth Access Token.',
  'Tidak mendukung auto-publish. PressPilot AI menyiapkan paket submission manual.',
  'Pengiriman manual & moderasi editor; auto-publish tidak didukung.',
]);

export function PressPilotProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('');

  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [facts, setFacts] = useState<KnowledgeFact[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [mediaPlatforms, setMediaPlatforms] = useState<MediaPlatform[]>([]);
  const [connectedAccounts, setConnectedAccounts] = useState<ConnectedAccount[]>([]);
  const [publicationRequests, setPublicationRequests] = useState<PublicationRequest[]>([]);
  const [seoChecks, setSeoChecks] = useState<SeoCheck[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [officeRooms, setOfficeRooms] = useState<OfficeRoomDefinition[]>([]);
  const [officeAgents, setOfficeAgents] = useState<VirtualOfficeAgentState[]>([]);
  const [realtimeEvents, setRealtimeEvents] = useState<RealtimeTaskEvent[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [chatTargetAgentId, setChatTargetAgentId] = useState<AgentId>('ceo');
  const [quality3D, setQuality3D] = useState<QualityMode>('medium');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'success' | 'error' } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const cleanedSeedIdsRef = useRef<Set<string>>(new Set());
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogOptions | null>(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const confirmAction = useCallback((options: ConfirmDialogOptions) => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
      confirmResolverRef.current = null;
    }
    setConfirmDialog(options);
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
    });
  }, []);

  const resolveConfirm = useCallback((confirmed: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmDialog(null);
    if (resolver) resolver(confirmed);
  }, []);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ message, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4800);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) setReducedMotion(true);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal masuk dengan Google.', 'error');
    }
  }, [notify]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setWorkspaces([]);
    setActiveWorkspaceId('');
    setProfiles([]);
    setActiveProfileId('');
    setDocuments([]);
    setFacts([]);
    setArticles([]);
    setMediaPlatforms([]);
    setConnectedAccounts([]);
    setPublicationRequests([]);
    setSeoChecks([]);
    setAuditLogs([]);
  }, []);

  // Workspaces subscription (strictly owner-scoped)
  useEffect(() => {
    if (!user || !user.emailVerified) {
      setWorkspaces([]);
      return;
    }
    const q = query(collection(db, 'workspaces'), where('ownerId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Workspace[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Workspace, 'id'>),
        }));
        setWorkspaces(list);
        if (list.length > 0 && !list.some((w) => w.id === activeWorkspaceId)) {
          setActiveWorkspaceId(list[0].id);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'workspaces')
    );
    return () => unsub();
  }, [user, activeWorkspaceId]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  // Subcollection subscriptions for active workspace
  useEffect(() => {
    if (!user || !user.emailVerified || !activeWorkspaceId) {
      setProfiles([]);
      setDocuments([]);
      setFacts([]);
      setConversations([]);
      setArticles([]);
      setMediaPlatforms([]);
      setConnectedAccounts([]);
      setPublicationRequests([]);
      setSeoChecks([]);
      setAuditLogs([]);
      return;
    }

    const bind = <T extends { id: string }>(
      sub: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      transform?: (items: T[]) => T[]
    ) => {
      const path = `workspaces/${activeWorkspaceId}/${sub}`;
      const q = query(
        collection(db, 'workspaces', activeWorkspaceId, sub),
        where('ownerId', '==', user.uid),
        where('workspaceId', '==', activeWorkspaceId)
      );
      return onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) })) as T[];
          const next = transform ? transform(items) : items;
          setter(next);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, path)
      );
    };

    const unsubs = [
      bind<Profile>('profiles', setProfiles, (items) => {
        const legacySeeded = items.filter(
          (p) =>
            p.displayName === 'M. Ihwal Maulana' &&
            p.headline === LEGACY_SEEDED_PROFILE_HEADLINE
        );
        legacySeeded.forEach((p) => {
          const key = `${activeWorkspaceId}:profile:${p.id}`;
          if (!cleanedSeedIdsRef.current.has(key)) {
            cleanedSeedIdsRef.current.add(key);
            void deleteProfileDoc(activeWorkspaceId, p.id).catch(() => {});
          }
        });
        const remaining = items.filter((p) => !legacySeeded.some((s) => s.id === p.id));
        setActiveProfileId((prev) =>
          remaining.some((p) => p.id === prev) ? prev : remaining[0]?.id || ''
        );
        return remaining;
      }),
      bind<KnowledgeDocument>('documents', setDocuments),
      bind<KnowledgeFact>('facts', setFacts),
      bind<Conversation>('conversations', setConversations),
      bind<Article>('articles', setArticles),
      bind<MediaPlatform>('media_platforms', setMediaPlatforms, (items) => {
        const legacySeeded = items.filter((p) => LEGACY_SEEDED_PLATFORM_NOTES.has(p.notes));
        legacySeeded.forEach((p) => {
          const key = `${activeWorkspaceId}:platform:${p.id}`;
          if (!cleanedSeedIdsRef.current.has(key)) {
            cleanedSeedIdsRef.current.add(key);
            void deleteMediaPlatformDoc(activeWorkspaceId, p.id).catch(() => {});
          }
        });
        return items.filter((p) => !LEGACY_SEEDED_PLATFORM_NOTES.has(p.notes));
      }),
      bind<ConnectedAccount>('connected_accounts', setConnectedAccounts),
      bind<PublicationRequest>('publication_requests', setPublicationRequests),
      bind<SeoCheck>('seo_checks', setSeoChecks),
      bind<AuditLog>('audit_logs', setAuditLogs),
    ];

    return () => unsubs.forEach((u) => u());
  }, [user, activeWorkspaceId]);

  // Real-time WebSocket + initial Virtual Office state sync
  useEffect(() => {
    if (!user || !user.emailVerified || !activeWorkspaceId) {
      setWsConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let cancelled = false;
    let reconnectTimer: number | null = null;

    const loadInitialState = async () => {
      try {
        const data = await apiRequest<{
          rooms: OfficeRoomDefinition[];
          agents: VirtualOfficeAgentState[];
          events: RealtimeTaskEvent[];
        }>(`/virtual-office/state?workspaceId=${encodeURIComponent(activeWorkspaceId)}`);
        if (!cancelled) {
          setOfficeRooms(data.rooms);
          setOfficeAgents(data.agents);
          setRealtimeEvents(data.events);
        }
      } catch (err) {
        console.error('Failed to load virtual office state:', err);
      }
    };

    const connectWs = async () => {
      try {
        const token = await user.getIdToken();
        if (cancelled) return;
        ws = new WebSocket(buildWebSocketUrl(token, activeWorkspaceId));
        ws.onopen = () => {
          if (!cancelled) setWsConnected(true);
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data as string) as {
              type: 'init' | 'event';
              agents?: VirtualOfficeAgentState[];
              events?: RealtimeTaskEvent[];
              event?: RealtimeTaskEvent;
            };
            if (msg.type === 'init') {
              if (msg.agents) setOfficeAgents(msg.agents);
              if (msg.events) setRealtimeEvents(msg.events);
            } else if (msg.type === 'event') {
              if (msg.agents) setOfficeAgents(msg.agents);
              if (msg.event) {
                setRealtimeEvents((prev) => {
                  if (prev.some((e) => e.id === msg.event!.id)) return prev;
                  return [msg.event!, ...prev].slice(0, 60);
                });
              }
            }
          } catch {
            // ignore malformed frame
          }
        };
        ws.onclose = () => {
          if (!cancelled) {
            setWsConnected(false);
            reconnectTimer = window.setTimeout(connectWs, 4000);
          }
        };
      } catch {
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connectWs, 5000);
        }
      }
    };

    void loadInitialState();
    void connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [user, activeWorkspaceId]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  const createWorkspace = useCallback(
    async (name: string, language: 'id' | 'en') => {
      const wsId = await createWorkspaceDoc({ name, language });
      setActiveWorkspaceId(wsId);

      await appendAuditLog(wsId, {
        actorType: 'user',
        actorId: auth.currentUser?.uid || 'owner',
        action: 'workspace.created',
        targetType: 'workspace',
        targetId: wsId,
        summary: `Workspace "${name}" dibuat dengan Approval Mode aktif.`,
      });

      notify(`Workspace "${name}" siap digunakan.`, 'success');
      return wsId;
    },
    [notify]
  );

  const openAgentChat = useCallback((agentId: AgentId) => {
    setChatTargetAgentId(agentId);
    setActiveSection('workspace');
  }, []);

  const buildWorkspaceContext = useCallback(() => {
    const profileFacts = facts.filter(
      (f) =>
        (!activeProfile || f.profileId === activeProfile.id) &&
        f.verificationStatus !== 'rejected' &&
        f.sensitivity !== 'private'
    );
    const profileDocs = documents.filter(
      (d) => (!activeProfile || d.profileId === activeProfile.id) && d.status !== 'archived'
    );

    return {
      profileName: activeProfile?.displayName || 'Profil Pengguna',
      profileHeadline: activeProfile?.headline || '',
      profileBio: activeProfile?.bio || '',
      language: activeWorkspace?.language || ('id' as const),
      approvedFacts: profileFacts.map((f) => ({
        id: f.id,
        factText: f.factText,
        category: f.category,
        sourceReference: f.sourceReference,
        verificationStatus: f.verificationStatus,
      })),
      documentSummaries: profileDocs.map((d) => ({
        fileName: d.fileName,
        summary: d.summary,
        sensitivity: d.sensitivity,
      })),
      stats: {
        articlesCount: articles.length,
        pendingApprovals: publicationRequests.filter((r) => r.status === 'pending_approval').length,
        publishedCount: publicationRequests.filter((r) => r.status === 'published').length,
        platformsCount: mediaPlatforms.length,
      },
    };
  }, [facts, documents, activeProfile, activeWorkspace, articles, publicationRequests, mediaPlatforms]);

  const value: PressPilotContextValue = {
    user,
    authLoading,
    signInWithGoogle,
    logout,
    workspaces,
    activeWorkspace,
    setActiveWorkspaceId,
    createWorkspace,
    profiles,
    activeProfile,
    setActiveProfileId,
    documents,
    facts,
    conversations,
    articles,
    mediaPlatforms,
    connectedAccounts,
    publicationRequests,
    seoChecks,
    auditLogs,
    officeRooms,
    officeAgents,
    realtimeEvents,
    wsConnected,
    activeSection,
    setActiveSection,
    selectedArticleId,
    setSelectedArticleId,
    chatTargetAgentId,
    setChatTargetAgentId,
    quality3D,
    setQuality3D,
    reducedMotion,
    setReducedMotion,
    openAgentChat,
    buildWorkspaceContext,
    toast,
    notify,
    confirmDialog,
    confirmAction,
    resolveConfirm,
  };

  return <PressPilotContext.Provider value={value}>{children}</PressPilotContext.Provider>;
}

export function usePressPilot() {
  const ctx = useContext(PressPilotContext);
  if (!ctx) throw new Error('usePressPilot must be used within PressPilotProvider');
  return ctx;
}
