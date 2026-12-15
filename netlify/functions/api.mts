import crypto from 'node:crypto';
import type {Config, Context} from '@netlify/functions';
import {getStore} from '@netlify/blobs';
import firebaseConfig from '../../firebase-applet-config.json';

export const config: Config = {
  path: '/api/*',
};

const STORE_NAME = 'smart-qr-print-uploads';
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB per chunk
const MAX_CHUNKS = 10;
const FILE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const SAFE_ID_REGEX = /^sqp_[a-zA-Z0-9_-]{8,64}$/;
const SAFE_SHOP_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

interface StoredBlobMeta {
  fileId: string;
  shopId?: string;
  token: string;
  originalName: string;
  mimeType: string;
  size: number;
  totalChunks: number;
  completed: boolean;
  createdAt: number;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizeMime(mimeType: string, fileName: string): string {
  const lower = (mimeType || '').toLowerCase().trim();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIMES.has(lower)) return lower;

  const ext = (fileName || '').toLowerCase().split('.').pop() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  return '';
}

function sanitizeFileName(name: string, mimeType: string): string {
  const fallbackExt =
    mimeType === 'application/pdf'
      ? '.pdf'
      : mimeType === 'image/png'
        ? '.png'
        : mimeType === 'image/webp'
          ? '.webp'
          : '.jpg';
  const cleaned = (name || `document${fallbackExt}`)
    .replace(/[^\w.\-\u0900-\u097F ]+/g, '_')
    .slice(0, 160);
  return cleaned || `document${fallbackExt}`;
}

