/** Status 4xx informado por um erro (ex.: corpo grande demais ou ilegível), se houver. */
export function clientErrorStatus(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : null;
}
