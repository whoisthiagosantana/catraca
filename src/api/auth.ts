// Autenticação do parceiro pelo cabeçalho `X-Api-Key`.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { config } from '../config.ts';

// Compara resumos de tamanho fixo: o tempo não revela nem o conteúdo nem o tamanho da chave.
const digest = (text: string) => createHash('sha256').update(text).digest();

const expected = digest(config.partnerApiKey);

export const requirePartnerKey: RequestHandler = (req, res, next) => {
  const key = req.get('x-api-key');
  if (key === undefined || !timingSafeEqual(digest(key), expected)) {
    res.status(401).json({ error: 'unauthorized' });
    return;
  }
  next();
};
