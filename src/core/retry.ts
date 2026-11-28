import { WebIntelError } from "../contracts/errors.js";

export interface RetryOptions {
  retries: number;
  baseDelayMs: number;
  signal?: AbortSignal | undefined;
  onRetry?: ((attempt: number, err: WebIntelError) => void) | undefined;
}

/**
 * Retries ONLY transient, retryable WebIntelErrors with exponential backoff and jitter.
 * Never masks deterministic validation, security, or selector errors.
 */
export async function executeWithRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  let attempt = 0;

  while (true) {
    if (options.signal?.aborted) {
      throw new WebIntelError({
        code: "JOB_CANCELLED",
        origin: "engine",
        message: "Job cancelled before execution attempt",
      });
    }

    try {
      return await fn(attempt);
    } catch (err) {
      const normalized =
        err instanceof WebIntelError
          ? err
          : new WebIntelError({
              code: "CAPTURE_FAILED",
              origin: "engine",
              message: err instanceof Error ? err.message : String(err),
              cause: err,
            });

      if (!normalized.retryable || attempt >= options.retries || options.signal?.aborted) {
        throw normalized;
      }

      attempt++;
      options.onRetry?.(attempt, normalized);
      const jitter = Math.floor(Math.random() * 150);
      const waitMs = options.baseDelayMs * Math.pow(2, attempt - 1) + jitter;

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          options.signal?.removeEventListener("abort", onAbort);
          resolve();
        }, waitMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(
            new WebIntelError({
              code: "JOB_CANCELLED",
              origin: "engine",
              message: "Job cancelled during retry backoff",
            }),
          );
        };
        options.signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
  }
}
