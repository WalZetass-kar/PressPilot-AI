export type LanguageCode = 'id' | 'en';

export type ProfileVisibility = 'private' | 'workspace_only' | 'approved_public';

export type SensitivityLevel = 'private' | 'workspace_only' | 'approved_for_publication';

export type DocumentStatus = 'uploaded' | 'processing' | 'processed' | 'archived' | 'failed';

export type FactCategory =
  | 'identity'
  | 'education'
  | 'experience'
  | 'organization'
  | 'project'
  | 'skill'
  | 'achievement'
  | 'story'
  | 'portfolio';

export type VerificationStatus =
  | 'verified'
  | 'user_confirmed'
  | 'unverified'
  | 'conflicting'
  | 'rejected';

export type TaskStatus =
  | 'created'
  | 'planned'
  | 'queued'
  | 'running'
  | 'waiting_input'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'retrying';

export type ArticleContentType =
  | 'personal_profile'
  | 'feature_story'
  | 'experience'
  | 'technology'
  | 'project'
  | 'opinion'
  | 'press_release'
  | 'contributor'
  | 'case_study';

export type ArticleStatus =
  | 'draft'
  | 'needs_review'
  | 'pending_approval'
  | 'approved'
  | 'published'
  | 'archived';

export type PlatformType =
  | 'self_hosted_blog'
  | 'community'
  | 'news_media'
  | 'journal'
  | 'press_release';

export type SubmissionMethod =
  | 'official_api'
  | 'official_integration'
  | 'allowed_browser_automation'
  | 'editorial_submission'
  | 'email_submission'
  | 'manual_only'
  | 'unsupported'
  | 'unknown';

export type CostStatus = 'free_verified' | 'paid' | 'freemium' | 'unknown';

export type ConnectorType = 'wordpress' | 'devto' | 'blogger' | 'manual';

export type PublicationStatus =
  | 'draft'
  | 'needs_review'
  | 'pending_approval'
  | 'approved'
  | 'queued'
  | 'submitting'
  | 'submitted'
  | 'editorial_pending'
  | 'published'
  | 'rejected'
  | 'failed'
  | 'cancelled'
  | 'unknown';

export type ApprovalDecision =
  | 'pending'
  | 'approved'
  | 'revision_requested'
  | 'rejected'
  | 'cancelled'
  | 'invalidated';

export type SeoIndexStatus =
  | 'published'
  | 'submitted_for_indexing'
  | 'discovered'
  | 'indexed'
  | 'not_confirmed'
  | 'not_indexed';

export type AgentId =
  | 'ceo'
  | 'researcher'
  | 'journalist'
  | 'editor'
  | 'fact_checker'
  | 'media_relations'
  | 'publication_scout'
  | 'seo_specialist'
  | 'data_analyst'
  | 'legal_reviewer';

export type AgentAnimationState =
  | 'idle'
  | 'typing'
  | 'reading'
  | 'thinking'
  | 'walking'
  | 'meeting'
  | 'collaborating'
  | 'waiting_approval'
  | 'completed'
  | 'error';

export type RoomId =
  | 'lobby'
  | 'ceo_office'
  | 'research_dept'
  | 'newsroom'
  | 'editorial_room'
  | 'media_relations'
  | 'seo_lab'
  | 'analytics_room'
  | 'meeting_room'
  | 'server_ops';

