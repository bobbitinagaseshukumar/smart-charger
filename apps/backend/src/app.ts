import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { buildCorsOptions } from './config/cors.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { globalRateLimiter } from './middleware/rateLimiter.js';
import { attachRequestId, requestLogger } from './middleware/requestLogger.js';
import apiRouter from './routes/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(attachRequestId);
  app.use(helmet());
  app.use(cors(buildCorsOptions()));
  app.use('/api/me/avatar', express.json({ limit: '4mb' }));
  app.use('/api/support', express.json({ limit: '8mb' }));
  app.use('/api/admin/firmware', express.json({ limit: '24mb' }));
  app.use(express.json({ limit: '64kb' }));
  app.use(requestLogger);
  app.use('/api', globalRateLimiter);

  app.use('/api', apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
