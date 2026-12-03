// Dinheiro é sempre um número inteiro de centavos.

/**
 * Aceita `100`, `100,00` e `100.00` (até 2 casas, sem separador de milhar nem sinal) e devolve
 * centavos; `null` para outro formato. Valores enormes saem como número grande (ou `Infinity`):
 * quem chama aplica o limite.
 */
export function parseMoney(text: string): number | null {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Valor para um campo de formulário: `1234,56`. */
export function toMoneyInput(cents: number): string {
  const digits = String(cents).padStart(3, '0');
  return `${digits.slice(0, -2)},${digits.slice(-2)}`;
}

/** Formato de exibição: `R$ 1.234,56`. */
export function formatMoney(cents: number): string {
  const [units, fraction] = toMoneyInput(cents).split(',') as [string, string];
  return `R$ ${units.replace(/\B(?=(\d{3})+$)/g, '.')},${fraction}`;
}
