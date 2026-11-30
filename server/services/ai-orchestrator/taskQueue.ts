import crypto from 'crypto';
import type {
  AgentAnimationState,
  AgentId,
  TaskStatus,
} from '../../../src/types/presspilot.ts';
import { virtualOfficeService } from '../virtual-office/officeService.ts';

export interface BackendTaskRecord {
  id: string;
  workspaceId: string;
  userId: string;
  profileId: string;
  correlationId: string;
  taskType: string;
  title: string;
  assignedAgentId: AgentId;
  status: TaskStatus;
  progress: number;
  resultSummary: string;
  result?: unknown;
  errorCategory: string;
  errorMessage: string;
  retryCount: number;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  events: Array<{
    eventType: string;
    progress: number;
    message: string;
    timestamp: string;
  }>;
}

export interface TaskContext {
  taskId: string;
  correlationId: string;
  isCancelled: () => boolean;
  reportProgress: (
    progress: number,
    message: string,
    animationState?: AgentAnimationState,
    collaboratorAgentId?: AgentId
  ) => void;
}

class BackgroundTaskQueue {
  private tasks = new Map<string, BackendTaskRecord>();
  private idempotencyIndex = new Map<string, string>();
  private cancelledIds = new Set<string>();
  private runningCount = 0;
  private maxConcurrency = 4;
  private queue: Array<() => Promise<void>> = [];

  getTask(workspaceId: string, taskId: string): BackendTaskRecord | undefined {
    const t = this.tasks.get(taskId);
    if (!t || t.workspaceId !== workspaceId) return undefined;
    return t;
  }

  listTasks(workspaceId: string): BackendTaskRecord[] {
    return Array.from(this.tasks.values())
      .filter((t) => t.workspaceId === workspaceId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 60);
  }

