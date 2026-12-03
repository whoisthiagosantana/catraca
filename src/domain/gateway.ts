// Gateway de pagamento simulado: o que responde e em quanto tempo, pelo final do cartão.
import { randomInt } from 'node:crypto';

export interface GatewayDecision {
  approve: boolean;
  delayMs: number;
}

interface DelayRange {
  min: number;
  max: number;
}

// Com folga dentro das faixas do PRD (2 a 5 s e 30 a 40 s), para a entrega caber nelas.
const FAST: DelayRange = { min: 2000, max: 4500 };
const SLOW: DelayRange = { min: 30_500, max: 39_000 };

const APPROVED_ENDINGS = ['0001', '0003'];
const SLOW_ENDINGS = ['0003', '0004'];

/** Atraso fixo para testes: só vale com `APP_ENV=test`. */
function testDelay(env: NodeJS.ProcessEnv): number | null {
  const text = env.GATEWAY_TEST_DELAY_MS;
  if (env.APP_ENV !== 'test' || !text || !/^\d+$/.test(text)) return null;
  return Number(text);
}

export function decide(cardNumber: string, env: NodeJS.ProcessEnv = process.env): GatewayDecision {
  const ending = cardNumber.slice(-4);
  const range = SLOW_ENDINGS.includes(ending) ? SLOW : FAST;
  return {
    approve: APPROVED_ENDINGS.includes(ending),
    delayMs: testDelay(env) ?? randomInt(range.min, range.max + 1),
  };
}
