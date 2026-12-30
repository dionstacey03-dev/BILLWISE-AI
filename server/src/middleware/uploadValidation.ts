import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { createConfiguredConcurrencyStore, createConfiguredRateLimitStore, type UpstashConcurrencyStore } from './rateLimitStore.ts';
import { recordSecurityEvent } from './securityObservability.ts';

export const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type SupportedMimeType = (typeof SUPPORTED_MIME_TYPES)[number];

export function getMaxUploadBytes(): number {
  const envMb = Number(process.env.MAX_UPLOAD_MB || 10);
  const safeMb = Number.isFinite(envMb) && envMb > 0 && envMb <= 25 ? envMb : 10;
  return Math.round(safeMb * 1024 * 1024);
}

export function computeDocumentHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export interface FileValidationResult {
  valid: boolean;
  detectedMimeType?: SupportedMimeType;
  code?: string;
  message?: string;
}

export function validateFileBuffer(buffer: Buffer, declaredMimeType: string, originalName: string): FileValidationResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, code: 'EMPTY_DOCUMENT', message: 'Uploaded file is empty (0 bytes). Please select a valid invoice or receipt.' };
  }
  const maxBytes = getMaxUploadBytes();
  if (buffer.length > maxBytes) {
    return { valid: false, code: 'FILE_TOO_LARGE', message: `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB upload limit.` };
  }
  const isPdfHeader = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isJpegHeader = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPngHeader = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  const isWebpHeader = buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const normalizedMime = declaredMimeType.toLowerCase();
  const lowerName = originalName.toLowerCase();

  if (normalizedMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    if (!isPdfHeader) return { valid: false, code: 'CORRUPTED_PDF', message: 'The uploaded PDF appears corrupted or is not a valid PDF document.' };
    return { valid: true, detectedMimeType: 'application/pdf' };
  }
  if (isJpegHeader) return { valid: true, detectedMimeType: 'image/jpeg' };
  if (isPngHeader) return { valid: true, detectedMimeType: 'image/png' };
  if (isWebpHeader) return { valid: true, detectedMimeType: 'image/webp' };
  return { valid: false, code: 'UNSUPPORTED_FILE_TYPE', message: 'Unsupported or unreadable file format. Upload a valid PDF, JPG, JPEG, PNG, or WEBP document.' };
}

export const uploadSingleDocument = (req: Request, res: Response, next: NextFunction) => {
  const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: getMaxUploadBytes(), files: 1 },
    fileFilter: (_req, file, cb) => {
      const lower = file.originalname.toLowerCase();
      const allowedExt = lower.endsWith('.pdf') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') || lower.endsWith('.webp');
      const allowedMime = (SUPPORTED_MIME_TYPES as readonly string[]).includes(file.mimetype.toLowerCase());
      if (allowedMime || allowedExt) cb(null, true);
      else cb(new Error('UNSUPPORTED_FILE_TYPE'));
    },
  }).single('file');

  uploader(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        const mb = Math.round(getMaxUploadBytes() / (1024 * 1024));
        return res.status(413).json({ error: { code: 'FILE_TOO_LARGE', message: `File exceeds the maximum allowed size of ${mb} MB.` } });
      }
      return res.status(400).json({ error: { code: 'UNSUPPORTED_FILE_TYPE', message: 'Unsupported file type. Please upload a PDF, JPG, JPEG, PNG, or WEBP file.' } });
    }
    if (!req.file) return res.status(400).json({ error: { code: 'MISSING_FILE', message: 'No document file was attached under the "file" field.' } });
    const validation = validateFileBuffer(req.file.buffer, req.file.mimetype, req.file.originalname);
    if (!validation.valid || !validation.detectedMimeType) {
      return res.status(400).json({ error: { code: validation.code || 'INVALID_FILE', message: validation.message || 'Uploaded file failed validation.' } });
    }
    (req as Request & { validatedMimeType?: SupportedMimeType }).validatedMimeType = validation.detectedMimeType;
    return next();
  });
};

export interface RateLimitBucket { count: number; resetAt: number; }

