export type ScannerLang = 'hi' | 'en';

export interface ScannerStrings {
  title: string;
  cancel: string;
  detectingEdges: string;
  loadingEngine: string;
  engineFallback: string;
  documentDetected: string;
  holdSteady: string;
  noEdgesFallback: string;
  capture: string;
  flashOn: string;
  flashOff: string;
  switchCamera: string;
  uploadInstead: string;
  cameraDeniedTitle: string;
  cameraDeniedBody: string;
  cameraUnsupported: string;
  useCameraInput: string;
  chooseFromGallery: string;
  retake: string;
  rotate90: string;
  applyCrop: string;
  cropTitle: string;
  cropHint: string;
  filterTitle: string;
  filterOriginal: string;
  filterAuto: string;
  filterBw: string;
  filterGray: string;
  filterMagic: string;
  brightness: string;
  contrast: string;
  resetSliders: string;
  adjustCrop: string;
  savePage: string;
  applyingFilter: string;
  reviewTitle: string;
  addAnotherPage: string;
  outputFormat: string;
  outputPdf: string;
  outputPdfSub: string;
  outputImages: string;
  outputImagesSub: string;
  movePrev: string;
  moveNext: string;
  reCrop: string;
  editFilter: string;
  deletePage: string;
  done: string;
  buildingPdf: string;
  compressingImages: string;
  pageLabel: string;
  pagesUnit: string;
  emptyPages: string;
  doneReadyError: string;
}

const HI_STRINGS: ScannerStrings = {
  title: 'दस्तावेज़ स्कैनर',
  cancel: 'रद्द करें',
  detectingEdges: 'किनारे खोजे जा रहे हैं…',
  loadingEngine: 'स्कैनर इंजन तैयार हो रहा है…',
  engineFallback: 'मैन्युअल क्रॉप मोड सक्रिय है (इंटरनेट धीमा है)।',
  documentDetected: 'दस्तावेज़ मिला — फ़ोटो लें',
  holdSteady: 'दस्तावेज़ को फ़्रेम में सीधा रखें',
  noEdgesFallback: 'किनारे स्वतः नहीं मिले। कृपया चारों कोनों को हाथ से सेट करें।',
  capture: 'कैप्चर',
  flashOn: 'फ़्लैश चालू',
  flashOff: 'फ़्लैश बंद',
  switchCamera: 'कैमरा बदलें',
  uploadInstead: 'फ़ोटो चुनें',
  cameraDeniedTitle: 'कैमरा अनुमति नहीं मिली',
  cameraDeniedBody:
    'कृपया ब्राउज़र में कैमरा अनुमति दें, या नीचे बटन से सीधे फ़ोन कैमरे / गैलरी से फ़ोटो लें।',
  cameraUnsupported:
    'इस ब्राउज़र या डिवाइस में लाइव कैमरा उपलब्ध नहीं है। कृपया नीचे दिए गए बटन से फ़ोटो लें।',
  useCameraInput: 'कैमरे से फ़ोटो लें',
  chooseFromGallery: 'गैलरी से चुनें',
  retake: 'दोबारा लें',
  rotate90: '90° घुमाएँ',
  applyCrop: 'क्रॉप लागू करें',
  cropTitle: 'किनारे सेट करें',
  cropHint: 'सफ़ेद/हरे बिंदुओं को खींचकर कागज़ के चारों कोने मिलाएँ।',
  filterTitle: 'फ़िल्टर और चमक',
  filterOriginal: 'असली',
  filterAuto: 'ऑटो एन्हांस',
  filterBw: 'B&W दस्तावेज़',
  filterGray: 'ग्रेस्केल',
  filterMagic: 'मैजिक कलर',
  brightness: 'चमक (Brightness)',
  contrast: 'कॉन्ट्रास्ट (Contrast)',
  resetSliders: 'रीसेट',
  adjustCrop: 'क्रॉप बदलें',
  savePage: 'पेज जोड़ें',
  applyingFilter: 'फ़िल्टर लागू हो रहा है…',
  reviewTitle: 'स्कैन किए गए पेज',
  addAnotherPage: 'एक और पेज जोड़ें',
  outputFormat: 'आउटपुट फ़ॉर्मेट चुनें',
  outputPdf: 'PDF (सभी पेज एक साथ)',
  outputPdfSub: 'A4 साइज़ · साफ़ मार्जिन सहित',
  outputImages: 'अलग-अलग फ़ोटो',
  outputImagesSub: 'प्रत्येक पेज अलग JPEG (1600px)',
  movePrev: 'पहले लाएँ',
  moveNext: 'आगे भेजें',
  reCrop: 'री-क्रॉप',
  editFilter: 'फ़िल्टर',
  deletePage: 'हटाएँ',
  done: 'हो गया — प्रिंट में जोड़ें',
  buildingPdf: 'A4 PDF तैयार हो रही है…',
  compressingImages: 'फ़ोटो कम्प्रैस हो रही हैं…',
  pageLabel: 'पेज',
  pagesUnit: 'पेज',
  emptyPages: 'कोई पेज स्कैन नहीं हुआ है। कृपया एक पेज स्कैन करें।',
  doneReadyError: 'दस्तावेज़ तैयार करने में त्रुटि हुई। कृपया पुनः प्रयास करें।',
};

