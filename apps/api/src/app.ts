import crypto from 'crypto';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { apiRouter } from './routes/api';
import { store } from './store';

export const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Correlation ID & structured request logging
app.use((req: Request, res: Response, next: NextFunction) => {
  const corrId = (req.headers['x-request-id'] as string) || `req-${crypto.randomUUID().slice(0, 8)}`;
  req.correlationId = corrId;
  res.setHeader('X-Request-Id', corrId);
  next();
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'routesphere-api', uptimeSec: Math.round(process.uptime()) });
});

app.get('/ready', (_req, res) => {
  res.json({ status: 'ready', shipmentsCount: store.shipments.length });
});

app.use('/api/v1', apiRouter);

// Safe error handler (never exposes stack traces)
app.use((err: Error & { statusCode?: number }, req: Request, res: Response, _next: NextFunction) => {
  const status = err.statusCode || 500;
  const message = status >= 500 ? 'Internal server error' : err.message;
  res.status(status).json({
    error: message,
    correlationId: req.correlationId,
  });
});
