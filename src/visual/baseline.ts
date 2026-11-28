import type { StoragePort } from "../contracts/ports.js";
import { sanitizeSlug } from "../security/path-safety.js";

export interface BaselineEntry {
  key: string;
  imageRelPath: string;
  metaRelPath: string;
}

/**
 * Manages approved baseline screenshots keyed by logical name (e.g. "home-desktop").
 */
export class BaselineManager {
  private readonly storage: StoragePort;

  constructor(storage: StoragePort) {
    this.storage = storage;
  }

  private toPaths(baselineKey: string): { imageRel: string; metaRel: string; key: string } {
    const safeKey = sanitizeSlug(baselineKey, 80);
    return {
      key: safeKey,
      imageRel: `${safeKey}.png`,
      metaRel: `${safeKey}.json`,
    };
  }

  async exists(baselineKey: string): Promise<boolean> {
    const { imageRel } = this.toPaths(baselineKey);
    return this.storage.exists("baselines", imageRel);
  }

  resolveImagePath(baselineKey: string): string {
    const { imageRel } = this.toPaths(baselineKey);
    return this.storage.resolvePath("baselines", imageRel);
  }

  async readBaseline(baselineKey: string): Promise<Buffer> {
    const { imageRel } = this.toPaths(baselineKey);
    return this.storage.readBuffer("baselines", imageRel);
  }

  async approveBaseline(
    baselineKey: string,
    pngBuffer: Buffer,
    metadata: Record<string, unknown> = {},
  ): Promise<BaselineEntry> {
    const { key, imageRel, metaRel } = this.toPaths(baselineKey);
    await this.storage.writeBuffer("baselines", imageRel, pngBuffer);
    await this.storage.writeText(
      "baselines",
      metaRel,
      JSON.stringify(
        {
          key,
          approvedAt: new Date().toISOString(),
          ...metadata,
        },
        null,
        2,
      ),
    );
    return { key, imageRelPath: imageRel, metaRelPath: metaRel };
  }

  async listBaselines(): Promise<string[]> {
    const files = await this.storage.list("baselines");
    return files.filter((f) => f.endsWith(".png")).map((f) => f.replace(/\.png$/, ""));
  }

  async pruneBaseline(baselineKey: string): Promise<void> {
    const { imageRel, metaRel } = this.toPaths(baselineKey);
    await this.storage.remove("baselines", imageRel);
    await this.storage.remove("baselines", metaRel);
  }
}
