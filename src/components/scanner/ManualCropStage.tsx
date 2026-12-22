import React, {useEffect, useRef, useState} from 'react';
import type {Point2D} from '../../lib/scanner/scannerUtils';

interface ManualCropStageProps {
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  corners: [Point2D, Point2D, Point2D, Point2D];
  onCornersChange: (next: [Point2D, Point2D, Point2D, Point2D]) => void;
}

const MAGNIFIER_SIZE = 124; // px diameter
const MAGNIFIER_ZOOM = 2.4;

export function ManualCropStage({
  imageUrl,
  imageWidth,
  imageHeight,
  corners,
  onCornersChange,
}: ManualCropStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

  // Render crisp zoomed magnifier canvas centered on the currently dragged corner
  useEffect(() => {
    if (draggingIdx === null) return;
    const loupe = loupeCanvasRef.current;
    const img = imgRef.current;
    if (!loupe || !img || !img.complete || img.naturalWidth <= 0) return;

    const ctx = loupe.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(MAGNIFIER_SIZE * dpr);
    if (loupe.width !== pxSize || loupe.height !== pxSize) {
      loupe.width = pxSize;
      loupe.height = pxSize;
    }

    const pt = corners[draggingIdx];
    const centerX = pt.x * img.naturalWidth;
    const centerY = pt.y * img.naturalHeight;

    // Sample window size in source image pixels
    const sampleSpan = Math.max(80, Math.min(img.naturalWidth, img.naturalHeight) / (MAGNIFIER_ZOOM * 2.1));
    const sx = centerX - sampleSpan / 2;
    const sy = centerY - sampleSpan / 2;

    ctx.save();
    ctx.clearRect(0, 0, pxSize, pxSize);

    // Dark surround so near-edge corners stay super clear
    ctx.fillStyle = '#0b0d11';
    ctx.fillRect(0, 0, pxSize, pxSize);

    ctx.drawImage(
      img,
      sx,
      sy,
      sampleSpan,
      sampleSpan,
      0,
      0,
      pxSize,
      pxSize,
    );

    // Draw zoomed crop-edge lines meeting at the center of the loupe
    const prevPt = corners[(draggingIdx + 3) % 4];
    const nextPt = corners[(draggingIdx + 1) % 4];
    const strokeColor = '#f26b1d';

    const drawRayTo = (neighbor: Point2D) => {
      const dx = (neighbor.x - pt.x) * img.naturalWidth;
      const dy = (neighbor.y - pt.y) * img.naturalHeight;
      const scale = pxSize / sampleSpan;
      ctx.beginPath();
      ctx.moveTo(pxSize / 2, pxSize / 2);
      ctx.lineTo(pxSize / 2 + dx * scale, pxSize / 2 + dy * scale);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(2.5, 2.5 * dpr);
      ctx.stroke();
    };
    drawRayTo(prevPt);
    drawRayTo(nextPt);

    // Crisp precision crosshair at exact corner point
    const half = pxSize / 2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, 2 * dpr);
    ctx.beginPath();
    ctx.moveTo(half - 14 * dpr, half);
    ctx.lineTo(half + 14 * dpr, half);
    ctx.moveTo(half, half - 14 * dpr);
    ctx.lineTo(half, half + 14 * dpr);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(half, half, 4.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = strokeColor;
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.restore();
  }, [draggingIdx, corners]);

  const updatePointFromClient = (idx: number, clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = clamp01((clientX - rect.left) / rect.width);
    const ny = clamp01((clientY - rect.top) / rect.height);

    const next: [Point2D, Point2D, Point2D, Point2D] = [
      {...corners[0]},
      {...corners[1]},
      {...corners[2]},
      {...corners[3]},
    ];
    next[idx] = {x: nx, y: ny};
    onCornersChange(next);
  };

  const handlePointerDown =
    (idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingIdx(idx);
      updatePointFromClient(idx, e.clientX, e.clientY);
    };

  const handlePointerMove =
    (idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (draggingIdx !== idx) return;
      e.preventDefault();
      updatePointFromClient(idx, e.clientX, e.clientY);
    };

  const handlePointerUp =
    (idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (draggingIdx !== idx) return;
      e.preventDefault();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
      setDraggingIdx(null);
    };

  const polyPoints = corners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
  const scrimPath = `M 0 0 H 100 V 100 H 0 Z M ${corners[0].x * 100} ${corners[0].y * 100} L ${corners[1].x * 100} ${corners[1].y * 100} L ${corners[2].x * 100} ${corners[2].y * 100} L ${corners[3].x * 100} ${corners[3].y * 100} Z`;
  const strokeColor = '#f26b1d';
  const activePt = draggingIdx !== null ? corners[draggingIdx] : null;
  const cornerLabels = ['TL', 'TR', 'BR', 'BL'];

  return (
    <div className="w-full h-full flex items-center justify-center p-5 sm:p-7 overflow-hidden select-none relative">
      <div
        ref={stageRef}
        className="relative max-w-full max-h-full touch-none select-none shadow-2xl rounded-lg overflow-visible"
        style={{
          aspectRatio: `${Math.max(1, imageWidth)} / ${Math.max(1, imageHeight)}`,
          maxHeight: '100%',
          maxWidth: '100%',
        }}
      >
        <img
          ref={imgRef}
          src={imageUrl}
          alt="Captured document"
          draggable={false}
          className="w-full h-full object-fill block rounded-lg pointer-events-none select-none"
        />

        {/* Scrim outside selected quad + crisp live polygon outline */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none rounded-lg"
        >
          <path d={scrimPath} fill="rgba(0,0,0,0.48)" fillRule="evenodd" />
          <polygon
            points={polyPoints}
            fill="rgba(242, 107, 29, 0.10)"
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {/* Subtle grid thirds inside quad for straightening guide */}
          {[1 / 3, 2 / 3].map((t) => {
            const topX = corners[0].x + (corners[1].x - corners[0].x) * t;
            const topY = corners[0].y + (corners[1].y - corners[0].y) * t;
            const botX = corners[3].x + (corners[2].x - corners[3].x) * t;
            const botY = corners[3].y + (corners[2].y - corners[3].y) * t;
            const leftX = corners[0].x + (corners[3].x - corners[0].x) * t;
            const leftY = corners[0].y + (corners[3].y - corners[0].y) * t;
            const rightX = corners[1].x + (corners[2].x - corners[1].x) * t;
            const rightY = corners[1].y + (corners[2].y - corners[1].y) * t;
            return (
              <g
                key={t}
                stroke="rgba(255,255,255,0.32)"
                strokeWidth="0.9"
                vectorEffect="non-scaling-stroke"
              >
                <line x1={topX * 100} y1={topY * 100} x2={botX * 100} y2={botY * 100} />
                <line x1={leftX * 100} y1={leftY * 100} x2={rightX * 100} y2={rightY * 100} />
              </g>
            );
          })}
        </svg>

        {/* 4 Large Finger-Friendly Draggable Corner Handles (>= 28px visual, 56px hit box) */}
        {corners.map((pt, idx) => {
          const isActive = draggingIdx === idx;
          return (
            <div
              key={idx}
              role="slider"
              tabIndex={0}
              aria-label={`Corner ${cornerLabels[idx]}`}
              onPointerDown={handlePointerDown(idx)}
              onPointerMove={handlePointerMove(idx)}
              onPointerUp={handlePointerUp(idx)}
              onPointerCancel={handlePointerUp(idx)}
              className="absolute w-14 h-14 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing z-20"
              style={{
                left: `${pt.x * 100}%`,
                top: `${pt.y * 100}%`,
              }}
            >
              <span
                className={`rounded-full border-[3px] border-white shadow-xl transition-transform flex items-center justify-center ${
                  isActive ? 'w-10 h-10 scale-105' : 'w-8 h-8'
                }`}
                style={{backgroundColor: strokeColor}}
              >
                <span className="w-2 h-2 rounded-full bg-white" />
              </span>
            </div>
          );
        })}

        {/* Floating Zoom Magnifier Loupe while dragging (placed away from finger) */}
        {activePt && (
          <div
            className={`absolute top-2.5 z-30 pointer-events-none transition-all duration-100 ${
              activePt.x < 0.5 ? 'right-2.5' : 'left-2.5'
            }`}
          >
            <div
              className="rounded-full overflow-hidden shadow-2xl border-[3px] border-white bg-[#0b0d11]"
              style={{width: MAGNIFIER_SIZE, height: MAGNIFIER_SIZE}}
            >
              <canvas
                ref={loupeCanvasRef}
                className="w-full h-full block"
              />
            </div>
            <div className="mt-1 text-center">
              <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] font-mono font-bold text-white">
                {cornerLabels[draggingIdx!]} · {MAGNIFIER_ZOOM}×
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
