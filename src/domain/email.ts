import { MAX_EMAIL } from './limits.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `algo@dominio.tld`, sem espaços, no tamanho máximo e sem byte nulo, que o banco não aceita. */
export function isValidEmail(email: string): boolean {
  return email.length <= MAX_EMAIL && !email.includes('\0') && EMAIL_PATTERN.test(email);
}