function timingSafeTokenMatch(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function verifyOwnerToken(authHeader: string | null): Promise<string | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !firebaseConfig.apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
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

async function deleteBlobAndParts(
  store: ReturnType<typeof getStore>,
  fileId: string,
  metaHint?: StoredBlobMeta | null,
): Promise<boolean> {
  const meta =
    metaHint ??
    ((await store.get(`${fileId}_meta`, {
      type: 'json',
    })) as StoredBlobMeta | null);

  const totalChunks = meta?.totalChunks ?? 1;
  const deletes: Promise<void>[] = [store.delete(`${fileId}_meta`)];
  for (let i = 0; i < totalChunks; i++) {
    deletes.push(store.delete(`${fileId}_part_${i}`));
  }
  await Promise.allSettled(deletes);
  return Boolean(meta);
}

export default async (req: Request, _context: Context): Promise<Response> => {
  const url = new URL(req.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/api';

  // 1. Backend Health Probe
  if (req.method === 'GET' && pathname === '/api/health') {
    return jsonResponse({ok: true, backend: 'netlify', chunked: true});
  }

  let store: ReturnType<typeof getStore>;
  try {
    store = getStore(STORE_NAME);
  } catch (err) {
    console.error('Netlify Blobs initialization error:', err);
    return jsonResponse(
      {
        error:
          'फ़ाइल स्टोरेज उपलब्ध नहीं है। कृपया साइट को पुनः डिप्लॉय करें।',
      },
      500,
    );
  }

  try {
    // 2. Direct single-request upload (multipart/form-data, ideal for <= 4 MB)
    if (req.method === 'POST' && pathname === '/api/upload') {
      const formData = await req.formData();
      const entry = formData.get('file');
      if (!entry || !(entry instanceof File)) {
        return jsonResponse(
          {error: 'कृपया पहले कोई फ़ोटो या PDF फ़ाइल चुनें।'},
          400,
        );
      }

      if (entry.size > MAX_FILE_SIZE_BYTES) {
        return jsonResponse(
          {error: 'फ़ाइल 20 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।'},
          413,
        );
      }

      const mimeType = normalizeMime(entry.type, entry.name);
      if (!mimeType) {
        return jsonResponse(
          {error: 'केवल JPG, PNG, WebP फ़ोटो या PDF फ़ाइल ही अपलोड करें।'},
          400,
        );
      }

      const fileId = `sqp_${crypto.randomBytes(12).toString('hex')}`;
      const token = crypto.randomBytes(16).toString('hex');
      const originalName = sanitizeFileName(entry.name, mimeType);
      const buffer = await entry.arrayBuffer();

      const rawShopId =
        typeof formData.get('shopId') === 'string'
          ? String(formData.get('shopId')).trim()
          : (url.searchParams.get('shopId') || '').trim();
      const shopId = SAFE_SHOP_ID_REGEX.test(rawShopId) ? rawShopId : undefined;

      const meta: StoredBlobMeta = {
        fileId,
        ...(shopId ? {shopId} : {}),
        token,
        originalName,
        mimeType,
        size: buffer.byteLength,
        totalChunks: 1,
        completed: true,
        createdAt: Date.now(),
      };

      await store.set(`${fileId}_part_0`, buffer);
      await store.setJSON(`${fileId}_meta`, meta);

      return jsonResponse(
        {
          fileId,
          fileUrl: `/api/files/${fileId}?token=${token}`,
          fileName: originalName,
          mimeType,
          size: buffer.byteLength,
        },
        201,
      );
    }

    // 3a. Chunked upload init (for large PDFs 3.5 MB – 20 MB)
    if (req.method === 'POST' && pathname === '/api/upload-init') {
      const body = (await req.json()) as {
        shopId?: string;
        fileName?: string;
        mimeType?: string;
        size?: number;
        totalChunks?: number;
      };
      const size = Number(body.size ?? 0);
      const totalChunks = Math.round(Number(body.totalChunks ?? 0));
      const mimeType = normalizeMime(body.mimeType ?? '', body.fileName ?? '');
      const rawShopId = typeof body.shopId === 'string' ? body.shopId.trim() : '';
      const shopId = SAFE_SHOP_ID_REGEX.test(rawShopId) ? rawShopId : undefined;

      if (!mimeType) {
        return jsonResponse(
          {error: 'केवल JPG, PNG, WebP फ़ोटो या PDF फ़ाइल ही अपलोड करें।'},
          400,
        );
      }
      if (size <= 0 || size > MAX_FILE_SIZE_BYTES) {
        return jsonResponse(
          {error: 'फ़ाइल 20 MB से बड़ी है। कृपया छोटी फ़ाइल चुनें।'},
          413,
        );
      }
      if (totalChunks < 1 || totalChunks > MAX_CHUNKS) {
        return jsonResponse({error: 'अमान्य अपलोड भाग संख्या।'}, 400);
      }

      const fileId = `sqp_${crypto.randomBytes(12).toString('hex')}`;
      const token = crypto.randomBytes(16).toString('hex');
      const originalName = sanitizeFileName(body.fileName ?? '', mimeType);

      const meta: StoredBlobMeta = {
        fileId,
        ...(shopId ? {shopId} : {}),
        token,
        originalName,
        mimeType,
        size,
        totalChunks,
        completed: false,
        createdAt: Date.now(),
      };

      await store.setJSON(`${fileId}_meta`, meta);
      return jsonResponse(
        {
          fileId,
          token,
          fileUrl: `/api/files/${fileId}?token=${token}`,
          fileName: originalName,
          mimeType,
        },
        201,
      );
    }

    // 3b. Chunked upload binary part
    if (req.method === 'POST' && pathname === '/api/upload-chunk') {
      const fileId = url.searchParams.get('fileId') || '';
      const token = url.searchParams.get('token') || '';
      const index = Number(url.searchParams.get('index') ?? -1);

      if (!SAFE_ID_REGEX.test(fileId) || !token || !Number.isInteger(index)) {
        return jsonResponse({error: 'अमान्य अपलोड अनुरोध।'}, 400);
      }

      const meta = (await store.get(`${fileId}_meta`, {
        type: 'json',
      })) as StoredBlobMeta | null;

      if (!meta || !timingSafeTokenMatch(meta.token, token)) {
        return jsonResponse({error: 'अपलोड सत्र अमान्य है।'}, 403);
      }
      if (index < 0 || index >= meta.totalChunks) {
        return jsonResponse({error: 'अमान्य फ़ाइल भाग।'}, 400);
      }

      const chunkBuf = await req.arrayBuffer();
      if (chunkBuf.byteLength > MAX_CHUNK_BYTES) {
        return jsonResponse({error: 'फ़ाइल भाग सीमा से बड़ा है।'}, 413);
      }

      await store.set(`${fileId}_part_${index}`, chunkBuf);
      return jsonResponse({ok: true, index});
    }

    // 3c. Chunked upload complete
    if (req.method === 'POST' && pathname === '/api/upload-complete') {
      const body = (await req.json()) as {fileId?: string; token?: string};
      const fileId = body.fileId || '';
      const token = body.token || '';

      if (!SAFE_ID_REGEX.test(fileId) || !token) {
        return jsonResponse({error: 'अमान्य अनुरोध।'}, 400);
      }

      const meta = (await store.get(`${fileId}_meta`, {
        type: 'json',
      })) as StoredBlobMeta | null;

      if (!meta || !timingSafeTokenMatch(meta.token, token)) {
        return jsonResponse({error: 'अपलोड सत्र अमान्य है।'}, 403);
      }

      meta.completed = true;
      await store.setJSON(`${fileId}_meta`, meta);

      return jsonResponse({
        fileId: meta.fileId,
        fileUrl: `/api/files/${meta.fileId}?token=${meta.token}`,
        fileName: meta.originalName,
        mimeType: meta.mimeType,
        size: meta.size,
      });
    }

    // 4. 24-hour expired blob cleanup (owner only)
    if (req.method === 'POST' && pathname === '/api/files/cleanup') {
      const ownerUid = await verifyOwnerToken(req.headers.get('authorization'));
      if (!ownerUid) {
        return jsonResponse(
          {error: 'केवल लॉग-इन दुकान मालिक ही क्लीनअप चला सकते हैं।'},
          401,
        );
      }

      const now = Date.now();
      let deletedCount = 0;
      const listed = await store.list();
      for (const blob of listed.blobs) {
        if (!blob.key.endsWith('_meta')) continue;
        const meta = (await store.get(blob.key, {
          type: 'json',
        })) as StoredBlobMeta | null;
        if (meta && now - meta.createdAt >= FILE_TTL_MS) {
          const removed = await deleteBlobAndParts(store, meta.fileId, meta);
          if (removed) deletedCount += 1;
        }
      }
      return jsonResponse({deletedCount});
    }

    // 5. Serve or Delete a stored file: /api/files/:fileId
    if (pathname.startsWith('/api/files/')) {
      const fileId = decodeURIComponent(pathname.slice('/api/files/'.length));
      if (!SAFE_ID_REGEX.test(fileId)) {
        return jsonResponse({error: 'अमान्य फ़ाइल ID।'}, 400);
      }

      if (req.method === 'DELETE') {
        const ownerUid = await verifyOwnerToken(req.headers.get('authorization'));
        if (!ownerUid) {
          return jsonResponse(
            {error: 'केवल लॉग-इन दुकान मालिक ही फ़ाइल हटा सकते हैं।'},
            401,
          );
        }
        const meta = (await store.get(`${fileId}_meta`, {
          type: 'json',
        })) as StoredBlobMeta | null;
        if (meta?.shopId && meta.shopId !== ownerUid) {
          return jsonResponse(
            {error: 'आप केवल अपनी दुकान की फ़ाइलें ही हटा सकते हैं।'},
            403,
          );
        }
        const deleted = await deleteBlobAndParts(store, fileId, meta);
        return jsonResponse({deleted});
      }

      if (req.method === 'GET') {
        const token = url.searchParams.get('token') || '';
        const meta = (await store.get(`${fileId}_meta`, {
          type: 'json',
        })) as StoredBlobMeta | null;

        if (!meta) {
          return jsonResponse(
            {
              error:
                'यह फ़ाइल प्रिंट होने के बाद या समय सीमा समाप्त होने पर हटा दी गई है।',
            },
            404,
          );
        }

        if (!timingSafeTokenMatch(meta.token, token)) {
          return jsonResponse(
            {error: 'इस फ़ाइल को खोलने की अनुमति नहीं है।'},
            403,
          );
        }

        if (Date.now() - meta.createdAt >= FILE_TTL_MS) {
          await deleteBlobAndParts(store, fileId, meta);
          return jsonResponse(
            {error: '24 घंटे पूरे होने के कारण यह फ़ाइल स्वतः हटा दी गई है।'},
            410,
          );
        }

        const headers = {
          'Content-Type': meta.mimeType,
          'Content-Disposition': `inline; filename="${encodeURIComponent(meta.originalName)}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        };

        if (meta.totalChunks <= 1) {
          const singleBuf = await store.get(`${fileId}_part_0`, {
            type: 'arrayBuffer',
          });
          if (!singleBuf) {
            return jsonResponse({error: 'फ़ाइल उपलब्ध नहीं है।'}, 404);
          }
          return new Response(singleBuf, {status: 200, headers});
        }

        // Stream multi-chunk file seamlessly
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              for (let i = 0; i < meta.totalChunks; i++) {
                const part = await store.get(`${fileId}_part_${i}`, {
                  type: 'arrayBuffer',
                });
                if (!part) {
                  controller.error(new Error('Missing file chunk'));
                  return;
                }
                controller.enqueue(new Uint8Array(part));
              }
              controller.close();
            } catch (streamErr) {
              controller.error(streamErr);
            }
          },
        });

        return new Response(stream, {status: 200, headers});
      }
    }

    return jsonResponse({error: 'अमान्य API मार्ग।'}, 404);
  } catch (err) {
    console.error('Netlify API error:', err);
    return jsonResponse(
      {error: 'सर्वर पर फ़ाइल प्रोसेस करने में त्रुटि हुई। कृपया पुनः प्रयास करें।'},
      500,
    );
  }
};
