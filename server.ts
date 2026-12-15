import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {createServer as createViteServer} from 'vite';

const PORT = 3000;
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const FILE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const SAFE_SHOP_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, {recursive: true});
}

interface StoredFileMeta {
  fileId: string;
  shopId?: string;
  token: string;
  originalName: string;
  mimeType: string;
  ext: string;
  size: number;
  createdAt: number;
}

function getFirebaseApiKey(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as {apiKey?: string};
    return parsed.apiKey ?? '';
  } catch {
    return '';
  }
}

async function verifyOwnerToken(authHeader: string | undefined): Promise<string | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  const apiKey = getFirebaseApiKey();
  if (!apiKey) return null;

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      users?: Array<{localId?: string; email?: string; emailVerified?: boolean}>;
    };
    const user = data.users?.[0];
    if (user && user.localId && user.emailVerified) {
      return user.localId;
    }
    return null;
  } catch {
    return null;
  }
}

function removeStoredFile(fileId: string): boolean {
  if (!SAFE_ID_REGEX.test(fileId)) return false;
  const metaPath = path.join(UPLOADS_DIR, `${fileId}.meta.json`);
  let removed = false;

  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
      const filePath = path.join(UPLOADS_DIR, `${fileId}${meta.ext}`);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        removed = true;
      }
    } catch {
      // Fall through to remove meta file
    }
    try {
      fs.unlinkSync(metaPath);
      removed = true;
    } catch {
      // Ignore unlink race
    }
  }
  return removed;
}

