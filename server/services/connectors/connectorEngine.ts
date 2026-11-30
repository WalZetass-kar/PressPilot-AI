import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ConnectorType } from '../../../src/types/presspilot.ts';
import {
  assertSafePublicUrl,
  decryptSecret,
  encryptSecret,
  resolveConfinedPath,
} from '../../core/security.ts';

const CONNECTOR_VAULT_DIR = path.resolve(process.cwd(), '.private_storage', '_vault');
const CONNECTOR_VAULT_FILE = resolveConfinedPath(CONNECTOR_VAULT_DIR, 'connectors.json');

export interface ConnectorCredentialsInput {
  endpointUrl?: string;
  apiKey?: string;
  username?: string;
  applicationPassword?: string;
  oauthAccessToken?: string;
  blogId?: string;
}

export interface StoredConnectorRecord {
  accountId: string;
  workspaceId: string;
  platformId: string;
  platformName: string;
  connectorType: ConnectorType;
  accountLabel: string;
  endpointUrl: string;
  encryptedCredentials: string;
  status: 'connected' | 'disconnected' | 'error';
  lastVerifiedAt: string;
}

export interface ArticleSubmissionPayload {
  title: string;
  subtitle: string;
  content: string;
  summary: string;
  slug: string;
  tags: string[];
  transparencyLabel: string;
  publishStatus?: 'draft' | 'publish';
}

export interface ConnectorCapabilities {
  connectorType: ConnectorType;
  officialApi: boolean;
  supportsAutoPublish: boolean;
  supportsDraftSubmission: boolean;
  supportsStatusCheck: boolean;
  supportsImages: boolean;
  maxLength: number;
  authMethod: string;
  notes: string;
}

export interface SubmissionOutcome {
  ok: boolean;
  status: 'published' | 'submitted' | 'editorial_pending' | 'failed';
  submissionId: string;
  publishedUrl: string;
  responseSummary: string;
  manualPackage?: {
    platformName: string;
    instructions: string[];
    formattedTitle: string;
    formattedMarkdown: string;
    transparencyDisclosure: string;
    tags: string[];
  };
  errorCode?: string;
  errorMessage?: string;
}

export interface MediaConnectorAdapter {
  readonly connectorType: ConnectorType;
  get_capabilities(): ConnectorCapabilities;
  validate_connection(creds: ConnectorCredentialsInput): Promise<{ ok: boolean; label: string; message: string }>;
  validate_article(article: ArticleSubmissionPayload): { valid: boolean; errors: string[] };
  prepare_submission(article: ArticleSubmissionPayload): Record<string, unknown>;
  submit_article(
    article: ArticleSubmissionPayload,
    creds: ConnectorCredentialsInput
  ): Promise<SubmissionOutcome>;
  get_submission_status(
    submissionId: string,
    creds: ConnectorCredentialsInput
  ): Promise<{ status: string; publishedUrl?: string; notes: string }>;
  get_published_url(submissionId: string, creds: ConnectorCredentialsInput): Promise<string | null>;
  disconnect(accountId: string): Promise<void>;
}

function formatBodyWithTransparency(article: ArticleSubmissionPayload): string {
  const disclosure = `> *Transparansi Konten: ${article.transparencyLabel}*`;
  if (article.content.includes(article.transparencyLabel)) {
    return article.content;
  }
  return `${disclosure}\n\n${article.content}`;
}

class WordPressAdapter implements MediaConnectorAdapter {
  readonly connectorType: ConnectorType = 'wordpress';

  get_capabilities(): ConnectorCapabilities {
    return {
      connectorType: 'wordpress',
      officialApi: true,
      supportsAutoPublish: true,
      supportsDraftSubmission: true,
      supportsStatusCheck: true,
      supportsImages: true,
      maxLength: 200000,
      authMethod: 'WordPress Application Password / REST API v2 (HTTPS)',
      notes: 'Menggunakan endpoint resmi /wp-json/wp/v2/posts pada situs WordPress milik pengguna.',
    };
  }

