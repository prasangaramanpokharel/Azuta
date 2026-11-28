import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { WebIntelError } from "../contracts/errors.js";
import type { ArtifactBucket, StoragePort } from "../contracts/ports.js";
import { resolveSafePath } from "../security/path-safety.js";

/**
 * Path-safe, atomic local filesystem StoragePort implementation.
 */
export class LocalFilesystemStorage implements StoragePort {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  resolvePath(bucket: ArtifactBucket, relativePath: string): string {
    return resolveSafePath(this.baseDir, bucket, relativePath);
  }

  async writeBuffer(bucket: ArtifactBucket, relativePath: string, data: Buffer): Promise<string> {
    const target = this.resolvePath(bucket, relativePath);
    const dir = path.dirname(target);
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${target}.tmp-${crypto.randomBytes(4).toString("hex")}`;
    try {
      await fs.writeFile(tmp, data);
      await fs.rename(tmp, target);
      return target;
    } catch (err) {
      await fs.unlink(tmp).catch(() => {});
      throw new WebIntelError({
        code: "STORAGE_IO_ERROR",
        origin: "engine",
        message: `Failed writing artifact "${relativePath}" in bucket "${bucket}"`,
        cause: err,
      });
    }
  }

  async writeText(bucket: ArtifactBucket, relativePath: string, content: string): Promise<string> {
    return this.writeBuffer(bucket, relativePath, Buffer.from(content, "utf-8"));
  }

  async readBuffer(bucket: ArtifactBucket, relativePath: string): Promise<Buffer> {
    const target = this.resolvePath(bucket, relativePath);
    try {
      return await fs.readFile(target);
    } catch (err) {
      throw new WebIntelError({
        code: "STORAGE_IO_ERROR",
        origin: "engine",
        message: `Failed reading artifact "${relativePath}" from bucket "${bucket}"`,
        cause: err,
      });
    }
  }

  async readText(bucket: ArtifactBucket, relativePath: string): Promise<string> {
    const buf = await this.readBuffer(bucket, relativePath);
    return buf.toString("utf-8");
  }

  async exists(bucket: ArtifactBucket, relativePath: string): Promise<boolean> {
    const target = this.resolvePath(bucket, relativePath);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }

  async remove(bucket: ArtifactBucket, relativePath: string): Promise<void> {
    const target = this.resolvePath(bucket, relativePath);
    await fs.unlink(target).catch(() => {});
  }

  async list(bucket: ArtifactBucket, prefix = ""): Promise<string[]> {
    const dir = this.resolvePath(bucket, prefix);
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries.filter((e) => e.isFile()).map((e) => e.name);
    } catch {
      return [];
    }
  }
}
