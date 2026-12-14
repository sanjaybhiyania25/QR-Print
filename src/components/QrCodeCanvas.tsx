import {useEffect, useRef} from 'react';
import QRCode from 'qrcode';

interface QrCodeCanvasProps {
  value: string;
  size?: number;
  className?: string;
  label?: string;
}

export function QrCodeCanvas({
  value,
  size = 200,
  className = '',
  label = 'QR कोड',
}: QrCodeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#111317',
        light: '#ffffff',
      },
    }).catch((err) => {
      console.error('QR generation failed:', err);
    });
  }, [value, size]);

  return (
    <div
      className={`inline-flex items-center justify-center rounded-xl bg-white p-3 border border-stone-200 ${className}`}
      aria-label={label}
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        className="block max-w-full h-auto"
      />
    </div>
  );
}
