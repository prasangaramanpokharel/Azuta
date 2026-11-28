import pino from "pino";

export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal" | "silent";

export interface Logger {
  trace(obj: Record<string, unknown>, msg?: string): void;
  debug(obj: Record<string, unknown>, msg?: string): void;
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
  child(bindings: Record<string, unknown>): Logger;
}

export interface CreateLoggerOptions {
  level?: LogLevel | undefined;
  name?: string | undefined;
  redactPaths?: string[] | undefined;
}

const DEFAULT_REDACT_PATHS = [
  "*.bearerToken",
  "*.token",
  "*.password",
  "*.authorization",
  "*.Authorization",
  "*.cookie",
  "*.Cookie",
  "*.setCookie",
  "headers.authorization",
  "headers.Authorization",
  "headers.cookie",
  "headers.Cookie",
  "headers['x-api-key']",
];

/**
 * Creates a structured Pino logger with default secret-redaction rules.
 */
export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const pinoLogger = pino({
    name: options.name ?? "webintel",
    level: options.level ?? "info",
    redact: {
      paths: [...DEFAULT_REDACT_PATHS, ...(options.redactPaths ?? [])],
      censor: "[REDACTED_SECRET]",
    },
  });

  return wrapPino(pinoLogger);
}

function wrapPino(instance: pino.Logger): Logger {
  return {
    trace: (obj, msg) => (msg ? instance.trace(obj, msg) : instance.trace(obj)),
    debug: (obj, msg) => (msg ? instance.debug(obj, msg) : instance.debug(obj)),
    info: (obj, msg) => (msg ? instance.info(obj, msg) : instance.info(obj)),
    warn: (obj, msg) => (msg ? instance.warn(obj, msg) : instance.warn(obj)),
    error: (obj, msg) => (msg ? instance.error(obj, msg) : instance.error(obj)),
    child: (bindings) => wrapPino(instance.child(bindings)),
  };
}
