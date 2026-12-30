import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRateLimiter } from './server/src/middleware/uploadValidation.ts';
import { createSecurityHeadersMiddleware } from './server/src/middleware/securityHeaders.ts';
import { documentRouter } from './server/src/routes/documentRoutes.ts';
import { intelligenceRouter } from './server/src/routes/intelligenceRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(createSecurityHeadersMiddleware({ isProduction }));

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const globalApiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    message: 'API request limit reached. Please wait a moment and try again.',
  });

  app.use(express.json({ limit: '256kb', strict: true }));

  // Secure server-side document & financial intelligence routes
  app.use('/api', globalApiLimiter, documentRouter);
  app.use('/api/intelligence', globalApiLimiter, intelligenceRouter);

  // Unknown API route 404 handler
  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
      },
    });
  });

  // Safe error handler — never expose stack traces or internals
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: unknown }).type === 'entity.too.large') {
      return res.status(413).json({
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds the maximum allowed size.' },
      });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'Malformed JSON request body.' },
      });
    }
    if (req.path.startsWith('/api')) {
      return res.status(500).json({
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred.',
        },
      });
    }
    return next(err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    const model = process.env.GEMINI_MODEL?.trim() || 'gemini-helium';
    const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
    console.log(
      `BILLWISE AI server listening on http://localhost:${PORT} (mode: ${isProduction ? 'production' : 'development'}, model: ${model}, geminiConfigured: ${configured})`
    );
  });

  // Bound slow headers and incomplete request bodies at the HTTP server layer.
  server.headersTimeout = 65_000;
  server.requestTimeout = 90_000;
  server.keepAliveTimeout = 5_000;
}

startServer().catch((err) => {
  console.error('Failed to start BILLWISE AI server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