function sweepExpiredFiles(): number {
  let deletedCount = 0;
  try {
    const entries = fs.readdirSync(UPLOADS_DIR);
    const now = Date.now();
    for (const entry of entries) {
      if (!entry.endsWith('.meta.json')) continue;
      const metaPath = path.join(UPLOADS_DIR, entry);
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
        if (now - meta.createdAt >= FILE_TTL_MS) {
          if (removeStoredFile(meta.fileId)) {
            deletedCount += 1;
          }
        }
      } catch {
        // Skip unreadable meta file
      }
    }
  } catch {
    // Ignore directory read errors
  }
  return deletedCount;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_EXT[file.mimetype]) {
      cb(null, true);
    } else {
      cb(new Error('INVALID_FILE_TYPE'));
    }
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  // Periodic 24-hour file expiry sweep on the server
  sweepExpiredFiles();
  setInterval(sweepExpiredFiles, 30 * 60 * 1000).unref();

  // Backend presence probe (used to switch seamlessly between Express & Firebase Storage on Netlify)
  app.get('/api/health', (_req, res) => {
    res.json({ok: true, backend: 'express'});
  });

  // Customer file upload endpoint (no login required, strictly validated)
  app.post('/api/upload', (req, res) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'फ़ाइल 20 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।',
          });
          return;
        }
        if (err instanceof Error && err.message === 'INVALID_FILE_TYPE') {
          res.status(400).json({
            error: 'केवल JPG, PNG, WebP फ़ोटो या PDF फ़ाइल ही अपलोड करें।',
          });
          return;
        }
        res.status(400).json({
          error: 'फ़ाइल अपलोड करने में समस्या हुई। कृपया दोबारा प्रयास करें।',
        });
        return;
      }

      const uploadedFile = req.file;
      if (!uploadedFile) {
        res.status(400).json({error: 'कृपया पहले कोई फ़ोटो या PDF फ़ाइल चुनें।'});
        return;
      }

      const ext = ALLOWED_MIME_EXT[uploadedFile.mimetype];
      if (!ext) {
        res.status(400).json({error: 'अमान्य फ़ाइल प्रकार।'});
        return;
      }

      const fileId = `sqp_${crypto.randomBytes(12).toString('hex')}`;
      const token = crypto.randomBytes(16).toString('hex');
      const safeOriginalName = (uploadedFile.originalname || `document${ext}`)
        .replace(/[^\w.\-\u0900-\u097F ]+/g, '_')
        .slice(0, 160);

      const rawShopId =
        typeof req.body?.shopId === 'string'
          ? req.body.shopId.trim()
          : typeof req.query.shopId === 'string'
            ? req.query.shopId.trim()
            : '';
      const shopId = SAFE_SHOP_ID_REGEX.test(rawShopId) ? rawShopId : undefined;

      const meta: StoredFileMeta = {
        fileId,
        ...(shopId ? {shopId} : {}),
        token,
        originalName: safeOriginalName,
        mimeType: uploadedFile.mimetype,
        ext,
        size: uploadedFile.size,
        createdAt: Date.now(),
      };

      try {
        fs.writeFileSync(path.join(UPLOADS_DIR, `${fileId}${ext}`), uploadedFile.buffer);
        fs.writeFileSync(
          path.join(UPLOADS_DIR, `${fileId}.meta.json`),
          JSON.stringify(meta),
        );
      } catch {
        res.status(500).json({
          error: 'सर्वर पर फ़ाइल सहेजने में त्रुटि हुई। कृपया पुनः प्रयास करें।',
        });
        return;
      }

      res.status(201).json({
        fileId,
        fileUrl: `/api/files/${fileId}?token=${token}`,
        fileName: safeOriginalName,
        mimeType: uploadedFile.mimetype,
        size: uploadedFile.size,
      });
    });
  });

  // Serve uploaded document for printing / preview with token check & 24h expiry
  app.get('/api/files/:fileId', (req, res) => {
    const fileId = req.params.fileId;
    const token = typeof req.query.token === 'string' ? req.query.token : '';

    if (!SAFE_ID_REGEX.test(fileId) || !token) {
      res.status(400).json({error: 'अमान्य फ़ाइल अनुरोध।'});
      return;
    }

    const metaPath = path.join(UPLOADS_DIR, `${fileId}.meta.json`);
    if (!fs.existsSync(metaPath)) {
      res.status(404).json({error: 'यह फ़ाइल प्रिंट होने के बाद या समय सीमा समाप्त होने पर हटा दी गई है।'});
      return;
    }

    let meta: StoredFileMeta;
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
    } catch {
      res.status(404).json({error: 'फ़ाइल उपलब्ध नहीं है।'});
      return;
    }

    const expectedBuf = Buffer.from(meta.token);
    const providedBuf = Buffer.from(token);
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      res.status(403).json({error: 'इस फ़ाइल को खोलने की अनुमति नहीं है।'});
      return;
    }

    if (Date.now() - meta.createdAt >= FILE_TTL_MS) {
      removeStoredFile(fileId);
      res.status(410).json({error: '24 घंटे पूरे होने के कारण यह फ़ाइल स्वतः हटा दी गई है।'});
      return;
    }

    const filePath = path.join(UPLOADS_DIR, `${fileId}${meta.ext}`);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({error: 'फ़ाइल उपलब्ध नहीं है।'});
      return;
    }

    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(meta.originalName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(filePath).pipe(res);
  });

  // Delete uploaded document after printing (owning shop owner only)
  app.delete('/api/files/:fileId', async (req, res) => {
    const ownerUid = await verifyOwnerToken(req.headers.authorization);
    if (!ownerUid) {
      res.status(401).json({error: 'केवल लॉग-इन दुकान मालिक ही फ़ाइल हटा सकते हैं।'});
      return;
    }

    const fileId = req.params.fileId;
    if (!SAFE_ID_REGEX.test(fileId)) {
      res.status(400).json({error: 'अमान्य फ़ाइल ID।'});
      return;
    }

    const metaPath = path.join(UPLOADS_DIR, `${fileId}.meta.json`);
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
        if (meta.shopId && meta.shopId !== ownerUid) {
          res.status(403).json({error: 'आप केवल अपनी दुकान की फ़ाइलें ही हटा सकते हैं।'});
          return;
        }
      } catch {
        // Proceed to cleanup corrupted meta file
      }
    }

    const deleted = removeStoredFile(fileId);
    res.json({deleted});
  });

  // Manual/dashboard-load 24h expired file cleanup (shop owner only)
  app.post('/api/files/cleanup', async (req, res) => {
    const ownerUid = await verifyOwnerToken(req.headers.authorization);
    if (!ownerUid) {
      res.status(401).json({error: 'केवल लॉग-इन दुकान मालिक ही क्लीनअप चला सकते हैं।'});
      return;
    }
    const deletedCount = sweepExpiredFiles();
    res.json({deletedCount});
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart QR Print server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