  cancelTask(workspaceId: string, taskId: string): BackendTaskRecord | null {
    const task = this.getTask(workspaceId, taskId);
    if (!task) return null;
    if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
      return task;
    }
    this.cancelledIds.add(taskId);
    task.status = 'cancelled';
    task.updatedAt = new Date().toISOString();
    task.events.push({
      eventType: 'task.cancelled',
      progress: task.progress,
      message: 'Tugas dibatalkan oleh pengguna.',
      timestamp: task.updatedAt,
    });
    virtualOfficeService.updateAgentForTask({
      workspaceId,
      agentId: task.assignedAgentId,
      taskId: task.id,
      correlationId: task.correlationId,
      title: task.title,
      status: 'cancelled',
      animationState: 'idle',
      progress: task.progress,
      eventType: 'task.cancelled',
      message: 'Tugas dibatalkan oleh pengguna.',
    });
    return task;
  }

  enqueue<T>(params: {
    workspaceId: string;
    userId: string;
    profileId: string;
    taskType: string;
    title: string;
    assignedAgentId: AgentId;
    initialAnimation?: AgentAnimationState;
    idempotencyKey?: string;
    timeoutMs?: number;
    worker: (ctx: TaskContext) => Promise<{ summary: string; data: T }>;
  }): BackendTaskRecord {
    if (params.idempotencyKey) {
      const existingId = this.idempotencyIndex.get(`${params.workspaceId}:${params.idempotencyKey}`);
      if (existingId && this.tasks.has(existingId)) {
        return this.tasks.get(existingId)!;
      }
    }

    const now = new Date().toISOString();
    const taskId = `tsk_${crypto.randomBytes(8).toString('hex')}`;
    const correlationId = `cor_${crypto.randomBytes(6).toString('hex')}`;
    const idempotencyKey = params.idempotencyKey || taskId;

    const record: BackendTaskRecord = {
      id: taskId,
      workspaceId: params.workspaceId,
      userId: params.userId,
      profileId: params.profileId,
      correlationId,
      taskType: params.taskType,
      title: params.title,
      assignedAgentId: params.assignedAgentId,
      status: 'queued',
      progress: 5,
      resultSummary: '',
      errorCategory: '',
      errorMessage: '',
      retryCount: 0,
      idempotencyKey,
      createdAt: now,
      updatedAt: now,
      events: [
        {
          eventType: 'task.created',
          progress: 5,
          message: `Tugas "${params.title}" dimasukkan ke antrean.`,
          timestamp: now,
        },
      ],
    };

    this.tasks.set(taskId, record);
    if (params.idempotencyKey) {
      this.idempotencyIndex.set(`${params.workspaceId}:${params.idempotencyKey}`, taskId);
    }

    virtualOfficeService.updateAgentForTask({
      workspaceId: params.workspaceId,
      agentId: params.assignedAgentId,
      taskId,
      correlationId,
      title: params.title,
      status: 'queued',
      animationState: 'thinking',
      progress: 5,
      eventType: 'task.created',
      message: `Tugas diterima oleh ${params.assignedAgentId}.`,
    });

    const execute = async () => {
      if (this.cancelledIds.has(taskId)) return;

      record.status = 'running';
      record.progress = 15;
      record.updatedAt = new Date().toISOString();
      record.events.push({
        eventType: 'task.started',
        progress: 15,
        message: 'Agent mulai memproses tugas.',
        timestamp: record.updatedAt,
      });

      const activeAnim = params.initialAnimation || 'typing';
      virtualOfficeService.updateAgentForTask({
        workspaceId: params.workspaceId,
        agentId: params.assignedAgentId,
        taskId,
        correlationId,
        title: params.title,
        status: 'running',
        animationState: activeAnim,
        progress: 15,
        eventType: 'task.started',
        message: 'Agent mulai memproses tugas.',
      });

      const ctx: TaskContext = {
        taskId,
        correlationId,
        isCancelled: () => this.cancelledIds.has(taskId),
        reportProgress: (progress, message, anim, collaborator) => {
          if (this.cancelledIds.has(taskId)) return;
          record.progress = Math.min(99, Math.max(record.progress, progress));
          record.updatedAt = new Date().toISOString();
          record.events.push({
            eventType: 'task.progress',
            progress: record.progress,
            message,
            timestamp: record.updatedAt,
          });
          virtualOfficeService.updateAgentForTask({
            workspaceId: params.workspaceId,
            agentId: params.assignedAgentId,
            taskId,
            correlationId,
            title: params.title,
            status: 'running',
            animationState: anim || activeAnim,
            progress: record.progress,
            eventType: 'task.progress',
            message,
          });
          if (collaborator && collaborator !== params.assignedAgentId) {
            virtualOfficeService.updateAgentForTask({
              workspaceId: params.workspaceId,
              agentId: collaborator,
              taskId,
              correlationId,
              title: `Koordinasi: ${params.title}`,
              status: 'running',
              animationState: 'collaborating',
              progress: record.progress,
              eventType: 'task.progress',
              message,
            });
          }
        },
      };

      const timeoutMs = params.timeoutMs || 120000;
      const runWithTimeout = () =>
        Promise.race([
          params.worker(ctx),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT: Tugas melebihi batas waktu eksekusi.')), timeoutMs)
          ),
        ]);

      try {
        const outcome = await runWithTimeout();
        if (this.cancelledIds.has(taskId)) return;

        record.status = 'completed';
        record.progress = 100;
        record.resultSummary = outcome.summary;
        record.result = outcome.data;
        record.updatedAt = new Date().toISOString();
        record.events.push({
          eventType: 'task.completed',
          progress: 100,
          message: outcome.summary,
          timestamp: record.updatedAt,
        });

        virtualOfficeService.updateAgentForTask({
          workspaceId: params.workspaceId,
          agentId: params.assignedAgentId,
          taskId,
          correlationId,
          title: params.title,
          status: 'completed',
          animationState: 'completed',
          progress: 100,
          eventType: 'task.completed',
          message: outcome.summary,
          resultSummary: outcome.summary,
          result: outcome.data,
        });
      } catch (err) {
        if (this.cancelledIds.has(taskId)) return;
        const msg = err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses tugas.';
        const category = msg.includes('TIMEOUT')
          ? 'timeout'
          : msg.includes('RATE_LIMIT') || msg.includes('429')
          ? 'rate_limit'
          : msg.includes('GEMINI_API_KEY') || msg.includes('API_KEY')
          ? 'ai_provider_error'
          : 'ai_provider_error';

        record.status = 'failed';
        record.errorCategory = category;
        record.errorMessage = msg.slice(0, 600);
        record.updatedAt = new Date().toISOString();
        record.events.push({
          eventType: 'task.failed',
          progress: record.progress,
          message: record.errorMessage,
          timestamp: record.updatedAt,
        });

        virtualOfficeService.updateAgentForTask({
          workspaceId: params.workspaceId,
          agentId: params.assignedAgentId,
          taskId,
          correlationId,
          title: params.title,
          status: 'failed',
          animationState: 'error',
          progress: record.progress,
          eventType: 'task.failed',
          message: record.errorMessage,
          resultSummary: `Gagal: ${record.errorMessage}`,
        });
      }
    };

    this.queue.push(execute);
    this.drain();
    return record;
  }

  private drain() {
    while (this.runningCount < this.maxConcurrency && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.runningCount++;
      job()
        .catch(() => {})
        .finally(() => {
          this.runningCount--;
          this.drain();
        });
    }
  }
}

export const taskQueue = new BackgroundTaskQueue();