export function pruneRateLimitBuckets(buckets: Map<string, RateLimitBucket>, now: number, maxEntries: number): void {
  const safeMaximum = Math.max(0, Math.floor(maxEntries));
  for (const [key, bucket] of buckets) if (now >= bucket.resetAt) buckets.delete(key);
  while (buckets.size > safeMaximum) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxBuckets?: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  if (!Number.isFinite(options.windowMs) || options.windowMs <= 0) throw new Error('Rate limiter windowMs must be a positive finite number.');
  if (!Number.isInteger(options.maxRequests) || options.maxRequests <= 0) throw new Error('Rate limiter maxRequests must be a positive integer.');
  const maxBuckets = options.maxBuckets ?? 5000;
  if (!Number.isInteger(maxBuckets) || maxBuckets <= 0) throw new Error('Rate limiter maxBuckets must be a positive integer.');
  const buckets = new Map<string, RateLimitBucket>();
  const distributedStore = createConfiguredRateLimitStore();

  return async (req: Request, res: Response, next: NextFunction) => {
    const key = options.keyFn ? options.keyFn(req) : req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();

    if (distributedStore) {
      try {
        const decision = await distributedStore.consume(key, options.windowMs, options.maxRequests);
        if (!decision.allowed) {
          res.setHeader('Retry-After', String(decision.retryAfterSeconds));
          recordSecurityEvent('rate_limit_exceeded', { route: req.path, reason: 'distributed_limit', status: 429 });
          return res.status(429).json({ error: { code: 'RATE_LIMITED', message: options.message || `Too many requests. Please retry in ${decision.retryAfterSeconds} seconds.` } });
        }
        res.setHeader('RateLimit-Limit', String(options.maxRequests));
        res.setHeader('RateLimit-Remaining', String(decision.remaining));
        res.setHeader('RateLimit-Reset', String(decision.retryAfterSeconds));
        return next();
      } catch {
        recordSecurityEvent('rate_limit_store_unavailable', { route: req.path, reason: 'upstash_unavailable', status: 503 });
        res.setHeader('Retry-After', '5');
        return res.status(503).json({ error: { code: 'RATE_LIMIT_STORE_UNAVAILABLE', message: 'Request protection is temporarily unavailable. Please retry shortly.', retryable: true } });
      }
    }

    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      pruneRateLimitBuckets(buckets, now, maxBuckets - 1);
      bucket = { count: 1, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
      return next();
    }
    if (bucket.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      recordSecurityEvent('rate_limit_exceeded', { route: req.path, reason: 'local_limit', status: 429 });
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: options.message || `Too many requests. Please retry in ${retryAfterSec} seconds.` } });
    }
    bucket.count += 1;
    return next();
  };
}

export function createConcurrencyLimiter(options: { maxConcurrent: number; retryAfterSeconds?: number }) {
  if (!Number.isInteger(options.maxConcurrent) || options.maxConcurrent <= 0) throw new Error('Concurrency limit must be a positive integer.');
  const retryAfterSeconds = options.retryAfterSeconds ?? 5;
  if (!Number.isInteger(retryAfterSeconds) || retryAfterSeconds <= 0) throw new Error('Concurrency retryAfterSeconds must be a positive integer.');
  let activeRequests = 0;
  return (_req: Request, res: Response, next: NextFunction) => {
    if (activeRequests >= options.maxConcurrent) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(503).json({ error: { code: 'SERVER_BUSY', message: 'Document processing is busy. Please retry shortly.', retryable: true } });
    }
    activeRequests += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeRequests = Math.max(0, activeRequests - 1);
    };
    res.once('finish', release);
    res.once('close', release);
    return next();
  };
}

export function createGlobalConcurrencyLimiter(options: {
  maxConcurrent: number;
  leaseMs: number;
  retryAfterSeconds?: number;
  store?: UpstashConcurrencyStore | null;
  scope?: string;
}) {
  if (!Number.isInteger(options.maxConcurrent) || options.maxConcurrent <= 0) throw new Error('Concurrency limit must be a positive integer.');
  if (!Number.isInteger(options.leaseMs) || options.leaseMs <= 0) throw new Error('Concurrency lease must be a positive integer.');
  const retryAfterSeconds = options.retryAfterSeconds ?? 5;
  if (!Number.isInteger(retryAfterSeconds) || retryAfterSeconds <= 0) throw new Error('Concurrency retryAfterSeconds must be a positive integer.');
  const store = options.store === undefined ? createConfiguredConcurrencyStore() : options.store;
  const localLimiter = createConcurrencyLimiter({ maxConcurrent: options.maxConcurrent, retryAfterSeconds });
  if (!store) return localLimiter;

  return async (req: Request, res: Response, next: NextFunction) => {
    let lease;
    try {
      lease = await store.acquire(options.scope ?? 'document-processing', options.maxConcurrent, options.leaseMs);
    } catch {
      recordSecurityEvent('upload_coordination_unavailable', { route: req.path, reason: 'redis_lease_acquire_failed', status: 503 });
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(503).json({
        error: { code: 'UPLOAD_COORDINATION_UNAVAILABLE', message: 'Shared upload protection is temporarily unavailable. Please retry shortly.', retryable: true },
      });
    }

    if (!lease) {
      recordSecurityEvent('upload_concurrency_exceeded', { route: req.path, reason: 'global_capacity_reached', status: 503 });
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(503).json({
        error: { code: 'SERVER_BUSY', message: 'Document processing is at global capacity. Please retry shortly.', retryable: true },
      });
    }

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      void lease.release().catch(() => {
        recordSecurityEvent('upload_coordination_unavailable', { route: req.path, reason: 'redis_lease_release_failed', status: 503 });
      });
    };
    req.once('aborted', release);
    res.once('finish', release);
    res.once('close', release);
    if (req.aborted || res.destroyed) {
      release();
      return;
    }
    return next();
  };
}
