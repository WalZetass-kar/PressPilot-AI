import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ConnectorType } from '../../../src/types/presspilot.ts';
import {
  computeArticleVersionHash,
  computeSubmissionPayloadHash,
  resolveConfinedPath,
} from '../../core/security.ts';
import {
  connectorEngine,
  type ArticleSubmissionPayload,
  type SubmissionOutcome,
} from '../connectors/connectorEngine.ts';

const APPROVAL_VAULT_DIR = path.resolve(process.cwd(), '.private_storage', '_vault');
const APPROVAL_VAULT_FILE = resolveConfinedPath(APPROVAL_VAULT_DIR, 'approvals.json');

export interface ServerApprovalRecord {
  approvalId: string;
  workspaceId: string;
  requestId: string;
  articleId: string;
  versionNumber: number;
  versionHash: string;
  platformId: string;
  payloadHash: string;
  decision: 'approved' | 'revision_requested' | 'rejected' | 'cancelled' | 'invalidated';
  approvedBy: string;
  approvedAt: string;
  notes: string;
}

interface ExecutedSubmissionRecord {
  idempotencyKey: string;
  outcome: SubmissionOutcome;
  executedAt: string;
}

/**
 * Server-side Approval Enforcement Gate.
 * Strictly guarantees that NO external publication can execute without a valid,
 * unrevoked approval cryptographically bound to the exact article versionHash,
 * destination platformId, and payloadHash.
 */
