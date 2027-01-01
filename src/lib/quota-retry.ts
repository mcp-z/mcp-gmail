import type { Logger } from '../types.ts';

/** Gmail's quota is counted per minute, so a request waits past one full window before it gives up. */
const QUOTA_WAIT_MS = 150_000;
const LONGEST_DELAY_MS = 16_000;
const OTHER_ATTEMPTS = 3;
const QUOTA_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded', 'RATE_LIMIT_EXCEEDED'];

interface RequestError {
  code?: unknown;
  config?: { retryConfig?: { currentRetryAttempt?: number; timeOfFirstRequest?: number }; signal?: unknown };
  response?: { status?: number; headers?: { get?: (name: string) => string | null }; data?: unknown };
}

/** Google answers an exceeded per-minute quota with 429, or with 403 and one of these reasons; any other 403 is a real refusal. */
export function isQuotaError(error: unknown): boolean {
  const response = (error as RequestError | null)?.response;
  if (response?.status === 429) return true;
  if (response?.status !== 403) return false;
  const body = (response.data as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } } | undefined)?.error;
  return [...(body?.errors ?? []), ...(body?.details ?? [])].some((e) => QUOTA_REASONS.includes(e?.reason ?? ''));
}

function retryAfterMs(error: RequestError): number | undefined {
  const value = error.response?.headers?.get?.('retry-after');
  if (!value) return undefined;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

function quotaDelay(error: RequestError, attempt: number): number {
  const backoff = Math.min(1000 * 2 ** attempt, LONGEST_DELAY_MS);
  return Math.max(retryAfterMs(error) ?? 0, backoff);
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/**
 * Request options that wait and repeat a read while Gmail's per-minute quota is used up, and stop when the caller cancels.
 * Build them per request: gaxios keeps the attempt count on this object.
 */
export function quotaRetryOptions({ logger, signal }: { logger: Logger; signal?: AbortSignal | undefined }) {
  return {
    ...(signal && { signal }),
    retryConfig: {
      shouldRetry: (error: RequestError): boolean => {
        const attempt = error.config?.retryConfig?.currentRetryAttempt ?? 0;
        if (signal?.aborted) return false;
        if (isQuotaError(error)) {
          const waited = Date.now() - (error.config?.retryConfig?.timeOfFirstRequest ?? Date.now());
          return waited + quotaDelay(error, attempt) <= QUOTA_WAIT_MS;
        }
        const status = error.response?.status;
        return attempt < OTHER_ATTEMPTS && (status === undefined || status === 408 || status >= 500);
      },
      retryBackoff: (error: RequestError, defaultDelay: number): Promise<void> => {
        const attempt = (error.config?.retryConfig?.currentRetryAttempt ?? 1) - 1;
        const quota = isQuotaError(error);
        const delay = quota ? quotaDelay(error, attempt) : defaultDelay;
        if (quota) logger.info('Gmail quota used up, waiting before the next try', { delayMs: delay, attempt: attempt + 1 });
        return wait(delay, signal);
      },
    },
  };
}
