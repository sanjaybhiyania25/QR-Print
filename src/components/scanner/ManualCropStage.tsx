import React, {useRef, useState} from 'react';
import type {Point2D} from '../../lib/scanner/scannerUtils';

interface ManualCropStageProps {
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  corners: [Point2D, Point2D, Point2D, Point2D];
  onCornersChange: (next: [Point2D, Point2D, Point2D, Point2D]) => void;
  autoDetected: boolean;
}

export function ManualCropStage({
  imageUrl,
  imageWidth,
  imageHeight,
  corners,
  onCornersChange,
  autoDetected,
}: ManualCropStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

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

  const handlePointerDown = (idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingIdx(idx);
  };

  const handlePointerMove = (idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingIdx !== idx) return;
    e.preventDefault();
    updatePointFromClient(idx, e.clientX, e.clientY);
  };

  const handlePointerUp = (idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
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
  const strokeColor = autoDetected ? '#22c55e' : '#f26b1d';

  return (
    <div className="w-full h-full flex items-center justify-center p-4 sm:p-6 overflow-hidden select-none">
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
          src={imageUrl}
          alt="Captured document"
          draggable={false}
          className="w-full h-full object-fill block rounded-lg pointer-events-none select-none"
        />

        {/* Scrim outside selected quad + crisp edge polygon */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none rounded-lg"
        >
          <path d={scrimPath} fill="rgba(0,0,0,0.48)" fillRule="evenodd" />
          <polygon
            points={polyPoints}
            fill="rgba(34, 197, 94, 0.08)"
            stroke={strokeColor}
            strokeWidth="0.9"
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
              <g key={t} stroke="rgba(255,255,255,0.28)" strokeWidth="0.4" vectorEffect="non-scaling-stroke">
                <line x1={topX * 100} y1={topY * 100} x2={botX * 100} y2={botY * 100} />
                <line x1={leftX * 100} y1={leftY * 100} x2={rightX * 100} y2={rightY * 100} />
              </g>
            );
          })}
        </svg>

        {/* 4 Large Touch-Friendly Draggable Corner Handles */}
        {corners.map((pt, idx) => {
          const isActive = draggingIdx === idx;
          return (
            <div
              key={idx}
              role="slider"
              tabIndex={0}
              aria-label={`Corner ${idx + 1}`}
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
                className={`rounded-full border-[3px] border-white shadow-lg transition-transform ${
                  isActive ? 'w-9 h-9 scale-110' : 'w-7 h-7'
                }`}
                style={{backgroundColor: strokeColor}}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
