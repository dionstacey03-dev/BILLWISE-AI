import { Router, type Request, type Response } from 'express';
import {
  requireAuth,
  requireWorkspaceAccess,
  requireWorkspacePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import {
  SUPPORTED_MIME_TYPES,
  type SupportedMimeType,
  computeDocumentHash,
  createGlobalConcurrencyLimiter,
  createRateLimiter,
  getMaxUploadBytes,
  uploadSingleDocument,
} from '../middleware/uploadValidation.ts';
import { StructuredExtractionSchema } from '../schemas/extractionSchema.ts';
import {
  GeminiServiceError,
  classifyDocumentWithGemini,
  extractDocumentWithGemini,
  getConfiguredModel,
  isGeminiConfigured,
} from '../services/geminiService.ts';
import { validateStructuredExtraction } from '../services/validationService.ts';
import { isDistributedUploadConcurrencyConfigured } from '../middleware/rateLimitStore.ts';

export const documentRouter = Router();

const userWorkspaceKey = (prefix: string) => (req: Request) => {
  const authReq = req as AuthenticatedRequest;
  const uid = authReq.authUser?.uid || req.ip || 'anon';
  const ws = authReq.workspaceId || 'default';
  return `${prefix}:${uid}:${ws}`;
};

const extractRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyFn: userWorkspaceKey('extract'),
  message: 'AI extraction rate limit reached for this workspace. Please wait a minute and retry.',
});

const userExtractRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: (req) => `extract-user:${(req as AuthenticatedRequest).authUser?.uid || req.ip || 'anon'}`,
  message: 'Your account has reached its document extraction limit. Please wait before retrying.',
});

const userClassifyRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  keyFn: (req) => `classify-user:${(req as AuthenticatedRequest).authUser?.uid || req.ip || 'anon'}`,
  message: 'Your account has reached its classification limit. Please wait before retrying.',
});

const userExportRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: (req) => `export-user:${(req as AuthenticatedRequest).authUser?.uid || req.ip || 'anon'}`,
  message: 'Your account has reached its export authorization limit. Please wait before retrying.',
});

const uploadConcurrencyLimiter = createGlobalConcurrencyLimiter({ maxConcurrent: 4, leaseMs: 10 * 60_000, retryAfterSeconds: 5 });

const classifyRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 40,
  keyFn: userWorkspaceKey('classify'),
  message: 'Document classification rate limit reached. Please retry shortly.',
});

const exportRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  keyFn: userWorkspaceKey('export'),
  message: 'Export limit reached. Please wait a minute before generating more reports.',
});

function handleRouteError(res: Response, err: unknown) {
  if (err instanceof GeminiServiceError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        retryable: err.retryable,
      },
    });
  }

  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred while processing the request.',
      retryable: false,
    },
  });
}

function getRequestedType(raw: unknown): 'auto' | 'invoice' | 'receipt' {
  if (raw === 'invoice' || raw === 'receipt') return raw;
  return 'auto';
}

// Public non-sensitive health probes
documentRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    geminiConfigured: isGeminiConfigured(),
    model: getConfiguredModel(),
    maxUploadMb: Math.round(getMaxUploadBytes() / (1024 * 1024)),
    supportedMimeTypes: [...SUPPORTED_MIME_TYPES],
    uploadConcurrency: isDistributedUploadConcurrencyConfigured() ? 'shared_redis' : 'instance_local',
  });
});

documentRouter.get('/health/database', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    backend: 'cloud_firestore',
    authVerification: 'firebase_admin_id_token',
  });
});

// Protected: Verify authenticated user session
documentRouter.get('/auth/session', requireAuth, (req: Request, res: Response) => {
  const authReq = req as AuthenticatedRequest;
  return res.json({
    authenticated: true,
    user: {
      uid: authReq.authUser!.uid,
      email: authReq.authUser!.email,
      emailVerified: authReq.authUser!.emailVerified,
    },
  });
});

