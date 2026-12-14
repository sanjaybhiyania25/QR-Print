import QRCode from 'qrcode';

export interface PosterOptions {
  shopName: string;
  printUrl: string;
  bwRate: number;
  colorRate: number;
}

/**
 * Generates a crisp, print-ready A4 poster (1240 x 1754 px) with shop branding,
 * large scannable QR code, Hindi + English headline, and page rates.
 */
export async function generateA4PosterDataUrl(
  options: PosterOptions,
): Promise<string> {
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('पोस्टर बनाने में त्रुटि हुई।');

  // Crisp paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Subtle outer margin frame
  ctx.strokeStyle = '#e7e5e4';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // Top Saffron Header Banner
  ctx.fillStyle = '#f26b1d';
  ctx.fillRect(48, 48, W - 96, 250);

  // Shop Name inside header
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = '700 58px "Noto Sans Devanagari", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(options.shopName.slice(0, 38), W / 2, 165);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = '600 30px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
  ctx.fillText('Smart QR Print  •  त्वरित मोबाइल प्रिंट सेवा', W / 2, 232);

  // Main Bilingual Headline
  ctx.fillStyle = '#1c1917';
  ctx.font = '700 62px "Noto Sans Devanagari", sans-serif';
  ctx.fillText('प्रिंट के लिए स्कैन करें', W / 2, 412);

  ctx.fillStyle = '#f26b1d';
  ctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Scan to Print', W / 2, 478);

  // Large QR Code frame
  const qrSize = 620;
  const qrX = Math.round((W - qrSize) / 2);
  const qrY = 535;

  // Rounded-feel border box around QR
  ctx.fillStyle = '#fafaf9';
  ctx.fillRect(qrX - 36, qrY - 36, qrSize + 72, qrSize + 72);
  ctx.strokeStyle = '#f26b1d';
  ctx.lineWidth = 6;
  ctx.strokeRect(qrX - 36, qrY - 36, qrSize + 72, qrSize + 72);

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, options.printUrl, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#111317',
      light: '#ffffff',
    },
  });
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // 3 simple steps strip
  ctx.fillStyle = '#44403c';
  ctx.font = '600 30px "Noto Sans Devanagari", sans-serif';
  ctx.fillText(
    '1. फ़ोन कैमरा से स्कैन करें   •   2. फ़ाइल अपलोड करें   •   3. काउंटर से प्रिंट लें',
    W / 2,
    1265,
  );

  // Rate Table Box
  const boxX = 120;
  const boxY = 1320;
  const boxW = W - 240;
  const boxH = 210;

  ctx.fillStyle = '#fff7f2';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#fed7aa';
  ctx.lineWidth = 3;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  // Vertical divider between B/W and Color rates
  ctx.beginPath();
  ctx.moveTo(W / 2, boxY + 28);
  ctx.lineTo(W / 2, boxY + boxH - 28);
  ctx.strokeStyle = '#fdba74';
  ctx.lineWidth = 2;
  ctx.stroke();

  // B/W Rate
  ctx.fillStyle = '#57534e';
  ctx.font = '600 30px "Noto Sans Devanagari", sans-serif';
  ctx.fillText('ब्लैक एंड व्हाइट (B/W)', boxX + boxW * 0.25, boxY + 75);
  ctx.fillStyle = '#1c1917';
  ctx.font = '700 60px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
  ctx.fillText(`₹${options.bwRate} / पेज`, boxX + boxW * 0.25, boxY + 155);

  // Color Rate
  ctx.fillStyle = '#57534e';
  ctx.font = '600 30px "Noto Sans Devanagari", sans-serif';
  ctx.fillText('रंगीन प्रिंट (Color)', boxX + boxW * 0.75, boxY + 75);
  ctx.fillStyle = '#f26b1d';
  ctx.font = '700 60px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
  ctx.fillText(`₹${options.colorRate} / पेज`, boxX + boxW * 0.75, boxY + 155);

  // Footer privacy guarantee + URL
  ctx.fillStyle = '#57534e';
  ctx.font = '500 26px "Noto Sans Devanagari", sans-serif';
  ctx.fillText(
    'बिना ऐप इंस्टॉल और बिना लॉग-इन  •  प्रिंट के बाद आपकी फ़ाइल सुरक्षित रूप से हटा दी जाती है',
    W / 2,
    1605,
  );

  ctx.fillStyle = '#78716c';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  const displayUrl =
    options.printUrl.length > 68
      ? `${options.printUrl.slice(0, 65)}...`
      : options.printUrl;
  ctx.fillText(displayUrl, W / 2, 1662);

  return canvas.toDataURL('image/png');
}

export async function downloadA4Poster(options: PosterOptions): Promise<void> {
  const dataUrl = await generateA4PosterDataUrl(options);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = 'Smart-QR-Print-A4-Poster.png';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
