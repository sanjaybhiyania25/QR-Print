import {jsPDF} from 'jspdf';
import {getLoadedOpenCv} from './opencvLoader';

export interface Point2D {
  /** Normalized 0..1 coordinates relative to image width/height */
  x: number;
  y: number;
}

export type ScanFilterType = 'original' | 'auto' | 'bw' | 'grayscale' | 'magic';

export interface ScannedPage {
  id: string;
  /** Original captured (EXIF-corrected / rotated) data URL for re-cropping */
  sourceDataUrl: string;
  /** 4 normalized corner points [TL, TR, BR, BL] */
  corners: [Point2D, Point2D, Point2D, Point2D];
  /** Perspective-warped image data URL (unfiltered, capped at 1600px) */
  croppedDataUrl: string;
  /** Final filtered data URL shown in thumbnails & exported */
  filteredDataUrl: string;
  /** Filter settings saved for re-editing */
  filter: ScanFilterType;
  brightness: number; // -50..50
  contrast: number; // -50..50
  width: number;
  height: number;
}

export const MAX_SCAN_LONG_SIDE = 1600;
export const SCAN_JPEG_QUALITY = 0.8;
export const FALLBACK_INSET_RATIO = 0.05; // 5% inside the image edges

/** Returns a safe fallback crop box placed 5% inside the image edges. */
export function getFallbackInsetQuad(): [Point2D, Point2D, Point2D, Point2D] {
  const m = FALLBACK_INSET_RATIO;
  return [
    {x: m, y: m},
    {x: 1 - m, y: m},
    {x: 1 - m, y: 1 - m},
    {x: m, y: 1 - m},
  ];
}

// Keep alias for compatibility
export const getFullImageQuad = getFallbackInsetQuad;