// Protected: Export rate-limit gate
documentRouter.post(
  '/exports/authorize',
  requireAuth,
  requireWorkspacePermission('exportData'),
  userExportRateLimiter,
  exportRateLimiter,
  (req: Request, res: Response) => {
    const format = typeof req.body?.format === 'string' ? req.body.format.toLowerCase() : 'csv';
    if (!['csv', 'xlsx', 'pdf'].includes(format)) {
      return res.status(400).json({
        error: { code: 'INVALID_FORMAT', message: 'Unsupported export format.' },
      });
    }
    return res.json({
      authorized: true,
      format,
      timestamp: new Date().toISOString(),
    });
  }
);

// Protected: Gemini extraction (tenant-scoped cache + per-user/workspace rate limit)
documentRouter.post(
  '/documents/extract',
  requireAuth,
  requireWorkspacePermission('documentUpload'),
  userExtractRateLimiter,
  extractRateLimiter,
  uploadConcurrencyLimiter,
  uploadSingleDocument,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const file = req.file!;
      const mimeType =
        (req as Request & { validatedMimeType?: SupportedMimeType }).validatedMimeType ||
        'application/pdf';
      const documentHash = computeDocumentHash(file.buffer);
      const requestedType = getRequestedType(req.body?.requestedType);
      const forceReprocess = req.body?.forceReprocess === 'true' || req.body?.forceReprocess === true;

      const result = await extractDocumentWithGemini({
        buffer: file.buffer,
        mimeType,
        fileName: file.originalname,
        documentHash,
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        requestedType,
        forceReprocess,
      });

      return res.json({
        success: true,
        ...result,
      });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

documentRouter.post(
  '/documents/reprocess',
  requireAuth,
  requireWorkspacePermission('documentUpload'),
  userExtractRateLimiter,
  extractRateLimiter,
  uploadConcurrencyLimiter,
  uploadSingleDocument,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const file = req.file!;
      const mimeType =
        (req as Request & { validatedMimeType?: SupportedMimeType }).validatedMimeType ||
        'application/pdf';
      const documentHash = computeDocumentHash(file.buffer);
      const requestedType = getRequestedType(req.body?.requestedType);

      const result = await extractDocumentWithGemini({
        buffer: file.buffer,
        mimeType,
        fileName: file.originalname,
        documentHash,
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        requestedType,
        forceReprocess: true,
      });

      return res.json({
        success: true,
        reprocessed: true,
        ...result,
      });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

documentRouter.post(
  '/documents/classify',
  requireAuth,
  requireWorkspacePermission('documentUpload'),
  userClassifyRateLimiter,
  classifyRateLimiter,
  uploadConcurrencyLimiter,
  uploadSingleDocument,
  async (req: Request, res: Response) => {
    try {
      const file = req.file!;
      const mimeType =
        (req as Request & { validatedMimeType?: SupportedMimeType }).validatedMimeType ||
        'application/pdf';
      const documentHash = computeDocumentHash(file.buffer);

      const result = await classifyDocumentWithGemini({
        buffer: file.buffer,
        mimeType,
        fileName: file.originalname,
      });

      return res.json({
        success: true,
        documentHash,
        ...result,
      });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

documentRouter.post(
  '/documents/validate',
  requireAuth,
  requireWorkspaceAccess(),
  userClassifyRateLimiter,
  classifyRateLimiter,
  (req: Request, res: Response) => {
    try {
      const body = req.body;
      const candidate = body?.extraction ?? body;
      const toleranceRaw = body?.roundingTolerance;
      const roundingTolerance =
        typeof toleranceRaw === 'number' && Number.isFinite(toleranceRaw) && toleranceRaw >= 0
          ? toleranceRaw
          : undefined;

      const parsed = StructuredExtractionSchema.safeParse(candidate);
      if (!parsed.success) {
        return res.status(400).json({
          error: {
            code: 'INVALID_PAYLOAD',
            message: 'Validation payload does not match the expected document schema.',
          },
        });
      }

      const validation = validateStructuredExtraction(parsed.data, { roundingTolerance });
      return res.json({
        success: true,
        validation,
      });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);