  async validate_connection(creds: ConnectorCredentialsInput) {
    if (!creds.endpointUrl || !creds.username || !creds.applicationPassword) {
      return {
        ok: false,
        label: '',
        message: 'Endpoint WordPress, username, dan Application Password wajib diisi.',
      };
    }
    const safeUrl = await assertSafePublicUrl(creds.endpointUrl);
    const apiUrl = `${safeUrl.origin}${safeUrl.pathname.replace(/\/$/, '')}/wp-json/wp/v2/users/me`;
    const auth = Buffer.from(`${creds.username}:${creds.applicationPassword}`).toString('base64');

    const res = await fetch(apiUrl, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        label: safeUrl.hostname,
        message: `Gagal memverifikasi koneksi WordPress (HTTP ${res.status}). Periksa URL REST API dan Application Password.`,
      };
    }
    const data = (await res.json()) as { name?: string; slug?: string };
    return {
      ok: true,
      label: `${data.name || creds.username} @ ${safeUrl.hostname}`,
      message: 'Koneksi WordPress REST API v2 berhasil diverifikasi.',
    };
  }

  validate_article(article: ArticleSubmissionPayload) {
    const errors: string[] = [];
    if (!article.title.trim()) errors.push('Judul artikel wajib diisi.');
    if (article.content.trim().length < 100) errors.push('Konten artikel terlalu pendek (minimal 100 karakter).');
    return { valid: errors.length === 0, errors };
  }

  prepare_submission(article: ArticleSubmissionPayload) {
    return {
      title: article.title,
      content: formatBodyWithTransparency(article),
      excerpt: article.summary,
      slug: article.slug,
      status: article.publishStatus || 'draft',
    };
  }

  async submit_article(article: ArticleSubmissionPayload, creds: ConnectorCredentialsInput): Promise<SubmissionOutcome> {
    try {
      if (!creds.endpointUrl || !creds.username || !creds.applicationPassword) {
        return {
          ok: false,
          status: 'failed',
          submissionId: '',
          publishedUrl: '',
          responseSummary: 'Kredensial WordPress belum terhubung.',
          errorCode: 'CONNECTOR_AUTH_MISSING',
          errorMessage: 'Hubungkan akun WordPress terlebih dahulu di halaman Integrations.',
        };
      }
      const safeUrl = await assertSafePublicUrl(creds.endpointUrl);
      const apiUrl = `${safeUrl.origin}${safeUrl.pathname.replace(/\/$/, '')}/wp-json/wp/v2/posts`;
      const auth = Buffer.from(`${creds.username}:${creds.applicationPassword}`).toString('base64');
      const payload = this.prepare_submission(article);

      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => ({}))) as { id?: number; link?: string; message?: string; status?: string };
      if (!res.ok) {
        return {
          ok: false,
          status: 'failed',
          submissionId: '',
          publishedUrl: '',
          responseSummary: `WordPress menolak pengiriman (HTTP ${res.status}).`,
          errorCode: `WP_HTTP_${res.status}`,
          errorMessage: body.message || `HTTP ${res.status}`,
        };
      }

      const isPublished = body.status === 'publish';
      return {
        ok: true,
        status: isPublished ? 'published' : 'submitted',
        submissionId: String(body.id || ''),
        publishedUrl: body.link || '',
        responseSummary: isPublished
          ? `Artikel berhasil diterbitkan di WordPress (Post ID ${body.id}).`
          : `Artikel berhasil dikirim sebagai draft ke WordPress (Post ID ${body.id}).`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'failed',
        submissionId: '',
        publishedUrl: '',
        responseSummary: 'Kegagalan jaringan saat menghubungi WordPress.',
        errorCode: 'CONNECTOR_NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  async get_submission_status(submissionId: string, creds: ConnectorCredentialsInput) {
    if (!creds.endpointUrl || !submissionId) {
      return { status: 'unknown', notes: 'Endpoint atau Submission ID tidak tersedia.' };
    }
    const safeUrl = await assertSafePublicUrl(creds.endpointUrl);
    const apiUrl = `${safeUrl.origin}${safeUrl.pathname.replace(/\/$/, '')}/wp-json/wp/v2/posts/${encodeURIComponent(submissionId)}`;
    const auth = Buffer.from(`${creds.username || ''}:${creds.applicationPassword || ''}`).toString('base64');
    const res = await fetch(apiUrl, { headers: { Authorization: `Basic ${auth}` } });
    if (!res.ok) return { status: 'unknown', notes: `HTTP ${res.status}` };
    const data = (await res.json()) as { status?: string; link?: string };
    return {
      status: data.status === 'publish' ? 'published' : data.status || 'submitted',
      publishedUrl: data.link,
      notes: `Status WordPress saat ini: ${data.status || 'unknown'}`,
    };
  }

  async get_published_url(submissionId: string, creds: ConnectorCredentialsInput) {
    const status = await this.get_submission_status(submissionId, creds);
    return status.publishedUrl || null;
  }

  async disconnect() {}
}

