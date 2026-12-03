import { Router } from 'express';
import { requireOrganizer, signedInUser } from '../../auth/guards.ts';
import { html } from '../html.ts';
import { sendPage } from '../respond.ts';

/** Área do organizador, montada em `/organizador`; toda rota daqui exige o papel. */
export function organizerRouter(): Router {
  const router = Router();
  router.use(requireOrganizer);
  router.get('/', (_req, res) => {
    sendPage(res, {
      title: 'Área do organizador',
      body: html`<h1>Área do organizador</h1><p>Olá, ${signedInUser(res).name}.</p>`,
    });
  });
  return router;
}