export function createPageId(): string {
  return `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function clampByte(val: number): number {
  return val < 0 ? 0 : val > 255 ? 255 : val;
}

/**
 * Yields to the browser paint loop so loaders ("Detecting...") appear immediately
 * on Android Chrome before OpenCV WASM runs.
 */
export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.setTimeout(resolve, 16);
    });
  });
}

/**
 * Orders 4 arbitrary corner points as [Top-Left, Top-Right, Bottom-Right, Bottom-Left].
 * Uses centroid-angle sorting as a sanity guard against crossed/degenerate quads.
 */
export function orderQuadPoints(
  pts: Point2D[],
): [Point2D, Point2D, Point2D, Point2D] {
  const clean = pts.slice(0, 4).map((p) => ({
    x: clamp(p.x, 0, 1),
    y: clamp(p.y, 0, 1),
  }));

  // Standard sum/diff heuristic for rectangle-like quads
  const sums = clean.map((p) => p.x + p.y);
  const diffs = clean.map((p) => p.y - p.x);

  const tlIdx = sums.indexOf(Math.min(...sums));
  const brIdx = sums.indexOf(Math.max(...sums));
  const trIdx = diffs.indexOf(Math.min(...diffs));
  const blIdx = diffs.indexOf(Math.max(...diffs));

  const uniqueIndices = new Set([tlIdx, trIdx, brIdx, blIdx]);
  if (uniqueIndices.size === 4) {
    return [clean[tlIdx], clean[trIdx], clean[brIdx], clean[blIdx]];
  }

  // Fallback for strongly tilted quads: sort clockwise around centroid, then start at TL
  const cx = clean.reduce((s, p) => s + p.x, 0) / 4;
  const cy = clean.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...clean].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );

  // Rotate array so the point with smallest (x + y) is first (TL)
  let start = 0;
  let minSum = Infinity;
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i].x + sorted[i].y;
    if (s < minSum) {
      minSum = s;
      start = i;
    }
  }

  return [
    sorted[start % 4],
    sorted[(start + 1) % 4],
    sorted[(start + 2) % 4],
    sorted[(start + 3) % 4],
  ];
}

export function computeQuadAreaRatio(pts: Point2D[]): number {
  if (pts.length !== 4) return 0;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) * 0.5;
}

/**
 * Reads JPEG EXIF Orientation tag (0x0112) from binary header (returns 1..8).
 */
async function readJpegExifOrientation(file: File): Promise<number> {
  if (!file.type.includes('jpeg') && !/\.jpe?g$/i.test(file.name)) {
    return 1;
  }
  try {
    const slice = await file.slice(0, 65536).arrayBuffer();
    const view = new DataView(slice);
    if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
      return 1;
    }

    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xffe1) {
        // APP1 segment
        const length = view.getUint16(offset, false);
        if (offset + 8 > view.byteLength) break;
        // Check "Exif\0\0"
        if (view.getUint32(offset + 2, false) !== 0x45786966) {
          offset += length;
          continue;
        }
        const tiffStart = offset + 8;
        if (tiffStart + 8 > view.byteLength) break;
        const littleEndian = view.getUint16(tiffStart, false) === 0x4949;
        const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const dirStart = tiffStart + ifdOffset;
        if (dirStart + 2 > view.byteLength) break;

        const tags = view.getUint16(dirStart, littleEndian);
        for (let i = 0; i < tags; i++) {
          const entryOffset = dirStart + 2 + i * 12;
          if (entryOffset + 12 > view.byteLength) break;
          if (view.getUint16(entryOffset, littleEndian) === 0x0112) {
            return view.getUint16(entryOffset + 8, littleEndian);
          }
        }
        return 1;
      } else if ((marker & 0xff00) !== 0xff00) {
        break;
      } else {
        const length = view.getUint16(offset, false);
        offset += length;
      }
    }
  } catch {
    return 1;
  }
  return 1;
}

function drawImageWithExifOrientation(
  img: HTMLImageElement,
  orientation: number,
  maxLongSide: number,
): HTMLCanvasElement {
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  const swapDims = orientation >= 5 && orientation <= 8;

  const orientedW = swapDims ? natH : natW;
  const orientedH = swapDims ? natW : natH;

  let scale = 1;
  if (orientedW > maxLongSide || orientedH > maxLongSide) {
    scale = Math.min(maxLongSide / orientedW, maxLongSide / orientedH);
  }

  const drawW = Math.max(1, Math.round(natW * scale));
  const drawH = Math.max(1, Math.round(natH * scale));
  const outW = swapDims ? drawH : drawW;
  const outH = swapDims ? drawW : drawH;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, drawW, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, drawW, drawH);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, drawH);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, drawH, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, drawH, drawW);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, drawW);
      break;
    default:
      break;
  }

  ctx.drawImage(img, 0, 0, drawW, drawH);
  return canvas;
}

export function loadImageFromDataUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Image could not be loaded for processing.'));
    img.src = url;
  });
}

/**
 * Loads a phone photo File onto a canvas with guaranteed EXIF orientation handling.
 * Uses createImageBitmap({ imageOrientation: 'from-image' }) when supported,
 * with explicit binary EXIF transform fallback for older Android browsers/WebViews.
 */
export async function fileToNormalizedCanvas(
  file: File,
  maxLongSide = MAX_SCAN_LONG_SIDE,
): Promise<HTMLCanvasElement> {
  // Fast modern path: createImageBitmap respects EXIF natively when requested
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      try {
        let dstW = bitmap.width;
        let dstH = bitmap.height;
        if (dstW > maxLongSide || dstH > maxLongSide) {
          const scale = Math.min(maxLongSide / dstW, maxLongSide / dstH);
          dstW = Math.max(1, Math.round(dstW * scale));
          dstH = Math.max(1, Math.round(dstH * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = dstW;
        canvas.height = dstH;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, dstW, dstH);
          ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        }
        return canvas;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement + manual EXIF parser
    }
  }

  const orientation = await readJpegExifOrientation(file);
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageFromDataUrl(objectUrl);
    // Modern browsers already auto-orient <img>, so check if natural dimensions
    // already reflect EXIF rotation to avoid double-rotating!
    const swapDims = orientation >= 5 && orientation <= 8;
    const isAlreadyPortraitOrAuto =
      orientation === 1 || (swapDims && img.naturalHeight > img.naturalWidth);
    const effectiveOrientation = isAlreadyPortraitOrAuto ? 1 : orientation;
    return drawImageWithExifOrientation(img, effectiveOrientation, maxLongSide);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function imageToCanvas(
  img: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  maxLongSide = MAX_SCAN_LONG_SIDE,
): HTMLCanvasElement {
  const srcW =
    img instanceof HTMLVideoElement
      ? img.videoWidth
      : img instanceof HTMLImageElement
        ? img.naturalWidth
        : img.width;
  const srcH =
    img instanceof HTMLVideoElement
      ? img.videoHeight
      : img instanceof HTMLImageElement
        ? img.naturalHeight
        : img.height;

  let dstW = Math.max(1, srcW);
  let dstH = Math.max(1, srcH);
  if (dstW > maxLongSide || dstH > maxLongSide) {
    const scale = Math.min(maxLongSide / dstW, maxLongSide / dstH);
    dstW = Math.max(1, Math.round(dstW * scale));
    dstH = Math.max(1, Math.round(dstH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = dstW;
  canvas.height = dstH;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(img, 0, 0, dstW, dstH);
  }
  return canvas;
}

export function rotateCanvas90CW(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.height;
  out.height = src.width;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.translate(out.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(src, 0, 0);
  }
  return out;
}

/**
 * Applies OpenCV getPerspectiveTransform + warpPerspective to output a flat,
 * straightened top-down document canvas. Falls back to bounding-box crop if needed.
 */
export function warpDocumentPerspective(
  sourceCanvas: HTMLCanvasElement,
  corners: [Point2D, Point2D, Point2D, Point2D],
  maxLongSide = MAX_SCAN_LONG_SIDE,
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const [tl, tr, br, bl] = orderQuadPoints(corners).map((p) => ({
    x: p.x * w,
    y: p.y * h,
  }));

  const widthTop = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const widthBottom = Math.hypot(br.x - bl.x, br.y - bl.y);
  const heightLeft = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const heightRight = Math.hypot(br.x - tr.x, br.y - tr.y);

  let dstW = Math.max(40, Math.round(Math.max(widthTop, widthBottom)));
  let dstH = Math.max(40, Math.round(Math.max(heightLeft, heightRight)));

  if (dstW > maxLongSide || dstH > maxLongSide) {
    const scale = Math.min(maxLongSide / dstW, maxLongSide / dstH);
    dstW = Math.max(40, Math.round(dstW * scale));
    dstH = Math.max(40, Math.round(dstH * scale));
  }

  const cv = getLoadedOpenCv();
  if (cv) {
    const src = cv.imread(sourceCanvas);
    const dst = new cv.Mat();
    const srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      tl.x,
      tl.y,
      tr.x,
      tr.y,
      br.x,
      br.y,
      bl.x,
      bl.y,
    ]);
    const dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0,
      0,
      dstW - 1,
      0,
      dstW - 1,
      dstH - 1,
      0,
      dstH - 1,
    ]);
    const M = cv.getPerspectiveTransform(srcTri, dstTri);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = dstW;
    outCanvas.height = dstH;

    try {
      cv.warpPerspective(
        src,
        dst,
        M,
        new cv.Size(dstW, dstH),
        cv.INTER_LINEAR,
        cv.BORDER_CONSTANT,
      );
      cv.imshow(outCanvas, dst);
      return outCanvas;
    } catch {
      // Fall through to canvas bounding-box crop
    } finally {
      src.delete();
      dst.delete();
      srcTri.delete();
      dstTri.delete();
      M.delete();
    }
  }

  // Fallback bounding-box crop when OpenCV isn't available
  const minX = Math.max(0, Math.floor(Math.min(tl.x, tr.x, br.x, bl.x)));
  const minY = Math.max(0, Math.floor(Math.min(tl.y, tr.y, br.y, bl.y)));
  const maxX = Math.min(w, Math.ceil(Math.max(tl.x, tr.x, br.x, bl.x)));
  const maxY = Math.min(h, Math.ceil(Math.max(tl.y, tr.y, br.y, bl.y)));

  const fallback = document.createElement('canvas');
  fallback.width = dstW;
  fallback.height = dstH;
  const ctx = fallback.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(
      sourceCanvas,
      minX,
      minY,
      Math.max(1, maxX - minX),
      Math.max(1, maxY - minY),
      0,
      0,
      dstW,
      dstH,
    );
  }
  return fallback;
}

/**
 * Pure JS integral-image adaptive threshold fallback (clean scanner B&W look).
 */
function applyJsAdaptiveThreshold(
  canvas: HTMLCanvasElement,
  radius = 12,
  cOffset = 10,
): void {
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return;
  const {width: w, height: h} = canvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    gray[i] = Math.round(
      0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2],
    );
  }

  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[(y - 1) * w + (x - 1)];
      integral[y * stride + x] = integral[(y - 1) * stride + x] + rowSum;
    }
  }

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const mean = sum / count;
      const v = gray[y * w + x] < mean - cOffset ? 22 : 255;
      const idx = (y * w + x) * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function applyUnsharpMask(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  strength = 0.35,
): void {
  const copy = new Uint8ClampedArray(data);
  const center = 1 + 4 * strength;
  const side = -strength;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      const up = ((y - 1) * w + x) * 4;
      const down = ((y + 1) * w + x) * 4;
      const left = (y * w + (x - 1)) * 4;
      const right = (y * w + (x + 1)) * 4;
      for (let c = 0; c < 3; c++) {
        data[idx + c] = clampByte(
          copy[idx + c] * center +
            (copy[up + c] + copy[down + c] + copy[left + c] + copy[right + c]) *
              side,
        );
      }
    }
  }
}

/**
 * Applies the selected document scanner filter + brightness/contrast adjustments
 * onto a new canvas, keeping OpenCV memory strictly cleaned up.
 */
export function applyScannerFilter(
  croppedCanvas: HTMLCanvasElement,
  filter: ScanFilterType,
  brightness = 0, // -50..50
  contrast = 0, // -50..50
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = croppedCanvas.width;
  out.height = croppedCanvas.height;
  const ctx = out.getContext('2d', {willReadFrequently: true});
  if (!ctx) return out;
  ctx.drawImage(croppedCanvas, 0, 0);

  const bShift = brightness * 2.1; // map -50..50 -> -105..105
  const cFactor = (100 + contrast * 1.4) / 100;

  if (filter === 'bw') {
    if (brightness !== 0 || contrast !== 0) {
      const pre = ctx.getImageData(0, 0, out.width, out.height);
      const pd = pre.data;
      for (let i = 0; i < pd.length; i += 4) {
        pd[i] = clampByte((pd[i] - 128) * cFactor + 128 + bShift);
        pd[i + 1] = clampByte((pd[i + 1] - 128) * cFactor + 128 + bShift);
        pd[i + 2] = clampByte((pd[i + 2] - 128) * cFactor + 128 + bShift);
      }
      ctx.putImageData(pre, 0, 0);
    }

    const cv = getLoadedOpenCv();
    if (cv) {
      const src = cv.imread(out);
      const gray = new cv.Mat();
      const smooth = new cv.Mat();
      const thresh = new cv.Mat();
      const rgba = new cv.Mat();
      try {
        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        cv.medianBlur(gray, smooth, 3);
        const blockSize = Math.max(
          15,
          Math.min(31, Math.round(Math.min(out.width, out.height) / 55) | 1),
        );
        cv.adaptiveThreshold(
          smooth,
          thresh,
          255,
          cv.ADAPTIVE_THRESH_GAUSSIAN_C,
          cv.THRESH_BINARY,
          blockSize % 2 === 0 ? blockSize + 1 : blockSize,
          11,
        );
        cv.cvtColor(thresh, rgba, cv.COLOR_GRAY2RGBA);
        cv.imshow(out, rgba);
        return out;
      } catch {
        applyJsAdaptiveThreshold(out);
        return out;
      } finally {
        src.delete();
        gray.delete();
        smooth.delete();
        thresh.delete();
        rgba.delete();
      }
    } else {
      applyJsAdaptiveThreshold(out);
      return out;
    }
  }

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;

  if (filter === 'grayscale') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = clampByte((lum - 128) * cFactor * 1.15 + 128 + bShift + 8);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
    applyUnsharpMask(d, out.width, out.height, 0.2);
  } else if (filter === 'auto') {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = clampByte((d[i] - 128) * (cFactor * 1.24) + 128 + bShift + 14);
      d[i + 1] = clampByte((d[i + 1] - 128) * (cFactor * 1.24) + 128 + bShift + 14);
      d[i + 2] = clampByte((d[i + 2] - 128) * (cFactor * 1.24) + 128 + bShift + 14);
    }
    applyUnsharpMask(d, out.width, out.height, 0.35);
  } else if (filter === 'magic') {
    const hist = new Uint32Array(256);
    const totalPixels = out.width * out.height;
    for (let i = 0; i < d.length; i += 4) {
      const l = Math.min(
        255,
        Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]),
      );
      hist[l]++;
    }
    let acc = 0;
    let whitePoint = 235;
    for (let i = 255; i >= 120; i--) {
      acc += hist[i];
      if (acc >= totalPixels * 0.08) {
        whitePoint = i;
        break;
      }
    }
    const whiteGain = Math.min(1.65, 250 / Math.max(130, whitePoint));
    const sat = 1.28;

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] * whiteGain;
      let g = d[i + 1] * whiteGain;
      let b = d[i + 2] * whiteGain;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 225) {
        const pull = Math.min(1, (lum - 225) / 28);
        r += (255 - r) * pull;
        g += (255 - g) * pull;
        b += (255 - b) * pull;
      } else {
        r = lum + (r - lum) * sat;
        g = lum + (g - lum) * sat;
        b = lum + (b - lum) * sat;
      }
      d[i] = clampByte((r - 128) * (cFactor * 1.16) + 128 + bShift);
      d[i + 1] = clampByte((g - 128) * (cFactor * 1.16) + 128 + bShift);
      d[i + 2] = clampByte((b - 128) * (cFactor * 1.16) + 128 + bShift);
    }
    applyUnsharpMask(d, out.width, out.height, 0.3);
  } else if (brightness !== 0 || contrast !== 0) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = clampByte((d[i] - 128) * cFactor + 128 + bShift);
      d[i + 1] = clampByte((d[i + 1] - 128) * cFactor + 128 + bShift);
      d[i + 2] = clampByte((d[i + 2] - 128) * cFactor + 128 + bShift);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

export async function dataUrlToCompressedJpegFile(
  dataUrl: string,
  fileName: string,
  maxLongSide = MAX_SCAN_LONG_SIDE,
  quality = SCAN_JPEG_QUALITY,
): Promise<File> {
  const img = await loadImageFromDataUrl(dataUrl);
  const canvas = imageToCanvas(img, maxLongSide);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to export scanned image.'));
          return;
        }
        const safeName = fileName.endsWith('.jpg') ? fileName : `${fileName}.jpg`;
        resolve(new File([blob], safeName, {type: 'image/jpeg'}));
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Builds an A4 PDF (210 x 297 mm) with proper 10mm margins containing all scanned pages.
 */
export async function buildScannedPdf(
  pages: ScannedPage[],
  fileBaseName = 'scanned_document',
  onProgress?: (percent: number) => void,
): Promise<File> {
  if (pages.length === 0) {
    throw new Error('No pages available to build PDF.');
  }

  const marginMm = 10;
  let pdf: jsPDF | null = null;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const img = await loadImageFromDataUrl(page.filteredDataUrl);
    const canvas = imageToCanvas(img, MAX_SCAN_LONG_SIDE);
    const jpegDataUrl = canvas.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);

    const isLandscape = canvas.width > canvas.height;
    const orientation = isLandscape ? 'landscape' : 'portrait';
    const pageW = isLandscape ? 297 : 210;
    const pageH = isLandscape ? 210 : 297;

    if (!pdf) {
      pdf = new jsPDF({
        orientation,
        unit: 'mm',
        format: 'a4',
        compress: true,
      });
    } else {
      pdf.addPage('a4', orientation);
    }

    const usableW = pageW - marginMm * 2;
    const usableH = pageH - marginMm * 2;
    const imgRatio = canvas.width / canvas.height;
    let drawW = usableW;
    let drawH = drawW / imgRatio;
    if (drawH > usableH) {
      drawH = usableH;
      drawW = drawH * imgRatio;
    }

    const offsetX = (pageW - drawW) / 2;
    const offsetY = (pageH - drawH) / 2;
    pdf.addImage(
      jpegDataUrl,
      'JPEG',
      offsetX,
      offsetY,
      drawW,
      drawH,
      undefined,
      'FAST',
    );

    onProgress?.(Math.round(((i + 1) / pages.length) * 100));
  }

  const blob = pdf!.output('blob');
  const stamp = new Date().toISOString().slice(0, 10);
  return new File([blob], `${fileBaseName}_${stamp}.pdf`, {
    type: 'application/pdf',
  });
}