class DevToAdapter implements MediaConnectorAdapter {
  readonly connectorType: ConnectorType = 'devto';

  get_capabilities(): ConnectorCapabilities {
    return {
      connectorType: 'devto',
      officialApi: true,
      supportsAutoPublish: true,
      supportsDraftSubmission: true,
      supportsStatusCheck: true,
      supportsImages: true,
      maxLength: 100000,
      authMethod: 'DEV Community Official API Key (api-key header)',
      notes: 'Menggunakan Forem / DEV API resmi (https://dev.to/api/articles). Maksimal 4 tag alfanumerik.',
    };
  }

  async validate_connection(creds: ConnectorCredentialsInput) {
    if (!creds.apiKey) {
      return { ok: false, label: '', message: 'API Key DEV Community wajib diisi.' };
    }
    const res = await fetch('https://dev.to/api/users/me', {
      headers: { 'api-key': creds.apiKey, Accept: 'application/vnd.forem.api-v1+json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        label: 'DEV Community',
        message: `Verifikasi API Key DEV Community gagal (HTTP ${res.status}).`,
      };
    }
    const data = (await res.json()) as { username?: string; name?: string };
    return {
      ok: true,
      label: `@${data.username || data.name || 'dev-user'} (DEV.to)`,
      message: 'Koneksi DEV Community API resmi terverifikasi.',
    };
  }

  validate_article(article: ArticleSubmissionPayload) {
    const errors: string[] = [];
    if (!article.title.trim()) errors.push('Judul artikel wajib diisi.');
    if (article.content.trim().length < 100) errors.push('Konten terlalu pendek.');
    return { valid: errors.length === 0, errors };
  }

  prepare_submission(article: ArticleSubmissionPayload) {
    const cleanTags = article.tags
      .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20))
      .filter(Boolean)
      .slice(0, 4);
    return {
      article: {
        title: article.title,
        published: article.publishStatus === 'publish',
        body_markdown: formatBodyWithTransparency(article),
        tags: cleanTags,
        description: article.summary.slice(0, 150),
      },
    };
  }

  async submit_article(article: ArticleSubmissionPayload, creds: ConnectorCredentialsInput): Promise<SubmissionOutcome> {
    try {
      if (!creds.apiKey) {
        return {
          ok: false,
          status: 'failed',
          submissionId: '',
          publishedUrl: '',
          responseSummary: 'API Key DEV Community belum terhubung.',
          errorCode: 'CONNECTOR_AUTH_MISSING',
          errorMessage: 'Hubungkan DEV Community API di halaman Integrations terlebih dahulu.',
        };
      }
      const payload = this.prepare_submission(article);
      const res = await fetch('https://dev.to/api/articles', {
        method: 'POST',
        headers: {
          'api-key': creds.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/vnd.forem.api-v1+json',
        },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: number; url?: string; error?: string; published?: boolean };
      if (!res.ok) {
        return {
          ok: false,
          status: 'failed',
          submissionId: '',
          publishedUrl: '',
          responseSummary: `DEV Community menolak pengiriman (HTTP ${res.status}).`,
          errorCode: `DEVTO_HTTP_${res.status}`,
          errorMessage: body.error || `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        status: body.published ? 'published' : 'submitted',
        submissionId: String(body.id || ''),
        publishedUrl: body.url || '',
        responseSummary: body.published
          ? `Artikel berhasil terbit di DEV Community (ID ${body.id}).`
          : `Draft artikel berhasil disimpan di DEV Community (ID ${body.id}).`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'failed',
        submissionId: '',
        publishedUrl: '',
        responseSummary: 'Gagal menghubungi DEV Community API.',
        errorCode: 'CONNECTOR_NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  async get_submission_status(submissionId: string, creds: ConnectorCredentialsInput) {
    if (!creds.apiKey || !submissionId) {
      return { status: 'unknown', notes: 'API Key atau ID tidak tersedia.' };
    }
    const res = await fetch(`https://dev.to/api/articles/${encodeURIComponent(submissionId)}`, {
      headers: { 'api-key': creds.apiKey },
    });
    if (!res.ok) return { status: 'unknown', notes: `HTTP ${res.status}` };
    const data = (await res.json()) as { published?: boolean; url?: string };
    return {
      status: data.published ? 'published' : 'submitted',
      publishedUrl: data.url,
      notes: data.published ? 'Terbit di DEV Community' : 'Masih berstatus draft di DEV Community',
    };
  }

  async get_published_url(submissionId: string, creds: ConnectorCredentialsInput) {
    const st = await this.get_submission_status(submissionId, creds);
    return st.publishedUrl || null;
  }

  async disconnect() {}
}

class BloggerAdapter implements MediaConnectorAdapter {
  readonly connectorType: ConnectorType = 'blogger';

  get_capabilities(): ConnectorCapabilities {
    return {
      connectorType: 'blogger',
      officialApi: true,
      supportsAutoPublish: true,
      supportsDraftSubmission: true,
      supportsStatusCheck: true,
      supportsImages: true,
      maxLength: 200000,
      authMethod: 'Google Blogger API v3 OAuth Bearer Token + Blog ID',
      notes: 'Menggunakan Google Blogger API v3 resmi. Memerlukan Blog ID dan OAuth Access Token yang sah.',
    };
  }

  async validate_connection(creds: ConnectorCredentialsInput) {
    if (!creds.blogId || !creds.oauthAccessToken) {
      return { ok: false, label: '', message: 'Blog ID dan OAuth Access Token Blogger wajib diisi.' };
    }
    const res = await fetch(
      `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(creds.blogId)}`,
      { headers: { Authorization: `Bearer ${creds.oauthAccessToken}` } }
    );
    if (!res.ok) {
      return {
        ok: false,
        label: `Blogger #${creds.blogId}`,
        message: `Verifikasi Blogger API gagal (HTTP ${res.status}).`,
      };
    }
    const data = (await res.json()) as { name?: string; url?: string };
    return {
      ok: true,
      label: `${data.name || 'Blogger'} (${data.url || creds.blogId})`,
      message: 'Koneksi Google Blogger API v3 terverifikasi.',
    };
  }

  validate_article(article: ArticleSubmissionPayload) {
    const errors: string[] = [];
    if (!article.title.trim()) errors.push('Judul artikel wajib diisi.');
    if (!article.content.trim()) errors.push('Isi artikel wajib diisi.');
    return { valid: errors.length === 0, errors };
  }

  prepare_submission(article: ArticleSubmissionPayload) {
    const htmlContent = formatBodyWithTransparency(article)
      .split(/\n\n+/)
      .map((p) => `<p>${p.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
      .join('\n');
    return {
      kind: 'blogger#post',
      title: article.title,
      content: htmlContent,
      labels: article.tags.slice(0, 10),
    };
  }

  async submit_article(article: ArticleSubmissionPayload, creds: ConnectorCredentialsInput): Promise<SubmissionOutcome> {
    try {
      if (!creds.blogId || !creds.oauthAccessToken) {
        return {
          ok: false,
          status: 'failed',
          submissionId: '',
          publishedUrl: '',
          responseSummary: 'Kredensial Google Blogger belum terhubung.',
          errorCode: 'CONNECTOR_AUTH_MISSING',
          errorMessage: 'Hubungkan Blogger API di halaman Integrations terlebih dahulu.',
        };
      }
      const isDraft = article.publishStatus !== 'publish';
      const payload = this.prepare_submission(article);
      const res = await fetch(
        `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(creds.blogId)}/posts?isDraft=${isDraft}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.oauthAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );
      const body = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
      if (!res.ok) {
        return {
          ok: false,
          status: 'failed',
          submissionId: '',
          publishedUrl: '',
          responseSummary: `Blogger API menolak pengiriman (HTTP ${res.status}).`,
          errorCode: `BLOGGER_HTTP_${res.status}`,
          errorMessage: body.error?.message || `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        status: isDraft ? 'submitted' : 'published',
        submissionId: body.id || '',
        publishedUrl: body.url || '',
        responseSummary: isDraft
          ? `Draft disimpan di Blogger (ID ${body.id}).`
          : `Artikel terbit di Blogger (ID ${body.id}).`,
      };
    } catch (err) {
      return {
        ok: false,
        status: 'failed',
        submissionId: '',
        publishedUrl: '',
        responseSummary: 'Gagal menghubungi Google Blogger API.',
        errorCode: 'CONNECTOR_NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  async get_submission_status(submissionId: string, creds: ConnectorCredentialsInput) {
    if (!creds.blogId || !creds.oauthAccessToken || !submissionId) {
      return { status: 'unknown', notes: 'Data koneksi Blogger tidak lengkap.' };
    }
    const res = await fetch(
      `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(creds.blogId)}/posts/${encodeURIComponent(submissionId)}`,
      { headers: { Authorization: `Bearer ${creds.oauthAccessToken}` } }
    );
    if (!res.ok) return { status: 'unknown', notes: `HTTP ${res.status}` };
    const data = (await res.json()) as { status?: string; url?: string };
    return {
      status: data.status === 'LIVE' ? 'published' : 'submitted',
      publishedUrl: data.url,
      notes: `Status Blogger: ${data.status || 'unknown'}`,
    };
  }

  async get_published_url(submissionId: string, creds: ConnectorCredentialsInput) {
    const st = await this.get_submission_status(submissionId, creds);
    return st.publishedUrl || null;
  }

  async disconnect() {}
}

class ManualPackageAdapter implements MediaConnectorAdapter {
  readonly connectorType: ConnectorType = 'manual';

  get_capabilities(): ConnectorCapabilities {
    return {
      connectorType: 'manual',
      officialApi: false,
      supportsAutoPublish: false,
      supportsDraftSubmission: false,
      supportsStatusCheck: false,
      supportsImages: true,
      maxLength: 100000,
      authMethod: 'Manual Submission Package (Tanpa Otomasi Tidak Sah)',
      notes:
        'Platform tidak menyediakan API publikasi resmi. PressPilot AI menyiapkan paket pengiriman manual yang siap disalin dan dikirim secara sah oleh pengguna.',
    };
  }

  async validate_connection() {
    return {
      ok: true,
      label: 'Manual Submission Package',
      message: 'Mode paket pengiriman manual siap digunakan.',
    };
  }

  validate_article(article: ArticleSubmissionPayload) {
    const errors: string[] = [];
    if (!article.title.trim()) errors.push('Judul artikel wajib diisi.');
    if (!article.content.trim()) errors.push('Isi artikel wajib diisi.');
    return { valid: errors.length === 0, errors };
  }

  prepare_submission(article: ArticleSubmissionPayload) {
    return {
      formattedTitle: article.title,
      formattedMarkdown: formatBodyWithTransparency(article),
      transparencyDisclosure: article.transparencyLabel,
      tags: article.tags,
    };
  }

  async submit_article(article: ArticleSubmissionPayload): Promise<SubmissionOutcome> {
    const packageId = `pkg_${crypto.randomBytes(6).toString('hex')}`;
    return {
      ok: true,
      status: 'editorial_pending',
      submissionId: packageId,
      publishedUrl: '',
      responseSummary:
        'Paket pengiriman manual telah disiapkan (status: editorial_pending). Platform ini tidak mendukung auto-publish via API resmi; kirimkan secara manual dan catat URL setelah terbit.',
      manualPackage: {
        platformName: 'Manual / Editorial Submission',
        instructions: [
          '1. Masuk ke akun kontributor Anda secara langsung pada platform tujuan.',
          '2. Salin judul, isi Markdown/teks, label transparansi, dan tag di bawah ini.',
          '3. Ikuti pedoman redaksi platform tanpa mengakali CAPTCHA atau batas akses.',
          '4. Setelah editor menyetujui dan artikel tayang, tempel URL publik di Publication Tracker.',
        ],
        formattedTitle: article.title,
        formattedMarkdown: formatBodyWithTransparency(article),
        transparencyDisclosure: article.transparencyLabel,
        tags: article.tags,
      },
    };
  }

  async get_submission_status() {
    return {
      status: 'editorial_pending',
      notes: 'Menunggu pengiriman manual dan peninjauan redaksi platform tujuan.',
    };
  }

  async get_published_url() {
    return null;
  }

  async disconnect() {}
}

class ConnectorEngine {
  private adapters = new Map<ConnectorType, MediaConnectorAdapter>();
  // Server-only encrypted credential vault keyed by `${workspaceId}:${accountId}`
  private vault = new Map<string, StoredConnectorRecord>();

  constructor() {
    this.register(new WordPressAdapter());
    this.register(new DevToAdapter());
    this.register(new BloggerAdapter());
    this.register(new ManualPackageAdapter());
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(CONNECTOR_VAULT_FILE)) return;
      const raw = fs.readFileSync(CONNECTOR_VAULT_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredConnectorRecord[];
      if (Array.isArray(parsed)) {
        for (const rec of parsed) {
          if (rec?.workspaceId && rec?.accountId) {
            this.vault.set(`${rec.workspaceId}:${rec.accountId}`, rec);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load connector vault from disk:', err);
    }
  }

  private saveToDisk() {
    try {
      fs.mkdirSync(CONNECTOR_VAULT_DIR, { recursive: true, mode: 0o700 });
      const data = JSON.stringify(Array.from(this.vault.values()), null, 2);
      const tmpFile = `${CONNECTOR_VAULT_FILE}.tmp`;
      fs.writeFileSync(tmpFile, data, { mode: 0o600 });
      fs.renameSync(tmpFile, CONNECTOR_VAULT_FILE);
    } catch (err) {
      console.error('Failed to persist connector vault to disk:', err);
    }
  }

  private register(adapter: MediaConnectorAdapter) {
    this.adapters.set(adapter.connectorType, adapter);
  }

  getAdapter(type: ConnectorType): MediaConnectorAdapter {
    return this.adapters.get(type) || this.adapters.get('manual')!;
  }

  listCapabilities(): ConnectorCapabilities[] {
    return Array.from(this.adapters.values()).map((a) => a.get_capabilities());
  }

  async connectAccount(params: {
    workspaceId: string;
    platformId: string;
    platformName: string;
    connectorType: ConnectorType;
    credentials: ConnectorCredentialsInput;
  }): Promise<{
    ok: boolean;
    accountId?: string;
    accountLabel?: string;
    endpointUrl?: string;
    lastVerifiedAt?: string;
    message: string;
  }> {
    const adapter = this.getAdapter(params.connectorType);
    const verification = await adapter.validate_connection(params.credentials);
    if (!verification.ok) {
      return { ok: false, message: verification.message };
    }

    const accountId = `acc_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const record: StoredConnectorRecord = {
      accountId,
      workspaceId: params.workspaceId,
      platformId: params.platformId,
      platformName: params.platformName,
      connectorType: params.connectorType,
      accountLabel: verification.label || params.platformName,
      endpointUrl: params.credentials.endpointUrl || '',
      encryptedCredentials: encryptSecret(JSON.stringify(params.credentials)),
      status: 'connected',
      lastVerifiedAt: now,
    };

    this.vault.set(`${params.workspaceId}:${accountId}`, record);
    this.saveToDisk();
    return {
      ok: true,
      accountId,
      accountLabel: record.accountLabel,
      endpointUrl: record.endpointUrl,
      lastVerifiedAt: now,
      message: verification.message,
    };
  }

  disconnectAccount(workspaceId: string, accountId: string): boolean {
    const deleted = this.vault.delete(`${workspaceId}:${accountId}`);
    if (deleted) {
      this.saveToDisk();
    }
    return deleted;
  }

  findConnectedAccountForPlatform(workspaceId: string, platformId: string): StoredConnectorRecord | null {
    for (const rec of this.vault.values()) {
      if (rec.workspaceId === workspaceId && rec.platformId === platformId && rec.status === 'connected') {
        return rec;
      }
    }
    return null;
  }

  getDecryptedCredentials(workspaceId: string, accountId: string): ConnectorCredentialsInput | null {
    const rec = this.vault.get(`${workspaceId}:${accountId}`);
    if (!rec) return null;
    try {
      return JSON.parse(decryptSecret(rec.encryptedCredentials)) as ConnectorCredentialsInput;
    } catch {
      return null;
    }
  }

  listSafeAccounts(workspaceId: string) {
    return Array.from(this.vault.values())
      .filter((r) => r.workspaceId === workspaceId)
      .map((r) => ({
        accountId: r.accountId,
        platformId: r.platformId,
        platformName: r.platformName,
        connectorType: r.connectorType,
        accountLabel: r.accountLabel,
        endpointUrl: r.endpointUrl,
        status: r.status,
        lastVerifiedAt: r.lastVerifiedAt,
      }));
  }
}

export const connectorEngine = new ConnectorEngine();
