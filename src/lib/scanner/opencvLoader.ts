// Dynamically loads OpenCV.js from the official CDN once per session with safe typed access.

export interface OpenCvMat {
  rows: number;
  cols: number;
  data: Uint8Array;
  data32S: Int32Array;
  delete(): void;
  clone(): OpenCvMat;
}

export interface OpenCvMatVector {
  size(): number;
  get(index: number): OpenCvMat;
  delete(): void;
}

export interface OpenCvInstance {
  Mat: new (rows?: number, cols?: number, type?: number) => OpenCvMat;
  MatVector: new () => OpenCvMatVector;
  Size: new (width: number, height: number) => unknown;
  Point: new (x: number, y: number) => unknown;
  CV_32FC2: number;
  COLOR_RGBA2GRAY: number;
  COLOR_GRAY2RGBA: number;
  RETR_LIST: number;
  RETR_EXTERNAL: number;
  CHAIN_APPROX_SIMPLE: number;
  ADAPTIVE_THRESH_GAUSSIAN_C: number;
  THRESH_BINARY: number;
  THRESH_OTSU: number;
  INTER_LINEAR: number;
  BORDER_CONSTANT: number;
  MORPH_RECT: number;
  MORPH_CLOSE: number;
  imread(canvas: HTMLCanvasElement): OpenCvMat;
  imshow(canvas: HTMLCanvasElement, mat: OpenCvMat): void;
  cvtColor(src: OpenCvMat, dst: OpenCvMat, code: number): void;
  GaussianBlur(
    src: OpenCvMat,
    dst: OpenCvMat,
    ksize: unknown,
    sigmaX: number,
    sigmaY?: number,
  ): void;
  Canny(
    src: OpenCvMat,
    dst: OpenCvMat,
    threshold1: number,
    threshold2: number,
    apertureSize?: number,
    L2gradient?: boolean,
  ): void;
  getStructuringElement(shape: number, ksize: unknown): OpenCvMat;
  dilate(src: OpenCvMat, dst: OpenCvMat, kernel: OpenCvMat): void;
  morphologyEx(
    src: OpenCvMat,
    dst: OpenCvMat,
    op: number,
    kernel: OpenCvMat,
  ): void;
  threshold(
    src: OpenCvMat,
    dst: OpenCvMat,
    thresh: number,
    maxval: number,
    type: number,
  ): number;
  findContours(
    image: OpenCvMat,
    contours: OpenCvMatVector,
    hierarchy: OpenCvMat,
    mode: number,
    method: number,
  ): void;
  contourArea(contour: OpenCvMat): number;
  arcLength(curve: OpenCvMat, closed: boolean): number;
  approxPolyDP(
    curve: OpenCvMat,
    approxCurve: OpenCvMat,
    epsilon: number,
    closed: boolean,
  ): void;
  isContourConvex(contour: OpenCvMat): boolean;
  matFromArray(
    rows: number,
    cols: number,
    type: number,
    array: number[],
  ): OpenCvMat;
  getPerspectiveTransform(src: OpenCvMat, dst: OpenCvMat): OpenCvMat;
  warpPerspective(
    src: OpenCvMat,
    dst: OpenCvMat,
    M: OpenCvMat,
    dsize: unknown,
    flags?: number,
    borderMode?: number,
  ): void;
  adaptiveThreshold(
    src: OpenCvMat,
    dst: OpenCvMat,
    maxValue: number,
    adaptiveMethod: number,
    thresholdType: number,
    blockSize: number,
    C: number,
  ): void;
  medianBlur(src: OpenCvMat, dst: OpenCvMat, ksize: number): void;
}

declare global {
  interface Window {
    cv?: OpenCvInstance & {
      onRuntimeInitialized?: () => void;
    };
  }
}

const OPENCV_CDNS = [
  'https://docs.opencv.org/4.9.0/opencv.js',
  'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.9.0-release.3/dist/opencv.js',
];

let loadPromise: Promise<OpenCvInstance> | null = null;

function isOpenCvReady(): boolean {
  return Boolean(window.cv && typeof window.cv.Mat === 'function');
}

function loadFromScriptUrl(url: string, timeoutMs = 22000): Promise<OpenCvInstance> {
  return new Promise((resolve, reject) => {
    if (isOpenCvReady() && window.cv) {
      resolve(window.cv);
      return;
    }

    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.crossOrigin = 'anonymous';

    let settled = false;
    let pollTimer: number | undefined;
    let timeoutTimer: number | undefined;

    const cleanup = () => {
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      if (timeoutTimer !== undefined) window.clearTimeout(timeoutTimer);
    };

    const finishOk = () => {
      if (settled || !window.cv) return;
      settled = true;
      cleanup();
      resolve(window.cv);
    };

    const finishErr = (reason: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      script.remove();
      reject(new Error(reason));
    };

    pollTimer = window.setInterval(() => {
      if (isOpenCvReady()) {
        finishOk();
      }
    }, 100);

    timeoutTimer = window.setTimeout(() => {
      finishErr('OpenCV load timeout');
    }, timeoutMs);

    script.onload = () => {
      if (isOpenCvReady()) {
        finishOk();
        return;
      }
      if (window.cv) {
        const prevInit = window.cv.onRuntimeInitialized;
        window.cv.onRuntimeInitialized = () => {
          prevInit?.();
          finishOk();
        };
      }
    };

    script.onerror = () => {
      finishErr(`Failed to load ${url}`);
    };

    document.head.appendChild(script);
  });
}

/**
 * Loads OpenCV.js lazily from the official CDN with fallback mirror.
 * Reuses a single promise across calls.
 */
export function loadOpenCv(): Promise<OpenCvInstance> {
  if (isOpenCvReady() && window.cv) {
    return Promise.resolve(window.cv);
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    let lastError: unknown = null;
    for (const url of OPENCV_CDNS) {
      try {
        return await loadFromScriptUrl(url);
      } catch (err) {
        lastError = err;
      }
    }
    loadPromise = null;
    throw lastError instanceof Error
      ? lastError
      : new Error('OpenCV.js load failed');
  })();

  return loadPromise;
}

export function getLoadedOpenCv(): OpenCvInstance | null {
  return isOpenCvReady() && window.cv ? window.cv : null;
}
