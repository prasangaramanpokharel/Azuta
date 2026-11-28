import type { DiffRegion } from "../contracts/schemas/manifest.schema.js";

/**
 * Clusters changed pixels from a pixelmatch diffMask RGBA buffer into bounding-box DiffRegions
 * using coarse grid connected-components so reports pinpoint exact changed UI areas.
 */
export function extractDiffRegions(
  diffMaskRgba: Uint8Array,
  width: number,
  height: number,
  cellSize = 16,
): DiffRegion[] {
  const cols = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  const totalPixels = Math.max(1, width * height);

  const cellCounts = new Uint32Array(cols * rows);
  const cellMinX = new Int32Array(cols * rows).fill(width);
  const cellMinY = new Int32Array(cols * rows).fill(height);
  const cellMaxX = new Int32Array(cols * rows).fill(-1);
  const cellMaxY = new Int32Array(cols * rows).fill(-1);

  for (let y = 0; y < height; y++) {
    const cy = Math.floor(y / cellSize);
    for (let x = 0; x < width; x++) {
      const alpha = diffMaskRgba[(y * width + x) * 4 + 3] ?? 0;
      if (alpha > 0) {
        const cx = Math.floor(x / cellSize);
        const idx = cy * cols + cx;
        cellCounts[idx] = (cellCounts[idx] ?? 0) + 1;
        if (x < (cellMinX[idx] ?? width)) cellMinX[idx] = x;
        if (y < (cellMinY[idx] ?? height)) cellMinY[idx] = y;
        if (x > (cellMaxX[idx] ?? -1)) cellMaxX[idx] = x;
        if (y > (cellMaxY[idx] ?? -1)) cellMaxY[idx] = y;
      }
    }
  }

  const visited = new Uint8Array(cols * rows);
  const regions: DiffRegion[] = [];
  const queue: number[] = [];

  for (let startIdx = 0; startIdx < cols * rows; startIdx++) {
    if (visited[startIdx] || (cellCounts[startIdx] ?? 0) === 0) continue;

    visited[startIdx] = 1;
    queue.push(startIdx);

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let pixelCount = 0;

    while (queue.length > 0) {
      const idx = queue.pop()!;
      pixelCount += cellCounts[idx] ?? 0;
      minX = Math.min(minX, cellMinX[idx] ?? width);
      minY = Math.min(minY, cellMinY[idx] ?? height);
      maxX = Math.max(maxX, cellMaxX[idx] ?? -1);
      maxY = Math.max(maxY, cellMaxY[idx] ?? -1);

      const cx = idx % cols;
      const cy = Math.floor(idx / cols);

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          const nIdx = ny * cols + nx;
          if (!visited[nIdx] && (cellCounts[nIdx] ?? 0) > 0) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }

    if (pixelCount > 0 && maxX >= minX && maxY >= minY) {
      regions.push({
        id: regions.length + 1,
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
        pixelCount,
        percentOfImage: Number(((pixelCount / totalPixels) * 100).toFixed(4)),
      });
    }
  }

  return regions.sort((a, b) => b.pixelCount - a.pixelCount);
}
