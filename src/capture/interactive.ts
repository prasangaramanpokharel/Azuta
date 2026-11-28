import type { Page } from "playwright";
import { WebIntelError } from "../contracts/errors.js";
import type { InteractiveStep } from "../contracts/schemas/capture.schema.js";
import type { ImageFormat, SecurityPolicy } from "../contracts/schemas/common.schema.js";
import type { SecretScrubber } from "../security/redactor.js";
import { sanitizeSlug } from "../security/path-safety.js";
import { assertUrlAllowed, type DnsLookupFn } from "../security/url-guard.js";
import type { RawCaptureItem } from "./types.js";

export interface InteractiveCaptureOptions {
  steps: InteractiveStep[];
  fullPage: boolean;
  format: ImageFormat;
  quality: number;
  omitBackground: boolean;
  generateOptimizedCopy: boolean;
  security: SecurityPolicy;
  scrubber: SecretScrubber;
  dnsLookup?: DnsLookupFn | undefined;
}

/**
 * Executes a deterministic sequence of user interactions (click, hover, fill, select, press, scroll, wait)
 * and captures each marked state transition.
 */
export async function captureInteractiveFlow(
  page: Page,
  options: InteractiveCaptureOptions,
): Promise<RawCaptureItem[]> {
  const captures: RawCaptureItem[] = [];

  for (let i = 0; i < options.steps.length; i++) {
    const step = options.steps[i]!;
    const stepLabel = step.name ?? `step-${i + 1}-${step.action}`;

    switch (step.action) {
      case "goto": {
        await assertUrlAllowed(step.url, options.security, options.dnsLookup);
        await page.goto(step.url, { waitUntil: "domcontentloaded" });
        break;
      }
      case "click": {
        await page.locator(step.selector).first().click({ timeout: 10_000 });
        break;
      }
      case "hover": {
        await page.locator(step.selector).first().hover({ timeout: 10_000 });
        break;
      }
      case "fill": {
        if (step.sensitive) {
          options.scrubber.addSecret(step.value);
        }
        await page.locator(step.selector).first().fill(step.value, { timeout: 10_000 });
        break;
      }
      case "select": {
        await page.locator(step.selector).first().selectOption(step.value, { timeout: 10_000 });
        break;
      }
      case "press": {
        if (step.selector) {
          await page.locator(step.selector).first().press(step.key, { timeout: 10_000 });
        } else {
          await page.keyboard.press(step.key);
        }
        break;
      }
      case "scrollTo": {
        await page.evaluate((y) => window.scrollTo(0, y), step.y);
        break;
      }
      case "waitForSelector": {
        try {
          await page.locator(step.selector).first().waitFor({
            state: "visible",
            timeout: step.timeoutMs,
          });
        } catch (err) {
          throw new WebIntelError({
            code: "SELECTOR_NOT_FOUND",
            origin: "website",
            retryable: false,
            message: `Interactive step "${stepLabel}" timed out waiting for "${step.selector}"`,
            cause: err,
          });
        }
        break;
      }
      case "waitForMs": {
        await page.waitForTimeout(step.ms);
        break;
      }
    }

    await page.waitForTimeout(80);

    if (step.capture) {
      const pngBuffer = await page.screenshot({
        fullPage: options.fullPage,
        type: "png",
        omitBackground: options.omitBackground,
      });
      captures.push({
        id: `step-${i + 1}-${sanitizeSlug(stepLabel, 32)}`,
        label: stepLabel,
        pngBuffer,
        format: options.format,
        quality: options.quality,
        omitBackground: options.omitBackground,
        generateOptimizedCopy: options.generateOptimizedCopy,
        captureMethod: options.fullPage ? "native" : "viewport",
        metadata: {
          stepIndex: i,
          action: step.action,
          url: options.scrubber.sanitizeUrl(page.url()),
        },
      });
    }
  }

  return captures;
}
