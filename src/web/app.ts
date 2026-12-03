import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import { loadUser } from '../auth/guards.ts';
import { clientErrorStatus } from '../http-error.ts';
import { sendMessage, sendNotFound } from './respond.ts';
import { accountRouter } from './routes/account.ts';
import { homeRouter } from './routes/home.ts';
import { organizerRouter } from './routes/organizer.ts';
import { ticketsRouter } from './routes/tickets.ts';

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = clientErrorStatus(error);
  if (status) return sendMessage(res, status, 'Requisição inválida', 'Não foi possível ler a requisição.');
  console.error(error);
  sendMessage(res, 500, 'Erro interno', 'Algo deu errado. Tente novamente.');
};

export function createWebApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => {
    res.type('text').send('ok');
  });
  app.use(express.urlencoded({ extended: false }));
  app.use(loadUser);
  app.use(homeRouter());
  app.use(accountRouter());
  app.use(ticketsRouter());
  app.use('/organizador', organizerRouter());
  app.use((_req, res) => sendNotFound(res));
  app.use(handleError);
  return app;
}
