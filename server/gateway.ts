import crypto from 'crypto';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  requireFirebaseAuth,
  type AuthenticatedRequest,
} from './core/auth.ts';
import { createRateLimiter } from './core/security.ts';
import { eventBus } from './core/eventBus.ts';
import { virtualOfficeService } from './services/virtual-office/officeService.ts';
import { taskQueue } from './services/ai-orchestrator/taskQueue.ts';
import {
  runAgentChat,
  runAnalystReportAgent,
  runEditorRevisionAgent,
  runFactCheckerAgent,
  runJournalistAgent,
  runLegalPolicyReviewAgent,
  runMediaDiscoveryAgent,
  runResearchAgent,
  type WorkspaceContextPayload,
} from './services/agents/agentService.ts';
import {
  MAX_UPLOAD_BYTES,
  processPublicUrlIngestion,
  processUploadedDocument,
} from './services/knowledge/knowledgeService.ts';
import { connectorEngine } from './services/connectors/connectorEngine.ts';
import { approvalService } from './services/approval/approvalService.ts';
import {
  generateUserSitemapXml,
  getSearchConsoleConfigStatus,
  inspectPublishedUrl,
} from './services/seo/seoService.ts';
import type { AgentId, ArticleContentType, ConnectorType } from '../src/types/presspilot.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const workspaceContextSchema = z.object({
  profileName: z.string().min(1).max(160),
  profileHeadline: z.string().max(300).default(''),
  profileBio: z.string().max(5000).default(''),
  language: z.enum(['id', 'en']).default('id'),
  approvedFacts: z
    .array(
      z.object({
        id: z.string(),
        factText: z.string(),
        category: z.string(),
        sourceReference: z.string().default(''),
        verificationStatus: z.string().default('unverified'),
      })
    )
    .default([]),
  documentSummaries: z
    .array(
      z.object({
        fileName: z.string(),
        summary: z.string(),
        sensitivity: z.string(),
      })
    )
    .default([]),
  stats: z
    .object({
      articlesCount: z.number(),
      pendingApprovals: z.number(),
      publishedCount: z.number(),
      platformsCount: z.number(),
    })
    .optional(),
});

