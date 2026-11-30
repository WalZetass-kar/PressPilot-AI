import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  AgentId,
  ArticleClaim,
  ArticleContentType,
  ArticleStatus,
  ApprovalDecision,
  ConnectorType,
  CostStatus,
  DocumentStatus,
  FactCategory,
  LanguageCode,
  PlatformType,
  ProfileVisibility,
  PublicationStatus,
  SensitivityLevel,
  SeoIndexStatus,
  SourceRef,
  SubmissionMethod,
  TaskStatus,
  VerificationStatus,
} from '../types/presspilot';

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function getOwnerId(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Pengguna belum terautentikasi.');
  return uid;
}

function clampStr(val: string | undefined, max: number): string {
  return (val || '').slice(0, max);
}

// --- Workspaces ---
export async function createWorkspaceDoc(params: { name: string; language: LanguageCode }): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('ws');
  const path = `workspaces/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', id), {
      ownerId,
      name: clampStr(params.name.trim() || 'PressPilot Workspace', 120),
      language: params.language,
      approvalMode: 'approval_required',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateWorkspaceDoc(workspaceId: string, params: { name: string; language: LanguageCode }) {
  const path = `workspaces/${workspaceId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      name: clampStr(params.name.trim(), 120),
      language: params.language,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Profiles ---
export async function createProfileDoc(
  workspaceId: string,
  params: {
    displayName: string;
    headline: string;
    bio: string;
    visibility: ProfileVisibility;
    websiteUrl: string;
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('prof');
  const path = `workspaces/${workspaceId}/profiles/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'profiles', id), {
      ownerId,
      workspaceId,
      displayName: clampStr(params.displayName.trim(), 120),
      headline: clampStr(params.headline.trim(), 240),
      bio: clampStr(params.bio.trim(), 4000),
      visibility: params.visibility,
      websiteUrl: clampStr(params.websiteUrl.trim(), 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateProfileDoc(
  workspaceId: string,
  profileId: string,
  params: {
    displayName: string;
    headline: string;
    bio: string;
    visibility: ProfileVisibility;
    websiteUrl: string;
  }
) {
  const path = `workspaces/${workspaceId}/profiles/${profileId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'profiles', profileId), {
      displayName: clampStr(params.displayName.trim(), 120),
      headline: clampStr(params.headline.trim(), 240),
      bio: clampStr(params.bio.trim(), 4000),
      visibility: params.visibility,
      websiteUrl: clampStr(params.websiteUrl.trim(), 500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProfileDoc(workspaceId: string, profileId: string) {
  const path = `workspaces/${workspaceId}/profiles/${profileId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'profiles', profileId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Knowledge Documents ---
export async function createDocumentDoc(
  workspaceId: string,
  params: {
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
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('doc');
  const path = `workspaces/${workspaceId}/documents/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'documents', id), {
      ownerId,
      workspaceId,
      profileId: params.profileId,
      fileName: clampStr(params.fileName, 240),
      mimeType: clampStr(params.mimeType || 'text/plain', 120),
      sizeBytes: Math.min(26214400, Math.max(0, params.sizeBytes || 0)),
      sensitivity: params.sensitivity,
      status: params.status,
      extractedText: clampStr(params.extractedText, 50000),
      summary: clampStr(params.summary, 3000),
      sourceUrl: clampStr(params.sourceUrl, 1000),
      piiFlags: params.piiFlags.slice(0, 30).map((f) => clampStr(f, 200)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateDocumentDoc(
  workspaceId: string,
  documentId: string,
  updates: Partial<{
    fileName: string;
    sensitivity: SensitivityLevel;
    status: DocumentStatus;
    extractedText: string;
    summary: string;
    piiFlags: string[];
  }>
) {
  const path = `workspaces/${workspaceId}/documents/${documentId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.fileName !== undefined) clean.fileName = clampStr(updates.fileName, 240);
    if (updates.sensitivity !== undefined) clean.sensitivity = updates.sensitivity;
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.extractedText !== undefined) clean.extractedText = clampStr(updates.extractedText, 50000);
    if (updates.summary !== undefined) clean.summary = clampStr(updates.summary, 3000);
    if (updates.piiFlags !== undefined) clean.piiFlags = updates.piiFlags.slice(0, 30);
    await updateDoc(doc(db, 'workspaces', workspaceId, 'documents', documentId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteDocumentDoc(workspaceId: string, documentId: string) {
  const path = `workspaces/${workspaceId}/documents/${documentId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'documents', documentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Knowledge Facts ---
export async function createFactDoc(
  workspaceId: string,
  params: {
    profileId: string;
    documentId: string;
    factText: string;
    category: FactCategory;
    sourceReference: string;
    verificationStatus: VerificationStatus;
    sensitivity: SensitivityLevel;
    conflictNotes?: string;
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('fact');
  const path = `workspaces/${workspaceId}/facts/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'facts', id), {
      ownerId,
      workspaceId,
      profileId: params.profileId,
      documentId: clampStr(params.documentId, 128),
      factText: clampStr(params.factText, 2000),
      category: params.category,
      sourceReference: clampStr(params.sourceReference, 500),
      verificationStatus: params.verificationStatus,
      sensitivity: params.sensitivity,
      conflictNotes: clampStr(params.conflictNotes, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateFactDoc(
  workspaceId: string,
  factId: string,
  updates: Partial<{
    factText: string;
    category: FactCategory;
    sourceReference: string;
    verificationStatus: VerificationStatus;
    sensitivity: SensitivityLevel;
    conflictNotes: string;
  }>
) {
  const path = `workspaces/${workspaceId}/facts/${factId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'facts', factId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFactDoc(workspaceId: string, factId: string) {
  const path = `workspaces/${workspaceId}/facts/${factId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'facts', factId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Conversations & Messages ---
export async function createConversationDoc(
  workspaceId: string,
  params: { profileId: string; title: string; agentId: AgentId }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('conv');
  const path = `workspaces/${workspaceId}/conversations/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'conversations', id), {
      ownerId,
      workspaceId,
      profileId: clampStr(params.profileId, 128),
      title: clampStr(params.title || 'Percakapan Baru', 200),
      agentId: params.agentId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createMessageDoc(
  workspaceId: string,
  conversationId: string,
  params: {
    role: 'user' | 'assistant' | 'system';
    content: string;
    agentId: string;
    sources?: SourceRef[];
    warnings?: string[];
    taskId?: string;
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('msg');
  const path = `workspaces/${workspaceId}/conversations/${conversationId}/messages/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'conversations', conversationId, 'messages', id), {
      ownerId,
      workspaceId,
      conversationId,
      role: params.role,
      content: clampStr(params.content, 30000),
      agentId: clampStr(params.agentId, 64),
      sources: (params.sources || []).slice(0, 30),
      warnings: (params.warnings || []).slice(0, 20),
      taskId: clampStr(params.taskId, 128),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'workspaces', workspaceId, 'conversations', conversationId), {
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMessageDoc(
  workspaceId: string,
  conversationId: string,
  messageId: string
) {
  const path = `workspaces/${workspaceId}/conversations/${conversationId}/messages/${messageId}`;
  try {
    await deleteDoc(
      doc(db, 'workspaces', workspaceId, 'conversations', conversationId, 'messages', messageId)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteConversationDoc(workspaceId: string, conversationId: string) {
  const ownerId = getOwnerId();
  const path = `workspaces/${workspaceId}/conversations/${conversationId}`;
  try {
    const msgQuery = query(
      collection(db, 'workspaces', workspaceId, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', ownerId),
      where('workspaceId', '==', workspaceId),
      where('conversationId', '==', conversationId)
    );
    const snap = await getDocs(msgQuery);
    if (!snap.empty) {
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'conversations', conversationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Articles & Immutable Versions ---
export async function createArticleWithVersion(
  workspaceId: string,
  params: {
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
    versionHash: string;
    sources: SourceRef[];
    claims: ArticleClaim[];
    originalityNote: string;
    changeNote?: string;
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('art');
  const path = `workspaces/${workspaceId}/articles/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'articles', id), {
      ownerId,
      workspaceId,
      profileId: params.profileId,
      title: clampStr(params.title, 240),
      subtitle: clampStr(params.subtitle, 400),
      slug: clampStr(params.slug || id, 200),
      contentType: params.contentType,
      language: params.language,
      transparencyLabel: clampStr(params.transparencyLabel || 'Artikel Kontributor', 120),
      summary: clampStr(params.summary, 1500),
      content: clampStr(params.content, 80000),
      seoTitle: clampStr(params.seoTitle, 160),
      metaDescription: clampStr(params.metaDescription, 320),
      tags: params.tags.slice(0, 15).map((t) => clampStr(t, 40)),
      status: 'draft' as ArticleStatus,
      currentVersion: 1,
      versionHash: clampStr(params.versionHash, 128),
      sources: params.sources.slice(0, 40),
      claims: params.claims.slice(0, 60),
      originalityNote: clampStr(params.originalityNote, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const verId = makeSafeId('ver');
    await setDoc(doc(db, 'workspaces', workspaceId, 'articles', id, 'versions', verId), {
      ownerId,
      workspaceId,
      articleId: id,
      versionNumber: 1,
      versionHash: clampStr(params.versionHash, 128),
      title: clampStr(params.title, 240),
      content: clampStr(params.content, 80000),
      changeNote: clampStr(params.changeNote || 'Versi awal dibuat', 400),
      createdBy: ownerId,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateArticleWithNewVersion(
  workspaceId: string,
  articleId: string,
  params: {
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
    newVersionNumber: number;
    versionHash: string;
    sources: SourceRef[];
    claims: ArticleClaim[];
    originalityNote: string;
    changeNote: string;
  }
) {
  const ownerId = getOwnerId();
  const path = `workspaces/${workspaceId}/articles/${articleId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'articles', articleId), {
      title: clampStr(params.title, 240),
      subtitle: clampStr(params.subtitle, 400),
      slug: clampStr(params.slug, 200),
      contentType: params.contentType,
      language: params.language,
      transparencyLabel: clampStr(params.transparencyLabel, 120),
      summary: clampStr(params.summary, 1500),
      content: clampStr(params.content, 80000),
      seoTitle: clampStr(params.seoTitle, 160),
      metaDescription: clampStr(params.metaDescription, 320),
      tags: params.tags.slice(0, 15),
      status: params.status,
      currentVersion: params.newVersionNumber,
      versionHash: clampStr(params.versionHash, 128),
      sources: params.sources.slice(0, 40),
      claims: params.claims.slice(0, 60),
      originalityNote: clampStr(params.originalityNote, 1000),
      updatedAt: serverTimestamp(),
    });

    const verId = makeSafeId('ver');
    await setDoc(doc(db, 'workspaces', workspaceId, 'articles', articleId, 'versions', verId), {
      ownerId,
      workspaceId,
      articleId,
      versionNumber: params.newVersionNumber,
      versionHash: clampStr(params.versionHash, 128),
      title: clampStr(params.title, 240),
      content: clampStr(params.content, 80000),
      changeNote: clampStr(params.changeNote, 400),
      createdBy: ownerId,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Media Platforms ---
export async function createMediaPlatformDoc(
  workspaceId: string,
  params: {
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
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('plat');
  const path = `workspaces/${workspaceId}/media_platforms/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'media_platforms', id), {
      ownerId,
      workspaceId,
      name: clampStr(params.name, 140),
      domain: clampStr(params.domain, 200),
      country: clampStr(params.country, 64),
      language: clampStr(params.language, 32),
      category: clampStr(params.category, 120),
      platformType: params.platformType,
      submissionMethod: params.submissionMethod,
      costStatus: params.costStatus,
      accountRequired: Boolean(params.accountRequired),
      contentPolicy: clampStr(params.contentPolicy, 2000),
      policyUrl: clampStr(params.policyUrl, 500),
      officialApi: Boolean(params.officialApi),
      autoPublishSupported: Boolean(params.autoPublishSupported),
      editorialApprovalRequired: Boolean(params.editorialApprovalRequired),
      maxLength: Math.max(0, Math.min(500000, params.maxLength || 15000)),
      verifiedAt: clampStr(params.verifiedAt, 64),
      verificationStatus: params.verificationStatus,
      notes: clampStr(params.notes, 1500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMediaPlatformDoc(workspaceId: string, platformId: string) {
  const path = `workspaces/${workspaceId}/media_platforms/${platformId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'media_platforms', platformId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Connected Accounts (metadata only, secrets live encrypted on server) ---
export async function createConnectedAccountDoc(
  workspaceId: string,
  params: {
    accountId: string;
    platformId: string;
    platformName: string;
    connectorType: ConnectorType;
    accountLabel: string;
    endpointUrl: string;
    lastVerifiedAt: string;
  }
) {
  const ownerId = getOwnerId();
  const path = `workspaces/${workspaceId}/connected_accounts/${params.accountId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'connected_accounts', params.accountId), {
      ownerId,
      workspaceId,
      platformId: params.platformId,
      platformName: clampStr(params.platformName, 140),
      connectorType: params.connectorType,
      accountLabel: clampStr(params.accountLabel, 160),
      endpointUrl: clampStr(params.endpointUrl, 500),
      status: 'connected',
      lastVerifiedAt: clampStr(params.lastVerifiedAt, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteConnectedAccountDoc(workspaceId: string, accountId: string) {
  const path = `workspaces/${workspaceId}/connected_accounts/${accountId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'connected_accounts', accountId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Publication Requests (Approval-Gated) ---
export async function createPublicationRequestDoc(
  workspaceId: string,
  params: {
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
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('pubreq');
  const idempotencyKey = makeSafeId('idemp');
  const path = `workspaces/${workspaceId}/publication_requests/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'publication_requests', id), {
      ownerId,
      workspaceId,
      articleId: params.articleId,
      articleTitle: clampStr(params.articleTitle, 240),
      versionNumber: params.versionNumber,
      versionHash: clampStr(params.versionHash, 128),
      platformId: params.platformId,
      platformName: clampStr(params.platformName, 140),
      submissionMethod: clampStr(params.submissionMethod, 64),
      costStatus: clampStr(params.costStatus, 64),
      transparencyLabel: clampStr(params.transparencyLabel, 120),
      sharedDataSummary: clampStr(params.sharedDataSummary, 1500),
      payloadHash: clampStr(params.payloadHash, 128),
      status: 'pending_approval' as PublicationStatus,
      approvalDecision: 'pending' as ApprovalDecision,
      approvedVersionHash: '',
      approvedBy: '',
      approvedAt: '',
      submissionId: '',
      publishedUrl: '',
      editorNotes: '',
      errorCode: '',
      errorMessage: '',
      retryCount: 0,
      idempotencyKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePublicationApprovalDoc(
  workspaceId: string,
  requestId: string,
  params: {
    status: PublicationStatus;
    approvalDecision: ApprovalDecision;
    approvedVersionHash: string;
    approvedBy: string;
    approvedAt: string;
    editorNotes?: string;
  }
) {
  const path = `workspaces/${workspaceId}/publication_requests/${requestId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'publication_requests', requestId), {
      status: params.status,
      approvalDecision: params.approvalDecision,
      approvedVersionHash: clampStr(params.approvedVersionHash, 128),
      approvedBy: clampStr(params.approvedBy, 128),
      approvedAt: clampStr(params.approvedAt, 64),
      editorNotes: clampStr(params.editorNotes || '', 1500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePublicationOutcomeDoc(
  workspaceId: string,
  requestId: string,
  params: {
    status: PublicationStatus;
    submissionId: string;
    publishedUrl: string;
    editorNotes: string;
    errorCode: string;
    errorMessage: string;
    retryCount: number;
  }
) {
  const path = `workspaces/${workspaceId}/publication_requests/${requestId}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'publication_requests', requestId), {
      status: params.status,
      submissionId: clampStr(params.submissionId, 160),
      publishedUrl: clampStr(params.publishedUrl, 1000),
      editorNotes: clampStr(params.editorNotes, 1500),
      errorCode: clampStr(params.errorCode, 80),
      errorMessage: clampStr(params.errorMessage, 1000),
      retryCount: Math.min(20, Math.max(0, params.retryCount)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- SEO Checks ---
export async function createSeoCheckDoc(
  workspaceId: string,
  params: {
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
  }
): Promise<string> {
  const ownerId = getOwnerId();
  const id = makeSafeId('seo');
  const path = `workspaces/${workspaceId}/seo_checks/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'seo_checks', id), {
      ownerId,
      workspaceId,
      publicationRequestId: clampStr(params.publicationRequestId, 128),
      publishedUrl: clampStr(params.publishedUrl, 1000),
      profileId: clampStr(params.profileId, 128),
      indexStatus: params.indexStatus,
      source: clampStr(params.source, 120),
      httpStatus: Math.max(0, Math.min(599, params.httpStatus)),
      impressions: Math.max(0, params.impressions),
      clicks: Math.max(0, params.clicks),
      queryNotes: clampStr(params.queryNotes, 1500),
      checkedAt: clampStr(params.checkedAt, 64),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Immutable Audit Logs ---
export async function appendAuditLog(
  workspaceId: string,
  params: {
    actorType: 'user' | 'agent' | 'system';
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  }
) {
  const ownerId = getOwnerId();
  const id = makeSafeId('aud');
  const path = `workspaces/${workspaceId}/audit_logs/${id}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'audit_logs', id), {
      ownerId,
      workspaceId,
      actorType: params.actorType,
      actorId: clampStr(params.actorId, 128),
      action: clampStr(params.action, 120),
      targetType: clampStr(params.targetType, 80),
      targetId: clampStr(params.targetId, 128),
      summary: clampStr(params.summary, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- AI Task Persistence ---
export async function upsertTaskDoc(
  workspaceId: string,
  taskId: string,
  params: {
    profileId: string;
    correlationId: string;
    taskType: string;
    title: string;
    assignedAgentId: AgentId;
    status: TaskStatus;
    progress: number;
    resultSummary: string;
    errorCategory?: string;
    errorMessage?: string;
    retryCount?: number;
  }
) {
  const ownerId = getOwnerId();
  const path = `workspaces/${workspaceId}/tasks/${taskId}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'tasks', taskId), {
      ownerId,
      workspaceId,
      profileId: clampStr(params.profileId, 128),
      correlationId: clampStr(params.correlationId, 128),
      taskType: clampStr(params.taskType, 80),
      title: clampStr(params.title, 240),
      assignedAgentId: params.assignedAgentId,
      status: params.status,
      progress: Math.min(100, Math.max(0, params.progress)),
      resultSummary: clampStr(params.resultSummary, 4000),
      errorCategory: clampStr(params.errorCategory, 80),
      errorMessage: clampStr(params.errorMessage, 1000),
      retryCount: params.retryCount || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking fallback if task already exists; update fields
    try {
      await updateDoc(doc(db, 'workspaces', workspaceId, 'tasks', taskId), {
        status: params.status,
        progress: Math.min(100, Math.max(0, params.progress)),
        resultSummary: clampStr(params.resultSummary, 4000),
        errorCategory: clampStr(params.errorCategory, 80),
        errorMessage: clampStr(params.errorMessage, 1000),
        retryCount: params.retryCount || 0,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

export function workspaceCollectionRef(workspaceId: string, sub: string) {
  return collection(db, 'workspaces', workspaceId, sub);
}
