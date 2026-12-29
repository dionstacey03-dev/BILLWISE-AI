import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireWorkspaceAccess, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/uploadValidation.ts';
import { GeminiServiceError } from '../services/geminiService.ts';
import {
  askFinancialAssistantWithGemini,
  classifyCategoryWithGemini,
  explainAnomaliesWithGemini,
  generateNaturalLanguageReportSpec,
  getIntelligenceUsage,
  summarizeVendorWithGemini,
} from '../services/intelligenceService.ts';

export const intelligenceRouter = Router();

const userWorkspaceKey = (prefix: string) => (req: Request) => {
  const authReq = req as AuthenticatedRequest;
  const uid = authReq.authUser?.uid || req.ip || 'anon';
  const ws = authReq.workspaceId || 'default';
  return `${prefix}:${uid}:${ws}`;
};

const assistantLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyFn: userWorkspaceKey('assistant'),
  message: 'AI Assistant rate limit reached. Please wait a minute before asking more questions.',
});

const userAssistantLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: (req) => `assistant-user:${(req as AuthenticatedRequest).authUser?.uid || req.ip || 'anon'}`,
  message: 'Your account has reached its AI assistant limit. Please wait before retrying.',
});

const userInsightLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyFn: (req) => `insight-user:${(req as AuthenticatedRequest).authUser?.uid || req.ip || 'anon'}`,
  message: 'Your account has reached its AI analysis limit. Please wait before retrying.',
});

const userCategorizeLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 45,
  keyFn: (req) => `categorize-user:${(req as AuthenticatedRequest).authUser?.uid || req.ip || 'anon'}`,
  message: 'Your account has reached its categorisation limit. Please wait before retrying.',
});

const insightLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  keyFn: userWorkspaceKey('insight'),
  message: 'AI analysis rate limit reached. Please wait a minute and retry.',
});

const categorizeLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: userWorkspaceKey('categorize'),
  message: 'Categorisation rate limit reached. Please retry shortly.',
});

function sendError(res: Response, err: unknown) {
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
      message: 'Unable to complete financial intelligence request.',
      retryable: false,
    },
  });
}

const AssistantRequestSchema = z.object({
  question: z.string().trim().min(2).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1500),
      })
    )
    .max(8)
    .default([]),
  context: z.record(z.string(), z.unknown()),
});

intelligenceRouter.post(
  '/assistant',
  requireAuth,
  requireWorkspaceAccess(),
  userAssistantLimiter,
  assistantLimiter,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = AssistantRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: { code: 'INVALID_PAYLOAD', message: 'Please provide a valid question and workspace context.' },
        });
      }
      // Enforce maximum context size to prevent token abuse
      const ctxSize = JSON.stringify(parsed.data.context).length;
      if (ctxSize > 32_000) {
        return res.status(413).json({
          error: { code: 'CONTEXT_TOO_LARGE', message: 'Financial context exceeded maximum allowed summary size.' },
        });
      }

      const result = await askFinancialAssistantWithGemini({
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        question: parsed.data.question,
        history: parsed.data.history,
        context: parsed.data.context,
      });

      return res.json({ success: true, ...result });
    } catch (err) {
      return sendError(res, err);
    }
  }
);

const AnomaliesExplainSchema = z.object({
  anomalies: z
    .array(
      z.object({
        id: z.string().max(160),
        type: z.string().max(64),
        severity: z.enum(['low', 'medium', 'high']),
        title: z.string().max(200),
        currency: z.enum(['LKR', 'USD']),
        amount: z.number().finite(),
        baselineAmount: z.number().finite(),
        deviationPct: z.number().finite().nullable(),
        dateRange: z.string().max(80),
      })
    )
    .min(1)
    .max(20),
});

intelligenceRouter.post(
  '/anomalies/explain',
  requireAuth,
  requireWorkspaceAccess(),
  userInsightLimiter,
  insightLimiter,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = AnomaliesExplainSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: { code: 'INVALID_PAYLOAD', message: 'Please provide valid anomaly records to explain.' },
        });
      }
      const result = await explainAnomaliesWithGemini({
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        anomalies: parsed.data.anomalies,
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return sendError(res, err);
    }
  }
);

const VendorSummarySchema = z.object({
  vendorMetrics: z.record(z.string(), z.unknown()),
});

intelligenceRouter.post(
  '/vendor/summary',
  requireAuth,
  requireWorkspaceAccess(),
  userInsightLimiter,
  insightLimiter,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = VendorSummarySchema.safeParse(req.body);
      if (!parsed.success || JSON.stringify(parsed.data.vendorMetrics).length > 10_000) {
        return res.status(400).json({
          error: { code: 'INVALID_PAYLOAD', message: 'Please provide bounded vendor metrics.' },
        });
      }
      const result = await summarizeVendorWithGemini({
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        vendorMetrics: parsed.data.vendorMetrics,
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return sendError(res, err);
    }
  }
);

const CategorizeSchema = z.object({
  vendorName: z.string().max(200),
  fileName: z.string().max(260),
  notes: z.string().max(1000).optional(),
  lineItemDescriptions: z.array(z.string().max(200)).max(30).default([]),
});

intelligenceRouter.post(
  '/categorize',
  requireAuth,
  requireWorkspaceAccess(),
  userCategorizeLimiter,
  categorizeLimiter,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = CategorizeSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: { code: 'INVALID_PAYLOAD', message: 'Invalid document metadata for categorisation.' },
        });
      }
      const result = await classifyCategoryWithGemini({
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        document: parsed.data,
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return sendError(res, err);
    }
  }
);

const NaturalReportSchema = z.object({
  requestText: z.string().trim().min(3).max(500),
  defaultCurrency: z.enum(['LKR', 'USD']).default('LKR'),
  availableFromMonth: z.string().regex(/^\d{4}-\d{2}$/),
  availableToMonth: z.string().regex(/^\d{4}-\d{2}$/),
});

intelligenceRouter.post(
  '/report/generate',
  requireAuth,
  requireWorkspaceAccess(),
  userInsightLimiter,
  insightLimiter,
  async (req: Request, res: Response) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const parsed = NaturalReportSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: { code: 'INVALID_PAYLOAD', message: 'Please provide a valid report request.' },
        });
      }
      const result = await generateNaturalLanguageReportSpec({
        ownerUid: authReq.authUser!.uid,
        workspaceId: authReq.workspaceId,
        ...parsed.data,
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return sendError(res, err);
    }
  }
);

intelligenceRouter.get(
  '/usage',
  requireAuth,
  requireWorkspaceAccess(),
  userInsightLimiter,
  insightLimiter,
  (req: Request, res: Response) => {
  const authReq = req as AuthenticatedRequest;
  return res.json({
    success: true,
    usage: getIntelligenceUsage(authReq.authUser!.uid, authReq.workspaceId),
  });
});
