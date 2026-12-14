export interface CropRect {
  /** Normalized 0..1 coordinates on the source image */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Standard ISO/IEC 7810 ID-1 card aspect ratio (85.6mm x 53.98mm) */
export const ID_CARD_ASPECT = 85.6 / 53.98;

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('फ़ोटो पढ़ने में त्रुटि हुई। कृपया दूसरी फ़ोटो चुनें।'));
    };
    img.src = url;
  });
}

function clampByte(val: number): number {
  return val < 0 ? 0 : val > 255 ? 255 : val;
}

/**
 * Applies document-focused Auto Enhance:
 * brightness boost + contrast stretch + 3x3 sharpening kernel
 */
export function applyAutoEnhanceToCanvas(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return;

  const {width, height} = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const src = imgData.data;

  // Step 1: Brightness (+14) and Contrast (1.26x) for crisp paper & text
  const contrast = 1.26;
  const brightness = 14;
  const adjusted = new Uint8ClampedArray(src.length);

  for (let i = 0; i < src.length; i += 4) {
    adjusted[i] = clampByte((src[i] - 128) * contrast + 128 + brightness);
    adjusted[i + 1] = clampByte((src[i + 1] - 128) * contrast + 128 + brightness);
    adjusted[i + 2] = clampByte((src[i + 2] - 128) * contrast + 128 + brightness);
    adjusted[i + 3] = src[i + 3];
  }

  // Step 2: Mild 3x3 Unsharp / Sharpen convolution for legible text
  // Kernel: [0, -0.35, 0, -0.35, 2.4, -0.35, 0, -0.35, 0]
  const out = imgData.data;
  const sideWeight = -0.35;
  const centerWeight = 2.4;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const up = ((y - 1) * width + x) * 4;
      const down = ((y + 1) * width + x) * 4;
      const left = (y * width + (x - 1)) * 4;
      const right = (y * width + (x + 1)) * 4;

      for (let c = 0; c < 3; c++) {
        const val =
          adjusted[idx + c] * centerWeight +
          (adjusted[up + c] +
            adjusted[down + c] +
            adjusted[left + c] +
            adjusted[right + c]) *
            sideWeight;
        out[idx + c] = clampByte(val);
      }
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function canvasToJpegFile(
  canvas: HTMLCanvasElement,
  fileName: string,
  quality: number,
): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('इमेज प्रोसेस करने में समस्या हुई।'));
          return;
        }
        const safeBase = fileName.replace(/\.[^.]+$/, '') || 'document';
        resolve(new File([blob], `${safeBase}.jpg`, {type: 'image/jpeg'}));
      },
      'image/jpeg',
      quality,
    );
  });
}

export interface ProcessedImageResult {
  originalPreviewUrl: string;
  processedPreviewUrl: string;
  file: File;
  originalBytes: number;
  compressedBytes: number;
}

/**
 * Compresses an uploaded image for fast 4G upload and optionally applies Auto Enhance.
 */
export async function processImageForPrint(
  file: File,
  autoEnhance: boolean,
): Promise<ProcessedImageResult> {
  const img = await loadImageFromFile(file);

  const maxDim = 1800;
  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;
  if (targetW > maxDim || targetH > maxDim) {
    const ratio = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const origCanvas = document.createElement('canvas');
  origCanvas.width = targetW;
  origCanvas.height = targetH;
  const origCtx = origCanvas.getContext('2d');
  if (!origCtx) {
    throw new Error('ब्राउज़र कैनवास समर्थित नहीं है।');
  }
  origCtx.fillStyle = '#ffffff';
  origCtx.fillRect(0, 0, targetW, targetH);
  origCtx.drawImage(img, 0, 0, targetW, targetH);

  const originalPreviewUrl = origCanvas.toDataURL('image/jpeg', 0.72);

  const procCanvas = document.createElement('canvas');
  procCanvas.width = targetW;
  procCanvas.height = targetH;
  const procCtx = procCanvas.getContext('2d');
  if (!procCtx) {
    throw new Error('ब्राउज़र कैनवास समर्थित नहीं है।');
  }
  procCtx.drawImage(origCanvas, 0, 0);

  if (autoEnhance) {
    applyAutoEnhanceToCanvas(procCanvas);
  }

  const processedPreviewUrl = procCanvas.toDataURL('image/jpeg', 0.78);
  const outputFile = await canvasToJpegFile(
    procCanvas,
    autoEnhance ? `enhanced_${file.name}` : file.name,
    0.78,
  );

  return {
    originalPreviewUrl,
    processedPreviewUrl,
    file: outputFile,
    originalBytes: file.size,
    compressedBytes: outputFile.size,
  };
}

/**
 * Computes default centered ID-card aspect crop rect for an image.
 */
export function getDefaultIdCrop(imgWidth: number, imgHeight: number): CropRect {
  const imgAspect = imgWidth / imgHeight;
  if (imgAspect > ID_CARD_ASPECT) {
    const h = 0.86;
    const w = Math.min(0.94, (h * imgHeight * ID_CARD_ASPECT) / imgWidth);
    return {
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    };
  }
  const w = 0.9;
  const h = Math.min(0.92, (w * imgWidth) / (ID_CARD_ASPECT * imgHeight));
  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  };
}