export function createApiGatewayRouter() {
  const router = express.Router();

  // Correlation ID middleware
  router.use((req: AuthenticatedRequest, res, next) => {
    req.correlationId = `req_${crypto.randomBytes(6).toString('hex')}`;
    res.setHeader('X-Correlation-Id', req.correlationId);
    next();
  });

  // Public health check (no secrets exposed)
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'presspilot-api-gateway',
      microservices: [
        'auth-service',
        'knowledge-service',
        'ai-orchestrator',
        'agents-service',
        'media-connector-engine',
        'approval-gate',
        'seo-monitoring',
        'virtual-office-telemetry',
      ],
      aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      timestamp: new Date().toISOString(),
    });
  });

  // Protect all /api/v1/* routes with Firebase ID Token verification + rate limiting
  router.use(requireFirebaseAuth);
  router.use(createRateLimiter(90, 60_000));

  // --- 1. Auth & Identity Microservice ---
  router.get('/me', (req: AuthenticatedRequest, res) => {
    res.json({
      user: req.user,
      correlationId: req.correlationId,
    });
  });

  // --- 2. Knowledge Base Microservice ---
  router.post('/knowledge/upload', upload.single('file'), async (req: AuthenticatedRequest, res) => {
    try {
      const workspaceId = String(req.body.workspaceId || '').trim();
      const profileId = String(req.body.profileId || '').trim();
      const profileName = String(req.body.profileName || 'Profil Pengguna').trim();
      if (!workspaceId || !profileId || !req.file) {
        return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'workspaceId, profileId, dan file wajib disediakan.' } });
      }

      const task = taskQueue.enqueue({
        workspaceId,
        userId: req.user!.uid,
        profileId,
        taskType: 'knowledge_ingestion',
        title: `Ekstraksi dokumen: ${req.file.originalname}`,
        assignedAgentId: 'researcher',
        initialAnimation: 'reading',
        worker: async (ctx) => {
          ctx.reportProgress(35, `Membaca dan memindai PII pada ${req.file!.originalname}...`, 'reading', 'legal_reviewer');
          const result = await processUploadedDocument({
            workspaceId,
            profileName,
            fileName: req.file!.originalname,
            mimeType: req.file!.mimetype,
            buffer: req.file!.buffer,
          });
          ctx.reportProgress(85, `Berhasil mengekstrak ${result.facts.length} kandidat fakta terstruktur.`, 'thinking');
          return {
            summary: `Dokumen "${req.file!.originalname}" diproses: ${result.facts.length} fakta diekstrak, ${result.piiFlags.length} peringatan privasi.`,
            data: result,
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({
        error: {
          code: 'UPLOAD_FAILED',
          message: err instanceof Error ? err.message : 'Gagal memproses unggahan dokumen.',
        },
      });
    }
  });

  router.post('/knowledge/url', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        profileId: z.string().min(1),
        profileName: z.string().min(1),
        url: z.string().url(),
      });
      const parsed = schema.parse(req.body);

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: parsed.profileId,
        taskType: 'url_ingestion',
        title: `Ekstraksi tautan publik: ${parsed.url}`,
        assignedAgentId: 'researcher',
        initialAnimation: 'reading',
        worker: async (ctx) => {
          ctx.reportProgress(40, `Mengambil konten URL publik secara aman (SSRF-guarded)...`, 'reading');
          const result = await processPublicUrlIngestion({
            profileName: parsed.profileName,
            url: parsed.url,
          });
          ctx.reportProgress(85, `Menyusun ${result.facts.length} kandidat fakta dari tautan.`, 'thinking');
          return {
            summary: `URL "${result.title}" diproses: ${result.facts.length} fakta diekstrak.`,
            data: result,
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({
        error: {
          code: 'URL_INGESTION_FAILED',
          message: err instanceof Error ? err.message : 'Gagal memproses URL.',
        },
      });
    }
  });

  // --- 3. Chat & AI Orchestrator Microservice ---
  router.post('/chat', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        profileId: z.string().default(''),
        agentId: z
          .enum([
            'ceo',
            'researcher',
            'journalist',
            'editor',
            'fact_checker',
            'media_relations',
            'publication_scout',
            'seo_specialist',
            'data_analyst',
            'legal_reviewer',
          ])
          .default('ceo'),
        message: z.string().min(1).max(8000),
        history: z
          .array(
            z.object({
              role: z.enum(['user', 'assistant']),
              content: z.string(),
            })
          )
          .default([]),
        context: workspaceContextSchema,
      });

      const parsed = schema.parse(req.body);
      const taskId = `chat_${crypto.randomBytes(6).toString('hex')}`;
      const correlationId = req.correlationId || taskId;

      virtualOfficeService.updateAgentForTask({
        workspaceId: parsed.workspaceId,
        agentId: parsed.agentId as AgentId,
        taskId,
        correlationId,
        title: `Percakapan: ${parsed.message.slice(0, 60)}`,
        status: 'running',
        animationState:
          parsed.agentId === 'researcher' || parsed.agentId === 'publication_scout'
            ? 'reading'
            : 'thinking',
        progress: 35,
        eventType: 'task.started',
        message: `Memproses instruksi chat pengguna...`,
      });

      try {
        const result = await runAgentChat({
          agentId: parsed.agentId as AgentId,
          history: parsed.history,
          userMessage: parsed.message,
          context: parsed.context as WorkspaceContextPayload,
        });

        virtualOfficeService.updateAgentForTask({
          workspaceId: parsed.workspaceId,
          agentId: parsed.agentId as AgentId,
          taskId,
          correlationId,
          title: `Percakapan: ${parsed.message.slice(0, 60)}`,
          status: 'completed',
          animationState: 'completed',
          progress: 100,
          eventType: 'task.completed',
          message: 'Respons percakapan selesai dikirim.',
          resultSummary: result.reply.slice(0, 180),
        });

        return res.json({ taskId, ...result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menghubungi AI Agent.';
        virtualOfficeService.updateAgentForTask({
          workspaceId: parsed.workspaceId,
          agentId: parsed.agentId as AgentId,
          taskId,
          correlationId,
          title: `Percakapan: ${parsed.message.slice(0, 60)}`,
          status: 'failed',
          animationState: 'error',
          progress: 50,
          eventType: 'task.failed',
          message: msg,
        });
        throw err;
      }
    } catch (err) {
      return res.status(500).json({
        error: {
          code: 'CHAT_FAILED',
          message: err instanceof Error ? err.message : 'Gagal memproses pesan chat.',
        },
      });
    }
  });

  // --- 4. Background Tasks Microservice ---
  router.get('/tasks', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    if (!workspaceId) return res.status(400).json({ error: { code: 'MISSING_WORKSPACE', message: 'workspaceId wajib.' } });
    return res.json({ tasks: taskQueue.listTasks(workspaceId) });
  });

  router.get('/tasks/:taskId', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    const task = taskQueue.getTask(workspaceId, String(req.params.taskId));
    if (!task) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tugas tidak ditemukan.' } });
    return res.json({ task });
  });

  router.post('/tasks/:taskId/cancel', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.body?.workspaceId || req.query.workspaceId || '');
    const task = taskQueue.cancelTask(workspaceId, String(req.params.taskId));
    if (!task) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tugas tidak ditemukan.' } });
    return res.json({ task });
  });

  router.get('/tasks/:taskId/events', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    const task = taskQueue.getTask(workspaceId, String(req.params.taskId));
    if (!task) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tugas tidak ditemukan.' } });
    return res.json({ events: task.events });
  });

  // --- 5. Research & Article Studio Microservice ---
  router.post('/research', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        profileId: z.string().default(''),
        topic: z.string().min(3).max(500),
        context: workspaceContextSchema,
      });
      const parsed = schema.parse(req.body);

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: parsed.profileId,
        taskType: 'research',
        title: `Riset sumber publik: ${parsed.topic.slice(0, 70)}`,
        assignedAgentId: 'researcher',
        initialAnimation: 'reading',
        worker: async (ctx) => {
          ctx.reportProgress(30, 'Menelusuri sumber publik primer dengan Google Search Grounding...', 'reading', 'ceo');
          const brief = await runResearchAgent({
            topic: parsed.topic,
            context: parsed.context as WorkspaceContextPayload,
          });
          ctx.reportProgress(90, `Ditemukan ${brief.sources.length} sumber dan ${brief.factsFound.length} poin fakta.`, 'thinking');
          return {
            summary: `Research Brief selesai: ${brief.sources.length} sumber publik & ${brief.recommendedAngles.length} rekomendasi sudut pandang.`,
            data: brief,
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : 'Invalid request' } });
    }
  });

  router.post('/articles/generate', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        profileId: z.string().min(1),
        instruction: z.string().min(3).max(1500),
        contentType: z
          .enum([
            'personal_profile',
            'feature_story',
            'experience',
            'technology',
            'project',
            'opinion',
            'press_release',
            'contributor',
            'case_study',
          ])
          .default('contributor'),
        count: z.number().int().min(1).max(5).default(1),
        researchContext: z.string().max(15000).optional(),
        existingTitles: z.array(z.string()).default([]),
        context: workspaceContextSchema,
      });
      const parsed = schema.parse(req.body);

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: parsed.profileId,
        taskType: 'article_generation',
        title: `Menulis ${parsed.count} artikel: ${parsed.instruction.slice(0, 60)}`,
        assignedAgentId: 'journalist',
        initialAnimation: 'typing',
        worker: async (ctx) => {
          ctx.reportProgress(25, 'Menyusun Editorial Plan & memetakan sudut pandang unik...', 'meeting', 'ceo');
          const result = await runJournalistAgent({
            instruction: parsed.instruction,
            contentType: parsed.contentType as ArticleContentType,
            count: parsed.count,
            researchContext: parsed.researchContext,
            existingTitles: parsed.existingTitles,
            context: parsed.context as WorkspaceContextPayload,
          });
          ctx.reportProgress(80, `Menghasilkan ${result.articles.length} draft artikel & memvalidasi klaim awal...`, 'typing', 'fact_checker');

          const articlesWithHashes = result.articles.map((art) => ({
            ...art,
            versionHash: approvalService.computeHashes({
              articleId: 'draft',
              title: art.title,
              subtitle: art.subtitle,
              content: art.content,
              transparencyLabel: art.transparencyLabel,
              versionNumber: 1,
              platformId: 'none',
              submissionMethod: 'none',
              sharedDataSummary: '',
            }).versionHash,
          }));

          return {
            summary: `Editorial Plan & ${articlesWithHashes.length} draft artikel orisinal selesai dibuat.`,
            data: { editorialPlan: result.editorialPlan, articles: articlesWithHashes },
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : 'Invalid request' } });
    }
  });

  router.post('/articles/fact-check', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        profileId: z.string().default(''),
        title: z.string().min(1),
        content: z.string().min(1),
        context: workspaceContextSchema,
      });
      const parsed = schema.parse(req.body);

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: parsed.profileId,
        taskType: 'fact_check',
        title: `Fact-checking: ${parsed.title.slice(0, 60)}`,
        assignedAgentId: 'fact_checker',
        initialAnimation: 'reading',
        worker: async (ctx) => {
          ctx.reportProgress(35, 'Membandingkan setiap klaim terhadap Knowledge Base terverifikasi...', 'reading', 'legal_reviewer');
          const result = await runFactCheckerAgent({
            title: parsed.title,
            content: parsed.content,
            context: parsed.context as WorkspaceContextPayload,
          });
          const unverifiedCount = result.claims.filter((c) => !c.publishable).length;
          return {
            summary: `Fact-check selesai (Risiko: ${result.overallRisk}). ${result.claims.length} klaim diperiksa, ${unverifiedCount} perlu konfirmasi.`,
            data: result,
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : 'Invalid request' } });
    }
  });

  router.post('/articles/revise', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        profileId: z.string().default(''),
        articleId: z.string().min(1),
        title: z.string().min(1),
        subtitle: z.string().default(''),
        content: z.string().min(1),
        instruction: z.string().min(3).max(1000),
        existingTitles: z.array(z.string()).default([]),
        context: workspaceContextSchema,
      });
      const parsed = schema.parse(req.body);

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: parsed.profileId,
        taskType: 'article_revision',
        title: `Revisi editorial: ${parsed.title.slice(0, 60)}`,
        assignedAgentId: 'editor',
        initialAnimation: 'typing',
        worker: async (ctx) => {
          ctx.reportProgress(35, 'Memeriksa struktur, kejelasan, dan kemiripan internal...', 'reading');
          const revised = await runEditorRevisionAgent({
            title: parsed.title,
            subtitle: parsed.subtitle,
            content: parsed.content,
            instruction: parsed.instruction,
            existingTitles: parsed.existingTitles,
            context: parsed.context as WorkspaceContextPayload,
          });
          // Any revision invalidates prior server-side approvals for this article!
          const invalidatedIds = approvalService.invalidateApprovalsForArticle(parsed.workspaceId, parsed.articleId);
          return {
            summary: `Revisi selesai: ${revised.changeNote}`,
            data: { ...revised, invalidatedRequestIds: invalidatedIds },
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : 'Invalid request' } });
    }
  });

  // --- 6. Media Discovery & Connectors Microservice ---
  router.post('/media/discover', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        query: z.string().min(2).max(400),
        country: z.string().max(64).optional(),
        language: z.string().max(32).optional(),
        category: z.string().max(120).optional(),
        freeOnly: z.boolean().optional(),
        preferNoLogin: z.boolean().optional(),
        assignedAgentId: z.enum(['media_relations', 'publication_scout']).optional(),
      });
      const parsed = schema.parse(req.body);
      const targetAgent: 'media_relations' | 'publication_scout' =
        parsed.assignedAgentId ||
        (parsed.freeOnly || parsed.preferNoLogin ? 'publication_scout' : 'media_relations');

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: '',
        taskType: 'media_discovery',
        title:
          targetAgent === 'publication_scout'
            ? `Scout Gratis & Tanpa Login: ${parsed.query.slice(0, 55)}`
            : `Media Discovery: ${parsed.query.slice(0, 60)}`,
        assignedAgentId: targetAgent,
        initialAnimation: 'reading',
        worker: async (ctx) => {
          ctx.reportProgress(
            35,
            targetAgent === 'publication_scout'
              ? 'Menelusuri tempat publikasi baru gratis & tanpa login...'
              : 'Mencari dan memverifikasi pedoman kontributor platform...',
            'reading',
            targetAgent === 'publication_scout' ? 'media_relations' : 'researcher'
          );
          const result = await runMediaDiscoveryAgent({
            ...parsed,
            agentId: targetAgent,
          });
          const noLoginCount = result.platforms.filter((p) => !p.accountRequired).length;
          return {
            summary: `Ditemukan ${result.platforms.length} platform media (${noLoginCount} tanpa login) terklasifikasi secara transparan.`,
            data: result,
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : 'Invalid request' } });
    }
  });

  router.get('/connectors', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    res.json({
      capabilities: connectorEngine.listCapabilities(),
      connectedAccounts: workspaceId ? connectorEngine.listSafeAccounts(workspaceId) : [],
    });
  });

  router.post('/connectors/:connectorType/connect', async (req: AuthenticatedRequest, res) => {
    try {
      const connectorType = z.enum(['wordpress', 'devto', 'blogger', 'manual']).parse(req.params.connectorType);
      const schema = z.object({
        workspaceId: z.string().min(1),
        platformId: z.string().min(1),
        platformName: z.string().min(1),
        credentials: z.object({
          endpointUrl: z.string().optional(),
          apiKey: z.string().optional(),
          username: z.string().optional(),
          applicationPassword: z.string().optional(),
          oauthAccessToken: z.string().optional(),
          blogId: z.string().optional(),
        }),
      });
      const parsed = schema.parse(req.body);

      const result = await connectorEngine.connectAccount({
        workspaceId: parsed.workspaceId,
        platformId: parsed.platformId,
        platformName: parsed.platformName,
        connectorType: connectorType as ConnectorType,
        credentials: parsed.credentials,
      });

      if (!result.ok) {
        return res.status(400).json({ error: { code: 'CONNECTOR_VERIFICATION_FAILED', message: result.message } });
      }
      return res.json(result);
    } catch (err) {
      return res.status(400).json({
        error: { code: 'CONNECTOR_ERROR', message: err instanceof Error ? err.message : 'Gagal menghubungkan konektor.' },
      });
    }
  });

  router.delete('/connected-accounts/:accountId', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || req.body?.workspaceId || '');
    const removed = connectorEngine.disconnectAccount(workspaceId, String(req.params.accountId));
    return res.json({ disconnected: removed });
  });

  // --- 7. Approval Center & Server-Enforced Publishing Microservice ---
  router.post('/approvals/compute-hash', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        articleId: z.string().min(1),
        title: z.string().min(1),
        subtitle: z.string().default(''),
        content: z.string().default(''),
        transparencyLabel: z.string().min(1),
        versionNumber: z.number().int().min(1),
        platformId: z.string().min(1),
        submissionMethod: z.string().min(1),
        sharedDataSummary: z.string().default(''),
      });
      const parsed = schema.parse(req.body);
      return res.json(approvalService.computeHashes(parsed));
    } catch (err) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: err instanceof Error ? err.message : 'Invalid input' } });
    }
  });

  router.post('/approvals/legal-review', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        articleTitle: z.string().min(1),
        content: z.string().min(1),
        transparencyLabel: z.string().min(1),
        platformName: z.string().min(1),
        platformPolicy: z.string().default(''),
        unverifiedClaimsCount: z.number().int().min(0).default(0),
      });
      const parsed = schema.parse(req.body);
      const review = await runLegalPolicyReviewAgent(parsed);
      return res.json({ review });
    } catch (err) {
      return res.status(500).json({ error: { code: 'REVIEW_FAILED', message: err instanceof Error ? err.message : 'Review failed' } });
    }
  });

  router.post('/approvals/:requestId/decision', (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        articleId: z.string().min(1),
        versionNumber: z.number().int().min(1),
        versionHash: z.string().min(1),
        platformId: z.string().min(1),
        payloadHash: z.string().min(1),
        decision: z.enum(['approved', 'revision_requested', 'rejected', 'cancelled']),
        notes: z.string().max(1000).optional(),
      });
      const parsed = schema.parse(req.body);
      const record = approvalService.recordDecision({
        workspaceId: parsed.workspaceId,
        requestId: String(req.params.requestId),
        articleId: parsed.articleId,
        versionNumber: parsed.versionNumber,
        versionHash: parsed.versionHash,
        platformId: parsed.platformId,
        payloadHash: parsed.payloadHash,
        decision: parsed.decision,
        userId: req.user!.uid,
        notes: parsed.notes,
      });
      return res.json({ approval: record });
    } catch (err) {
      return res.status(400).json({ error: { code: 'APPROVAL_ERROR', message: err instanceof Error ? err.message : 'Invalid decision' } });
    }
  });

  router.post('/approvals/invalidate-article', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.body?.workspaceId || '');
    const articleId = String(req.body?.articleId || '');
    if (!workspaceId || !articleId) {
      return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'workspaceId dan articleId wajib.' } });
    }
    const invalidatedRequestIds = approvalService.invalidateApprovalsForArticle(workspaceId, articleId);
    return res.json({ invalidatedRequestIds });
  });

  router.post('/publication-requests/:requestId/submit', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        idempotencyKey: z.string().min(1),
        articleId: z.string().min(1),
        versionNumber: z.number().int().min(1),
        platformId: z.string().min(1),
        submissionMethod: z.string().min(1),
        sharedDataSummary: z.string().default(''),
        connectorType: z.enum(['wordpress', 'devto', 'blogger', 'manual']),
        accountId: z.string().optional(),
        article: z.object({
          title: z.string().min(1),
          subtitle: z.string().default(''),
          content: z.string().min(1),
          summary: z.string().default(''),
          slug: z.string().default(''),
          tags: z.array(z.string()).default([]),
          transparencyLabel: z.string().min(1),
          publishStatus: z.enum(['draft', 'publish']).default('draft'),
        }),
      });

      const parsed = schema.parse(req.body);
      const requestId = String(req.params.requestId);

      virtualOfficeService.updateAgentForTask({
        workspaceId: parsed.workspaceId,
        agentId: 'media_relations',
        taskId: requestId,
        correlationId: req.correlationId || requestId,
        title: `Pengiriman publikasi: ${parsed.article.title.slice(0, 55)}`,
        status: 'running',
        animationState: 'typing',
        progress: 45,
        eventType: 'task.started',
        message: 'Memverifikasi hash persetujuan & menghubungi konektor publikasi...',
      });

      const result = await approvalService.executeApprovedSubmission({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        requestId,
        idempotencyKey: parsed.idempotencyKey,
        articleId: parsed.articleId,
        versionNumber: parsed.versionNumber,
        platformId: parsed.platformId,
        submissionMethod: parsed.submissionMethod,
        sharedDataSummary: parsed.sharedDataSummary,
        connectorType: parsed.connectorType as ConnectorType,
        accountId: parsed.accountId,
        article: parsed.article,
      });

      virtualOfficeService.updateAgentForTask({
        workspaceId: parsed.workspaceId,
        agentId: 'media_relations',
        taskId: requestId,
        correlationId: req.correlationId || requestId,
        title: `Pengiriman publikasi: ${parsed.article.title.slice(0, 55)}`,
        status: result.allowed && result.outcome?.ok ? 'completed' : 'failed',
        animationState: result.allowed && result.outcome?.ok ? 'completed' : 'error',
        progress: 100,
        eventType: result.allowed && result.outcome?.ok ? 'task.completed' : 'task.failed',
        message: result.outcome?.responseSummary || result.message || 'Pengiriman selesai.',
      });

      if (!result.allowed) {
        return res.status(result.httpStatus).json({
          error: { code: result.code, message: result.message },
        });
      }

      return res.status(result.httpStatus).json({
        outcome: result.outcome,
        idempotentReplay: Boolean(result.idempotentReplay),
      });
    } catch (err) {
      return res.status(400).json({
        error: { code: 'SUBMISSION_ERROR', message: err instanceof Error ? err.message : 'Gagal memproses pengiriman.' },
      });
    }
  });

  // --- 8. SEO & Search Presence Monitoring Microservice ---
  router.get('/seo/gsc-status', (_req, res) => {
    res.json(getSearchConsoleConfigStatus());
  });

  router.post('/seo/inspect', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        publishedUrl: z.string().url(),
      });
      const parsed = schema.parse(req.body);
      const taskId = `seo_${crypto.randomBytes(5).toString('hex')}`;

      virtualOfficeService.updateAgentForTask({
        workspaceId: parsed.workspaceId,
        agentId: 'seo_specialist',
        taskId,
        correlationId: req.correlationId || taskId,
        title: `Inspeksi URL: ${parsed.publishedUrl.slice(0, 55)}`,
        status: 'running',
        animationState: 'reading',
        progress: 50,
        eventType: 'task.started',
        message: 'Memeriksa ketersediaan HTTP, canonical, dan meta robots...',
      });

      const inspection = await inspectPublishedUrl(parsed.publishedUrl);

      virtualOfficeService.updateAgentForTask({
        workspaceId: parsed.workspaceId,
        agentId: 'seo_specialist',
        taskId,
        correlationId: req.correlationId || taskId,
        title: `Inspeksi URL: ${parsed.publishedUrl.slice(0, 55)}`,
        status: 'completed',
        animationState: 'completed',
        progress: 100,
        eventType: 'task.completed',
        message: inspection.queryNotes,
        resultSummary: `HTTP ${inspection.httpStatus} · Status: ${inspection.indexStatus}`,
      });

      return res.json({ inspection });
    } catch (err) {
      return res.status(400).json({
        error: { code: 'SEO_INSPECT_FAILED', message: err instanceof Error ? err.message : 'URL inspection failed' },
      });
    }
  });

  router.post('/seo/sitemap', (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      urls: z.array(z.object({ loc: z.string().url(), lastmod: z.string().optional() })).max(500),
    });
    const parsed = schema.parse(req.body);
    const xml = generateUserSitemapXml(parsed.urls);
    return res.json({ xml });
  });

  // --- 9. Executive Analytics Report Microservice ---
  router.post('/reports/executive', async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        workspaceId: z.string().min(1),
        workspaceName: z.string().min(1),
        profileName: z.string().min(1),
        metrics: z.object({
          profilesCount: z.number(),
          documentsCount: z.number(),
          factsCount: z.number(),
          verifiedFactsCount: z.number(),
          articlesCount: z.number(),
          pendingApprovalsCount: z.number(),
          publishedCount: z.number(),
          failedCount: z.number(),
          connectorsCount: z.number(),
          seoChecksCount: z.number(),
        }),
      });
      const parsed = schema.parse(req.body);

      const task = taskQueue.enqueue({
        workspaceId: parsed.workspaceId,
        userId: req.user!.uid,
        profileId: '',
        taskType: 'executive_report',
        title: `Menyusun Laporan Eksekutif Newsroom`,
        assignedAgentId: 'data_analyst',
        initialAnimation: 'thinking',
        worker: async (ctx) => {
          ctx.reportProgress(40, 'Menganalisis metrik publikasi aktual workspace...', 'thinking', 'ceo');
          const result = await runAnalystReportAgent(parsed);
          return {
            summary: 'Laporan Eksekutif Newsroom selesai disusun.',
            data: result,
          };
        },
      });

      return res.status(202).json({ taskId: task.id, correlationId: task.correlationId, task });
    } catch (err) {
      return res.status(400).json({ error: { code: 'REPORT_ERROR', message: err instanceof Error ? err.message : 'Invalid request' } });
    }
  });

  // --- 10. Virtual Office State & Telemetry Microservice ---
  router.get('/virtual-office/state', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    if (!workspaceId) return res.status(400).json({ error: { code: 'MISSING_WORKSPACE', message: 'workspaceId wajib.' } });
    return res.json({
      rooms: virtualOfficeService.getRooms(),
      agents: virtualOfficeService.getAgents(workspaceId),
      events: eventBus.getRecentEvents(workspaceId),
      tasks: taskQueue.listTasks(workspaceId),
    });
  });

  router.get('/virtual-office/agents', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    if (!workspaceId) return res.status(400).json({ error: { code: 'MISSING_WORKSPACE', message: 'workspaceId wajib.' } });
    return res.json({ agents: virtualOfficeService.getAgents(workspaceId) });
  });

  router.get('/virtual-office/agents/:agentId', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    const agent = virtualOfficeService.getAgent(workspaceId, String(req.params.agentId) as AgentId);
    if (!agent) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Agent tidak ditemukan.' } });
    return res.json({ agent });
  });

  router.get('/virtual-office/events', (req: AuthenticatedRequest, res) => {
    const workspaceId = String(req.query.workspaceId || '');
    if (!workspaceId) return res.status(400).json({ error: { code: 'MISSING_WORKSPACE', message: 'workspaceId wajib.' } });
    return res.json({ events: eventBus.getRecentEvents(workspaceId) });
  });

  return router;
}