export interface Workspace {
  id: string;
  ownerId: string;
  name: string;
  language: LanguageCode;
  approvalMode: 'approval_required';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Profile {
  id: string;
  ownerId: string;
  workspaceId: string;
  displayName: string;
  headline: string;
  bio: string;
  visibility: ProfileVisibility;
  websiteUrl: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KnowledgeDocument {
  id: string;
  ownerId: string;
  workspaceId: string;
  profileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sensitivity: SensitivityLevel;
  status: DocumentStatus;
  extractedText: string;
  summary: string;
  sourceUrl: string;
  piiFlags: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KnowledgeFact {
  id: string;
  ownerId: string;
  workspaceId: string;
  profileId: string;
  documentId: string;
  factText: string;
  category: FactCategory;
  sourceReference: string;
  verificationStatus: VerificationStatus;
  sensitivity: SensitivityLevel;
  conflictNotes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SourceRef {
  title: string;
  url: string;
  publisher?: string;
  note?: string;
}

export interface ArticleClaim {
  id: string;
  claimText: string;
  category: string;
  sourceRef: string;
  confidence: 'high' | 'medium' | 'low';
  verificationStatus: VerificationStatus;
  conflictNote: string;
  publishable: boolean;
}

export interface Conversation {
  id: string;
  ownerId: string;
  workspaceId: string;
  profileId: string;
  title: string;
  agentId: AgentId;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  workspaceId: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  agentId: string;
  sources: SourceRef[];
  warnings: string[];
  taskId: string;
  createdAt?: unknown;
}

export interface AiTask {
  id: string;
  ownerId: string;
  workspaceId: string;
  profileId: string;
  correlationId: string;
  taskType: string;
  title: string;
  assignedAgentId: AgentId;
  status: TaskStatus;
  progress: number;
  resultSummary: string;
  errorCategory: string;
  errorMessage: string;
  retryCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Article {
  id: string;
  ownerId: string;
  workspaceId: string;
  profileId: string;
  title: string;
  subtitle: string;
  slug: string;
  contentType: ArticleContentType;
  language: LanguageCode;
  transparencyLabel: string;
  summary: string;
  content: string;
  seoTitle: string;
  metaDescription: string;
  tags: string[];
  status: ArticleStatus;
  currentVersion: number;
  versionHash: string;
  sources: SourceRef[];
  claims: ArticleClaim[];
  originalityNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArticleVersion {
  id: string;
  ownerId: string;
  workspaceId: string;
  articleId: string;
  versionNumber: number;
  versionHash: string;
  title: string;
  content: string;
  changeNote: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface MediaPlatform {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  domain: string;
  country: string;
  language: string;
  category: string;
  platformType: PlatformType;
  submissionMethod: SubmissionMethod;
  costStatus: CostStatus;
  accountRequired: boolean;
  contentPolicy: string;
  policyUrl: string;
  officialApi: boolean;
  autoPublishSupported: boolean;
  editorialApprovalRequired: boolean;
  maxLength: number;
  verifiedAt: string;
  verificationStatus: 'verified' | 'needs_verification' | 'policy_restricted';
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConnectedAccount {
  id: string;
  ownerId: string;
  workspaceId: string;
  platformId: string;
  platformName: string;
  connectorType: ConnectorType;
  accountLabel: string;
  endpointUrl: string;
  status: 'connected' | 'disconnected' | 'error';
  lastVerifiedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicationRequest {
  id: string;
  ownerId: string;
  workspaceId: string;
  articleId: string;
  articleTitle: string;
  versionNumber: number;
  versionHash: string;
  platformId: string;
  platformName: string;
  submissionMethod: string;
  costStatus: string;
  transparencyLabel: string;
  sharedDataSummary: string;
  payloadHash: string;
  status: PublicationStatus;
  approvalDecision: ApprovalDecision;
  approvedVersionHash: string;
  approvedBy: string;
  approvedAt: string;
  submissionId: string;
  publishedUrl: string;
  editorNotes: string;
  errorCode: string;
  errorMessage: string;
  retryCount: number;
  idempotencyKey: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SeoCheck {
  id: string;
  ownerId: string;
  workspaceId: string;
  publicationRequestId: string;
  publishedUrl: string;
  profileId: string;
  indexStatus: SeoIndexStatus;
  source: string;
  httpStatus: number;
  impressions: number;
  clicks: number;
  queryNotes: string;
  checkedAt: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  ownerId: string;
  workspaceId: string;
  actorType: 'user' | 'agent' | 'system';
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export interface VirtualOfficeAgentState {
  id: AgentId;
  name: string;
  roleTitle: string;
  department: string;
  roomId: RoomId;
  description: string;
  capabilities: string[];
  accentColor: string;
  status: AgentAnimationState;
  activeTaskId: string | null;
  activeTaskTitle: string | null;
  progress: number;
  lastActivityAt: string | null;
  lastResultSummary: string | null;
  recentTasks: {
    taskId: string;
    title: string;
    status: TaskStatus;
    startedAt: string;
    endedAt?: string;
    summary?: string;
  }[];
}

export interface OfficeRoomDefinition {
  id: RoomId;
  name: string;
  shortName: string;
  purpose: string;
  center: [number, number, number];
  size: [number, number];
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  accentHex: string;
}

export interface RealtimeTaskEvent {
  id: string;
  workspaceId: string;
  taskId: string;
  correlationId: string;
  agentId: AgentId;
  eventType:
    | 'task.created'
    | 'task.assigned'
    | 'task.started'
    | 'task.progress'
    | 'task.waiting_input'
    | 'task.waiting_approval'
    | 'task.completed'
    | 'task.failed'
    | 'task.cancelled'
    | 'agent.state_changed';
  status: TaskStatus;
  animationState: AgentAnimationState;
  progress: number;
  title: string;
  message: string;
  timestamp: string;
  result?: unknown;
}

export type NavSection =
  | 'overview'
  | 'workspace'
  | 'virtual_office'
  | 'knowledge'
  | 'article_studio'
  | 'media_discovery'
  | 'approval_center'
  | 'publications'
  | 'seo_monitoring'
  | 'integrations'
  | 'settings';
