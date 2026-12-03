import { Router } from 'express';
import { html } from '../html.ts';
import { sendPage } from '../respond.ts';

export function homeRouter(): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    sendPage(res, {
      title: 'Início',
      body: html`<h1>Catraca</h1><p>Ingressos para shows em bar, workshops e meetups.</p>`,
    });
  });
  return router;
}
