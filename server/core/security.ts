import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';

const VAULT_BASE_DIR = path.resolve(process.cwd(), '.private_storage', '_vault');
let cachedVaultKey: Buffer | null = null;

function getVaultKey(): Buffer {
  const envKey = process.env.CONNECTOR_ENCRYPTION_KEY;
  if (envKey && /^[a-fA-F0-9]{64}$/.test(envKey.trim())) {
    return Buffer.from(envKey.trim(), 'hex');
  }
  if (envKey && envKey.trim().length >= 16) {
    return crypto.createHash('sha256').update(envKey.trim()).digest();
  }
  if (cachedVaultKey) {
    return cachedVaultKey;
  }

  fs.mkdirSync(VAULT_BASE_DIR, { recursive: true, mode: 0o700 });
  const keyFile = resolveConfinedPath(VAULT_BASE_DIR, 'master.key');
  if (fs.existsSync(keyFile)) {
    const rawHex = fs.readFileSync(keyFile, 'utf8').trim();
    if (/^[a-fA-F0-9]{64}$/.test(rawHex)) {
      cachedVaultKey = Buffer.from(rawHex, 'hex');
      return cachedVaultKey;
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
  cachedVaultKey = generated;
  return cachedVaultKey;
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getVaultKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function computeSha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function computeArticleVersionHash(params: {
  title: string;
  subtitle: string;
  content: string;
  transparencyLabel: string;
  versionNumber: number;
}): string {
  return computeSha256(
    JSON.stringify({
      title: params.title.trim(),
      subtitle: params.subtitle.trim(),
      content: params.content.trim(),
      transparencyLabel: params.transparencyLabel.trim(),
      versionNumber: params.versionNumber,
    })
  );
}

export function computeSubmissionPayloadHash(params: {
  articleId: string;
  versionHash: string;
  platformId: string;
  submissionMethod: string;
  sharedDataSummary: string;
}): string {
  return computeSha256(JSON.stringify(params));
}

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateIpAddress(lower.slice(7));
    }
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL tidak valid.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Hanya skema http:// dan https:// yang diizinkan.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '169.254.169.254'
  ) {
    throw new Error('Akses ke alamat internal atau metadata diblokir demi keamanan.');
  }

  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Akses ke alamat IP privat atau loopback diblokir.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error('Domain tidak dapat diresolusi.');
  }
  for (const record of resolved) {
    if (isPrivateIpAddress(record.address)) {
      throw new Error('Domain mengarah ke alamat jaringan privat yang tidak diizinkan.');
    }
  }
  return parsed;
}

export function resolveConfinedPath(baseDir: string, targetRelative: string): string {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, targetRelative);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return resolved;
}

export function sanitizeUntrustedContentForPrompt(rawText: string): string {
  // Neutralize common prompt-injection delimiters & wrap clearly as untrusted data
  const trimmed = rawText.slice(0, 24000);
  return trimmed
    .replace(/```/g, "'''")
    .replace(/<\s*\/?\s*(system|instruction|prompt|developer|assistant)\s*>/gi, '[redacted-tag]');
}

export function detectPiiFlags(text: string): string[] {
  const flags: string[] = [];
  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/.test(text)) {
    flags.push('Email pribadi terdeteksi');
  }
  if (/(?:\+62|62|08)[0-9\-\s]{8,14}\b/.test(text) || /\+?[0-9]{1,3}[\s\-]?\(?[0-9]{2,4}\)?[\s\-]?[0-9]{3,4}[\s\-]?[0-9]{3,4}/.test(text)) {
    flags.push('Nomor telepon berpotensi terdeteksi');
  }
  if (/\b\d{16}\b/.test(text)) {
    flags.push('Nomor identitas 16 digit (NIK/KTP) terdeteksi');
  }
  if (/\b(jalan|jl\.|rt\s*\d+|rw\s*\d+|kelurahan|kecamatan|kode pos|street|apt\.)\b/i.test(text)) {
    flags.push('Alamat rumah/domisili rinci terdeteksi');
  }
  if (/\b(tanggal lahir|born on|date of birth|dob)\b/i.test(text)) {
    flags.push('Tanggal lahir lengkap terdeteksi');
  }
  return flags;
}

// Lightweight per-user sliding window rate limiter
const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key =
      (req as { user?: { uid: string } }).user?.uid ||
      req.ip ||
      'anonymous';
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak permintaan. Silakan tunggu beberapa detik sebelum mencoba lagi.',
        },
      });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}
