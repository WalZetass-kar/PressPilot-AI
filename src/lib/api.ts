import { auth } from './firebase';

export async function getAuthHeaders(isJson = true): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  const token = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export async function apiRequest<T>(
  endpoint: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    formData?: FormData;
  } = {}
): Promise<T> {
  const isJson = !options.formData;
  const headers = await getAuthHeaders(isJson);

  const res = await fetch(`/api/v1${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.formData
      ? options.formData
      : options.body !== undefined
      ? JSON.stringify(options.body)
      : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string } })?.error?.message ||
      `Permintaan API gagal (${res.status}).`;
    const err = new Error(msg) as Error & { code?: string; status?: number };
    err.code = (data as { error?: { code?: string } })?.error?.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export interface PolledTask {
  id: string;
  status: string;
  progress: number;
  resultSummary: string;
  result?: unknown;
  errorCategory?: string;
  errorMessage?: string;
  events: Array<{
    eventType: string;
    progress: number;
    message: string;
    timestamp: string;
  }>;
}

export async function pollTaskUntilDone<T = unknown>(
  workspaceId: string,
  taskId: string,
  onProgress?: (task: PolledTask) => void
): Promise<{ task: PolledTask; result: T }> {
  const maxPolls = 180;
  for (let i = 0; i < maxPolls; i++) {
    const { task } = await apiRequest<{ task: PolledTask }>(
      `/tasks/${encodeURIComponent(taskId)}?workspaceId=${encodeURIComponent(workspaceId)}`
    );
    onProgress?.(task);

    if (task.status === 'completed') {
      return { task, result: task.result as T };
    }
    if (task.status === 'failed') {
      throw new Error(task.errorMessage || 'Tugas gagal dijalankan.');
    }
    if (task.status === 'cancelled') {
      throw new Error('Tugas dibatalkan.');
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  throw new Error('Batas waktu pemantauan tugas tercapai.');
}

export function buildWebSocketUrl(token: string, workspaceId: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/events?token=${encodeURIComponent(token)}&workspaceId=${encodeURIComponent(workspaceId)}`;
}
