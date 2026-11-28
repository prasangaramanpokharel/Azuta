import type { ImageFormat } from "../contracts/schemas/common.schema.js";

export interface RawCaptureItem {
  id: string;
  label: string;
  pngBuffer: Buffer;
  format: ImageFormat;
  quality: number;
  omitBackground: boolean;
  generateOptimizedCopy: boolean;
  captureMethod: "native" | "tiled" | "element" | "viewport";
  tileCount?: number | undefined;
  expectedWidth?: number | undefined;
  expectedHeight?: number | undefined;
  checkBottomStrip?: boolean | undefined;
  metadata?: Record<string, unknown> | undefined;
}