const EN_STRINGS: ScannerStrings = {
  title: 'Document Scanner',
  cancel: 'Cancel',
  detectingEdges: 'Detecting edges…',
  loadingEngine: 'Loading scanner engine…',
  engineFallback: 'Manual crop mode active (slow network).',
  documentDetected: 'Document detected — tap Capture',
  holdSteady: 'Hold document flat inside the frame',
  noEdgesFallback: 'No document edges detected. Drag the 4 corners manually.',
  capture: 'Capture',
  flashOn: 'Flash On',
  flashOff: 'Flash Off',
  switchCamera: 'Switch',
  uploadInstead: 'Gallery',
  cameraDeniedTitle: 'Camera permission unavailable',
  cameraDeniedBody:
    'Allow camera permission in your browser settings, or use the button below to take a photo directly.',
  cameraUnsupported:
    'Live camera is not supported here. Use the button below to capture or pick a photo.',
  useCameraInput: 'Take Photo',
  chooseFromGallery: 'Choose from Gallery',
  retake: 'Retake',
  rotate90: 'Rotate 90°',
  applyCrop: 'Apply Crop',
  cropTitle: 'Adjust Corners',
  cropHint: 'Drag the 4 corner handles to align with the paper edges.',
  filterTitle: 'Enhance & Filter',
  filterOriginal: 'Original',
  filterAuto: 'Auto Enhance',
  filterBw: 'B&W (Doc)',
  filterGray: 'Grayscale',
  filterMagic: 'Magic Color',
  brightness: 'Brightness',
  contrast: 'Contrast',
  resetSliders: 'Reset',
  adjustCrop: 'Re-crop',
  savePage: 'Save Page',
  applyingFilter: 'Applying filter…',
  reviewTitle: 'Scanned Pages',
  addAnotherPage: 'Add another page',
  outputFormat: 'Output format',
  outputPdf: 'PDF (all pages combined)',
  outputPdfSub: 'A4 page size with margins',
  outputImages: 'Individual images',
  outputImagesSub: 'Compressed JPEG per page (1600px)',
  movePrev: 'Move left',
  moveNext: 'Move right',
  reCrop: 'Re-crop',
  editFilter: 'Filter',
  deletePage: 'Delete',
  done: 'Done — Add to Print',
  buildingPdf: 'Building A4 PDF…',
  compressingImages: 'Compressing images…',
  pageLabel: 'Page',
  pagesUnit: 'pages',
  emptyPages: 'No pages scanned yet. Please scan at least one page.',
  doneReadyError: 'Could not finalize scanned document. Please try again.',
};

export function getScannerStrings(lang: ScannerLang): ScannerStrings {
  return lang === 'hi' ? HI_STRINGS : EN_STRINGS;
}
