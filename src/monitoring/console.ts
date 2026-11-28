import type { ConsoleMessage, Page } from "playwright";
import type { ConsoleEntry } from "../contracts/schemas/manifest.schema.js";
import type { SecretScrubber } from "../security/redactor.js";

export interface ConsoleMonitor {
  entries: ConsoleEntry[];
  errorCount: () => number;
  warningCount: () => number;
  pageErrorCount: () => number;
  dispose: () => void;
}

const VALID_TYPES = new Set(["log", "info", "warn", "error", "debug"]);

export function attachConsoleMonitor(page: Page, scrubber: SecretScrubber): ConsoleMonitor {
  const entries: ConsoleEntry[] = [];
  let errors = 0;
  let warnings = 0;
  let pageErrors = 0;

  const onConsole = (msg: ConsoleMessage) => {
    const rawType = msg.type();
    const mappedType = (
      rawType === "warning" ? "warn" : VALID_TYPES.has(rawType) ? rawType : "log"
    ) as ConsoleEntry["type"];

    if (mappedType === "error") errors++;
    if (mappedType === "warn") warnings++;

    const loc = msg.location();
    entries.push({
      type: mappedType,
      origin: "website",
      text: scrubber.scrubText(msg.text()),
      timestamp: new Date().toISOString(),
      ...(loc.url
        ? {
            location: {
              url: scrubber.sanitizeUrl(loc.url),
              lineNumber: loc.lineNumber,
              columnNumber: loc.columnNumber,
            },
          }
        : {}),
    });
  };

  const onPageError = (err: Error) => {
    pageErrors++;
    entries.push({
      type: "pageerror",
      origin: "website",
      text: scrubber.scrubText(err.stack ?? err.message),
      timestamp: new Date().toISOString(),
    });
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);

  return {
    entries,
    errorCount: () => errors,
    warningCount: () => warnings,
    pageErrorCount: () => pageErrors,
    dispose: () => {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
    },
  };
}