class ApprovalService {
  // Keyed by `${workspaceId}:${requestId}`
  private approvals = new Map<string, ServerApprovalRecord>();
  // Keyed by `${workspaceId}:${idempotencyKey}` for strict idempotent retries
  private executedSubmissions = new Map<string, ExecutedSubmissionRecord>();

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(APPROVAL_VAULT_FILE)) return;
      const raw = fs.readFileSync(APPROVAL_VAULT_FILE, 'utf8');
      const parsed = JSON.parse(raw) as {
        approvals?: Array<[string, ServerApprovalRecord]>;
        executedSubmissions?: Array<[string, ExecutedSubmissionRecord]>;
      };
      if (Array.isArray(parsed.approvals)) {
        for (const [k, v] of parsed.approvals) {
          if (k && v) this.approvals.set(k, v);
        }
      }
      if (Array.isArray(parsed.executedSubmissions)) {
        for (const [k, v] of parsed.executedSubmissions) {
          if (k && v) this.executedSubmissions.set(k, v);
        }
      }
    } catch (err) {
      console.error('Failed to load approval store from disk:', err);
    }
  }

  private saveToDisk() {
    try {
      fs.mkdirSync(APPROVAL_VAULT_DIR, { recursive: true, mode: 0o700 });
      const data = JSON.stringify(
        {
          approvals: Array.from(this.approvals.entries()),
          executedSubmissions: Array.from(this.executedSubmissions.entries()),
        },
        null,
        2
      );
      const tmpFile = `${APPROVAL_VAULT_FILE}.tmp`;
      fs.writeFileSync(tmpFile, data, { mode: 0o600 });
      fs.renameSync(tmpFile, APPROVAL_VAULT_FILE);
    } catch (err) {
      console.error('Failed to persist approval store to disk:', err);
    }
  }

  computeHashes(params: {
    articleId: string;
    title: string;
    subtitle: string;
    content: string;
    transparencyLabel: string;
    versionNumber: number;
    platformId: string;
    submissionMethod: string;
    sharedDataSummary: string;
  }) {
    const versionHash = computeArticleVersionHash({
      title: params.title,
      subtitle: params.subtitle,
      content: params.content,
      transparencyLabel: params.transparencyLabel,
      versionNumber: params.versionNumber,
    });
    const payloadHash = computeSubmissionPayloadHash({
      articleId: params.articleId,
      versionHash,
      platformId: params.platformId,
      submissionMethod: params.submissionMethod,
      sharedDataSummary: params.sharedDataSummary,
    });
    return { versionHash, payloadHash };
  }

  recordDecision(params: {
    workspaceId: string;
    requestId: string;
    articleId: string;
    versionNumber: number;
    versionHash: string;
    platformId: string;
    payloadHash: string;
    decision: 'approved' | 'revision_requested' | 'rejected' | 'cancelled';
    userId: string;
    notes?: string;
  }): ServerApprovalRecord {
    const record: ServerApprovalRecord = {
      approvalId: `apr_${crypto.randomBytes(6).toString('hex')}`,
      workspaceId: params.workspaceId,
      requestId: params.requestId,
      articleId: params.articleId,
      versionNumber: params.versionNumber,
      versionHash: params.versionHash,
      platformId: params.platformId,
      payloadHash: params.payloadHash,
      decision: params.decision,
      approvedBy: params.userId,
      approvedAt: new Date().toISOString(),
      notes: params.notes || '',
    };
    this.approvals.set(`${params.workspaceId}:${params.requestId}`, record);
    this.saveToDisk();
    return record;
  }

  invalidateApprovalsForArticle(workspaceId: string, articleId: string): string[] {
    const invalidatedRequestIds: string[] = [];
    for (const [key, rec] of this.approvals.entries()) {
      if (rec.workspaceId === workspaceId && rec.articleId === articleId && rec.decision === 'approved') {
        rec.decision = 'invalidated';
        rec.notes = 'Dibatalkan otomatis karena artikel diubah setelah persetujuan.';
        this.approvals.set(key, rec);
        invalidatedRequestIds.push(rec.requestId);
      }
    }
    if (invalidatedRequestIds.length > 0) {
      this.saveToDisk();
    }
    return invalidatedRequestIds;
  }

  getApproval(workspaceId: string, requestId: string): ServerApprovalRecord | null {
    return this.approvals.get(`${workspaceId}:${requestId}`) || null;
  }

  /**
   * Hard Server-Side Submission Gate.
   * Rejects any attempt to publish without an active, hash-matched approval record.
   */
  async executeApprovedSubmission(params: {
    workspaceId: string;
    userId: string;
    requestId: string;
    idempotencyKey: string;
    articleId: string;
    versionNumber: number;
    platformId: string;
    submissionMethod: string;
    sharedDataSummary: string;
    connectorType: ConnectorType;
    accountId?: string;
    article: ArticleSubmissionPayload;
  }): Promise<{
    allowed: boolean;
    httpStatus: number;
    code?: string;
    message?: string;
    outcome?: SubmissionOutcome;
    idempotentReplay?: boolean;
  }> {
    // 1. Verify server-side approval record exists and is approved
    const approval = this.approvals.get(`${params.workspaceId}:${params.requestId}`);
    if (!approval) {
      return {
        allowed: false,
        httpStatus: 403,
        code: 'APPROVAL_REQUIRED',
        message:
          'Ditolak oleh server: Belum ada persetujuan (Approval) yang sah untuk pengajuan publikasi ini.',
      };
    }

    if (approval.decision !== 'approved') {
      return {
        allowed: false,
        httpStatus: 409,
        code: 'APPROVAL_NOT_ACTIVE',
        message: `Ditolak oleh server: Status persetujuan saat ini "${approval.decision}". Diperlukan persetujuan ulang.`,
      };
    }

    // 2. Recompute cryptographic hashes from exact outgoing article & target to prevent post-approval tampering
    const { versionHash, payloadHash } = this.computeHashes({
      articleId: params.articleId,
      title: params.article.title,
      subtitle: params.article.subtitle,
      content: params.article.content,
      transparencyLabel: params.article.transparencyLabel,
      versionNumber: params.versionNumber,
      platformId: params.platformId,
      submissionMethod: params.submissionMethod,
      sharedDataSummary: params.sharedDataSummary,
    });

    if (
      approval.articleId !== params.articleId ||
      approval.platformId !== params.platformId ||
      approval.versionHash !== versionHash ||
      approval.payloadHash !== payloadHash
    ) {
      approval.decision = 'invalidated';
      this.saveToDisk();
      return {
        allowed: false,
        httpStatus: 409,
        code: 'APPROVAL_HASH_MISMATCH',
        message:
          'Ditolak oleh server: Versi artikel, platform tujuan, atau payload berubah setelah disetujui. Approval telah dibatalkan secara otomatis dan harus diminta ulang.',
      };
    }

    // 3. Enforce strict idempotency so retries never create duplicate external articles
    const idempKey = `${params.workspaceId}:${params.idempotencyKey}`;
    const existingExec = this.executedSubmissions.get(idempKey);
    if (existingExec && existingExec.outcome.ok) {
      return {
        allowed: true,
        httpStatus: 200,
        outcome: existingExec.outcome,
        idempotentReplay: true,
      };
    }

    // 4. Validate article with target connector adapter
    const adapter = connectorEngine.getAdapter(params.connectorType);
    const validation = adapter.validate_article(params.article);
    if (!validation.valid) {
      return {
        allowed: false,
        httpStatus: 422,
        code: 'ARTICLE_VALIDATION_FAILED',
        message: validation.errors.join(' '),
      };
    }

    // 5. Retrieve encrypted credentials from server vault (if official API connector)
    let creds = {};
    if (params.connectorType !== 'manual') {
      const account =
        (params.accountId
          ? { accountId: params.accountId }
          : connectorEngine.findConnectedAccountForPlatform(params.workspaceId, params.platformId)) || null;
      if (account) {
        creds = connectorEngine.getDecryptedCredentials(params.workspaceId, account.accountId) || {};
      }
    }

    // 6. Execute submission via modular adapter
    const outcome = await adapter.submit_article(params.article, creds);
    if (outcome.ok) {
      this.executedSubmissions.set(idempKey, {
        idempotencyKey: params.idempotencyKey,
        outcome,
        executedAt: new Date().toISOString(),
      });
      this.saveToDisk();
    }

    return {
      allowed: true,
      httpStatus: outcome.ok ? 200 : 502,
      outcome,
    };
  }
}

export const approvalService = new ApprovalService();
