import type { Request } from 'express';

/** Campo de formulário como texto; ausente ou repetido vira string vazia. */
export function field(req: Request, name: string): string {
  const value: unknown = (req.body as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' ? value : '';
}
