export type ErrorCode =
  | "VALIDATION_ERROR"
  | "SECURITY_BLOCKED"
  | "DNS_RESOLUTION_FAILED"
  | "NAVIGATION_FAILED"
  | "NAVIGATION_TIMEOUT"
  | "READINESS_TIMEOUT"
  | "SELECTOR_NOT_FOUND"
  | "CAPTURE_FAILED"
  | "CAPTURE_BLANK_IMAGE"
  | "CAPTURE_TRUNCATED"
  | "IMAGE_INVALID"
  | "VISUAL_DIMENSION_MISMATCH"
  | "VISUAL_REGRESSION_FAILED"
  | "BROWSER_LAUNCH_FAILED"
  | "BROWSER_CRASHED"
  | "STORAGE_PATH_UNSAFE"
  | "STORAGE_IO_ERROR"
  | "JOB_TIMEOUT"
  | "JOB_CANCELLED";

export type ErrorOrigin = "validation" | "security" | "engine" | "website";

const RETRYABLE_CODES = new Set<ErrorCode>([
  "NAVIGATION_TIMEOUT",
  "READINESS_TIMEOUT",
  "BROWSER_CRASHED",
  "BROWSER_LAUNCH_FAILED",
]);

export interface WebIntelErrorOptions {
  code: ErrorCode;
  message: string;
  origin: ErrorOrigin;
  retryable?: boolean | undefined;
  details?: Record<string, unknown> | undefined;
  cause?: unknown;
}

export interface SerializedError {
  name: string;
  code: ErrorCode;
  origin: ErrorOrigin;
  retryable: boolean;
  message: string;
  details: Record<string, unknown>;
}

/**
 * Structured error used across all WebIntel modules to separate engine failures,
 * website failures, security blocks, and validation errors.
 */
export class WebIntelError extends Error {
  readonly code: ErrorCode;
  readonly origin: ErrorOrigin;
  readonly retryable: boolean;
  readonly details: Record<string, unknown>;

  constructor(options: WebIntelErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "WebIntelError";
    this.code = options.code;
    this.origin = options.origin;
    this.retryable = options.retryable ?? RETRYABLE_CODES.has(options.code);
    this.details = options.details ?? {};
  }

  toJSON(): SerializedError {
    return {
      name: this.name,
      code: this.code,
      origin: this.origin,
      retryable: this.retryable,
      message: this.message,
      details: this.details,
    };
  }
}

export function isRetryableErrorCode(code: ErrorCode): boolean {
  return RETRYABLE_CODES.has(code);
}

/**
 * Normalizes unknown thrown values into a structured WebIntelError without hiding cause chains.
 */
export function toWebIntelError(
  error: unknown,
  fallbackCode: ErrorCode = "CAPTURE_FAILED",
  fallbackOrigin: ErrorOrigin = "engine",
): WebIntelError {
  if (error instanceof WebIntelError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new WebIntelError({
    code: fallbackCode,
    origin: fallbackOrigin,
    message,
    cause: error,
  });
}
