// O produto usa um fuso só: horário de Brasília, fixo em UTC−03:00.

const OFFSET = '-03:00';
const OFFSET_MS = -3 * 60 * 60 * 1000;

/** Relógio de Brasília como `YYYY-MM-DDTHH:MM:SS`. */
function wallClock(date: Date): string {
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 19);
}

/** Valor de um campo `datetime-local` (`YYYY-MM-DDTHH:MM`). */
export function toLocalInput(date: Date): string {
  return wallClock(date).slice(0, 16);
}

/** Interpreta um `datetime-local` em Brasília; `null` para formato ou data inexistente. */
export function parseLocalDateTime(text: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return null;
  const date = new Date(`${text}:00${OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;
  // O `Date` transborda datas como 30/02 para o mês seguinte: só vale o que volta igual.
  return toLocalInput(date) === text ? date : null;
}

/** ISO 8601 com o deslocamento de Brasília: `YYYY-MM-DDTHH:MM:SS-03:00`. */
export function toIso(date: Date): string {
  return `${wallClock(date)}${OFFSET}`;
}

/** Formato de exibição: `DD/MM/AAAA HH:MM`. */
export function formatDateTime(date: Date): string {
  const [day, time] = toLocalInput(date).split('T') as [string, string];
  return `${day.split('-').reverse().join('/')} ${time}`;
}