export interface SmartIdSheetInput {
  frontFile: File;
  backFile: File;
  frontCrop: CropRect;
  backCrop: CropRect;
  autoEnhance: boolean;
}

/**
 * Crops front & back ID photos to ISO ID-1 proportions and arranges both
 * cleanly on a single print-ready A4 sheet (1240 x 1754 px).
 */
export async function buildSmartIdA4Sheet(
  input: SmartIdSheetInput,
): Promise<{previewDataUrl: string; file: File}> {
  const [frontImg, backImg] = await Promise.all([
    loadImageFromFile(input.frontFile),
    loadImageFromFile(input.backFile),
  ]);

  // A4 at 150 DPI: 1240 x 1754 px (210mm x 297mm)
  // Real ID card is 85.6mm x 53.98mm -> at 150 DPI (~5.905 px/mm) = 506 x 319 px
  // Slightly crisp scaled display for clear photocopy: 660 x 416 px centered nicely
  const A4_W = 1240;
  const A4_H = 1754;
  const CARD_W = 660;
  const CARD_H = Math.round(CARD_W / ID_CARD_ASPECT);

  const renderCroppedCard = (img: HTMLImageElement, crop: CropRect) => {
    const cardCanvas = document.createElement('canvas');
    cardCanvas.width = CARD_W;
    cardCanvas.height = CARD_H;
    const ctx = cardCanvas.getContext('2d');
    if (!ctx) throw new Error('कैनवास त्रुटि');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    const sx = Math.max(0, Math.round(crop.x * img.naturalWidth));
    const sy = Math.max(0, Math.round(crop.y * img.naturalHeight));
    const sw = Math.max(1, Math.round(crop.w * img.naturalWidth));
    const sh = Math.max(1, Math.round(crop.h * img.naturalHeight));

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, CARD_W, CARD_H);

    if (input.autoEnhance) {
      applyAutoEnhanceToCanvas(cardCanvas);
    }
    return cardCanvas;
  };

  const frontCanvas = renderCroppedCard(frontImg, input.frontCrop);
  const backCanvas = renderCroppedCard(backImg, input.backCrop);

  const a4Canvas = document.createElement('canvas');
  a4Canvas.width = A4_W;
  a4Canvas.height = A4_H;
  const ctx = a4Canvas.getContext('2d');
  if (!ctx) throw new Error('कैनवास त्रुटि');

  // Crisp pure white A4 paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);

  const centerX = Math.round((A4_W - CARD_W) / 2);
  const frontY = 230;
  const backY = frontY + CARD_H + 150;

  // Draw subtle cut borders around front & back cards
  const drawCardWithFrame = (card: HTMLCanvasElement, y: number) => {
    ctx.drawImage(card, centerX, y, CARD_W, CARD_H);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(centerX, y, CARD_W, CARD_H);
  };

  drawCardWithFrame(frontCanvas, frontY);
  drawCardWithFrame(backCanvas, backY);

  const previewDataUrl = a4Canvas.toDataURL('image/jpeg', 0.82);
  const file = await canvasToJpegFile(a4Canvas, 'smart_id_a4_sheet.jpg', 0.84);

  return {previewDataUrl, file};
}

export function formatBytesHindi(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
