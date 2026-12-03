import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import { clientErrorStatus } from '../http-error.ts';

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = clientErrorStatus(error);
  if (status) {
    res.status(status).json({ error: 'invalid_request' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'internal_error' });
};

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });
  app.use(handleError);
  return app;
}
