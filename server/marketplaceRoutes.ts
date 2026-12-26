import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { createStableId } from '../src/shared/ids.ts';
import { BOOTSTRAP_ADMIN_EMAILS, isAdminEmail } from '../src/shared/mediaConfig.ts';
import { redisCache } from './adapters/redisCache.ts';
import {
  deleteFileCache,
  readFileCache,
  writeFileCache,
} from './adapters/fileCache.ts';
import {
  createSandboxCheckoutSession,
  inspectPaymentProvider,
} from './adapters/paymentProvider.ts';
import { inspectSupabaseStorageConfiguration } from './adapters/supabaseStorage.ts';
import {
  requireAdmin,
  requireAuth,
  type AuthedRequest,
  type VerifiedUser,
} from './authMiddleware.ts';
import {
  createSignedMediaToken,
  hashUserAgent,
} from './mediaSecurity.ts';
import { loadMetaState, recordSecurityEvent, saveMetaState } from './storageStore.ts';
import {
  ALLOWED_PROJECT_STATUSES,
  VALID_STATUS_TRANSITIONS,
  hasActiveEntitlement,
  loadPlatformState,
  savePlatformState,
  toClientSafeInquiry,
  toClientSafeProject,
  toPublicProduct,
  toSafeSlug,
  type ClientProjectRecord,
  type ProjectStatus,
} from './marketplaceStore.ts';

const adminEnv = process.env.ADMIN_EMAIL || process.env.ADMIN_EMAILS || BOOTSTRAP_ADMIN_EMAILS.join(',');
const ADMIN_EMAILS = adminEnv.toLowerCase().split(',').map((s) => s.trim());

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const CACHE_KEY_PRODUCTS = 'vv:public:marketplace:products:v1';
const CACHE_KEY_SERVICES = 'vv:public:work:services:v1';
const CACHE_KEY_STORIES = 'vv:public:stories:v1';
const CACHE_KEY_EBOOKS = 'vv:public:ebooks:v1';
const CACHE_KEY_SHOWCASE = 'vv:public:work:showcase:v1';
const CACHE_KEY_PROVIDER = 'vv:public:provider:status:v1';
const PUBLIC_CACHE_TTL_SECONDS = 90;

function sendCachedPublicJson(
  req: Request,
  res: Response,
  data: unknown,
  etag?: string,
  maxAge = 30
): void {
  res.setHeader('Cache-Control', `public, max-age=${maxAge}, stale-while-revalidate=120`);
  if (etag) {
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
  }
  res.json(data);
}

export function warmPublicCatalogCaches(): void {
  try {
    const state = loadPlatformState();
    const products = Object.values(state.products)
      .filter((p) => p.isPublished)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 24)
      .map((prod) => ({
        ...toPublicProduct(prod, { hasEntitlement: false, isAdmin: false }),
        isTestEntitlement: false,
      }));
    const productsPayload = {
      items: products,
      total: Object.values(state.products).filter((p) => p.isPublished).length,
      nextCursor: null,
    };
    writeFileCache(CACHE_KEY_PRODUCTS, productsPayload, PUBLIC_CACHE_TTL_SECONDS);

    const services = Object.values(state.services)
      .filter((s) => s.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt));
    writeFileCache(CACHE_KEY_SERVICES, { items: services }, PUBLIC_CACHE_TTL_SECONDS);
  } catch {
    // Non-fatal warmup failure
  }
}

async function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase().trim();
    const emailVerified = Boolean(decoded.email_verified);
    req.user = {
      uid: decoded.uid,
      email,
      emailVerified,
      isAdmin: emailVerified && (ADMIN_EMAILS.includes(email) || isAdminEmail(email)),
    } satisfies VerifiedUser;
  } catch {
    // Public endpoint continues unauthenticated on invalid optional token
  }
  next();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : req.ip;
  return (raw || 'unknown').trim().slice(0, 64);
}

// ---------------------------------------------------------------------------
// Zod Validation Schemas
// ---------------------------------------------------------------------------
const productBodySchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(4000).default(''),
  category: z.string().trim().min(2).max(60).default('cover'),
  mediaKind: z.enum(['image', 'video', 'audio', 'animation', 'document']).default('image'),
  accessType: z.enum(['free', 'premium']).default('premium'),
  priceMinor: z.number().int().min(0).max(100_000_000).default(0),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  deliveryFileId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  previewFileId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  isPublished: z.boolean().default(false),
});

const serviceBodySchema = z.object({
  title: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(60),
  shortSummary: z.string().trim().max(400).default(''),
  description: z.string().trim().max(4000).default(''),
  deliverables: z.array(z.string().trim().min(1).max(140)).max(20).default([]),
  startingPriceMinor: z.number().int().min(0).max(500_000_000).nullable().default(null),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  turnaroundLabel: z.string().trim().max(80).default(''),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});

const inquiryBodySchema = z.object({
  serviceId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  clientName: z.string().trim().min(2).max(120),
  clientEmail: z.string().trim().email().max(180),
  clientPhone: z.string().trim().max(40).default(''),
  companyName: z.string().trim().max(140).default(''),
  projectTitle: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(4000),
  budgetRange: z.string().trim().max(80).default(''),
  expectedDeadline: z.string().trim().max(20).default(''),
});

const statusUpdateSchema = z.object({
  status: z.enum(ALLOWED_PROJECT_STATUSES as [ProjectStatus, ...ProjectStatus[]]),
  note: z.string().trim().max(500).default(''),
});

const quoteBodySchema = z.object({
  amountMinor: z.number().int().min(0).max(500_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  scopeSummary: z.string().trim().min(5).max(2000),
  validUntil: z.string().trim().max(20).default(''),
  advanceToQuotationSent: z.boolean().default(true),
});

const messageBodySchema = z.object({
  body: z.string().trim().min(1).max(4000),
  isInternal: z.boolean().default(false),
});

const assignBodySchema = z.object({
  assigneeUid: z.string().trim().min(2).max(128),
  assigneeEmail: z.string().trim().email().max(180),
  roleLabel: z.string().trim().min(2).max(60).default('specialist'),
});

const checkoutBodySchema = z.object({
  mode: z.enum(['live', 'sandbox_test']).default('sandbox_test'),
});

const purchaseStatusSchema = z.object({
  status: z.enum(['paid', 'refunded', 'revoked', 'test_sandbox']),
  note: z.string().trim().max(400).default(''),
});

const storyBodySchema = z.object({
  title: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(600).default(''),
  mediaKind: z.enum(['image', 'video', 'text']).default('text'),
  fileId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  bgStyle: z.string().trim().max(80).default('sunset'),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  isPublished: z.boolean().default(true),
  expiresHours: z.number().int().min(0).max(720).default(0), // 0 = evergreen
});

const ebookBodySchema = z.object({
  title: z.string().trim().min(2).max(160),
  author: z.string().trim().min(1).max(100).default('Visual Vibes'),
  description: z.string().trim().max(4000).default(''),
  excerpt: z.string().trim().max(4000).default(''),
  category: z.string().trim().min(2).max(60).default('Guide'),
  priceMinor: z.number().int().min(0).max(100_000_000).default(0),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  pageCount: z.number().int().min(1).max(10000).nullable().default(null),
  coverFileId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  bookFileId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  isPublished: z.boolean().default(true),
});

const showcaseBodySchema = z.object({
  title: z.string().trim().min(2).max(160),
  clientLabel: z.string().trim().max(120).default(''),
  category: z.string().trim().min(2).max(60).default('Design'),
  summary: z.string().trim().max(2000).default(''),
  mediaKind: z.enum(['image', 'video', 'audio', 'document']).default('image'),
  fileId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  isPublished: z.boolean().default(true),
});

export function registerMarketplaceAndServiceRoutes(
  app: express.Express,
  signingSecret: string
): void {
  // Helper: mint short-lived stream URL for an existing server object
  const mintStreamPayload = (
    req: Request,
    fileId: string,
    opts: { allowDownload: boolean; protectedView: boolean; download?: boolean }
  ) => {
    const meta = loadMetaState();
    const obj = meta.objects[fileId];
    if (!obj) return null;
    const uaHash = hashUserAgent(req.headers['user-agent']);
    const exp = Date.now() + 15 * 60 * 1000;
    const token = createSignedMediaToken(
      {
        fileId: obj.fileId,
        storageKey: obj.storageKey,
        mimeType: obj.mimeType,
        downloadName: obj.originalName,
        allowDownload: opts.allowDownload,
        protectedView: opts.protectedView,
        uaHash,
        dl: Boolean(opts.download),
        exp,
      },
      signingSecret
    );
    return {
      url: `/api/media/stream?token=${encodeURIComponent(token)}`,
      expiresAt: new Date(exp).toISOString(),
      mimeType: obj.mimeType,
      sizeBytes: obj.sizeBytes,
      originalName: obj.originalName,
    };
  };

  // -------------------------------------------------------------------------
  // Admin Media Library Picker (for attaching large uploads to posts/books)
  // -------------------------------------------------------------------------
  app.get('/api/admin/media-objects', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const meta = loadMetaState();
    const items = Object.values(meta.objects)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .map((obj) => ({
        fileId: obj.fileId,
        fileName: obj.fileName,
        originalName: obj.originalName,
        mediaType: obj.mediaType,
        mimeType: obj.mimeType,
        sizeBytes: obj.sizeBytes,
        createdAt: obj.createdAt,
      }));
    res.json({ items });
  });
  // -------------------------------------------------------------------------
  // Public Provider & Infrastructure Status (no secrets exposed)
  // -------------------------------------------------------------------------
  app.get('/api/marketplace/provider-status', (req: Request, res: Response) => {
    const fileHit = readFileCache<unknown>(CACHE_KEY_PROVIDER);
    if (fileHit) {
      sendCachedPublicJson(req, res, fileHit.data, fileHit.etag, 60);
      return;
    }
    const payment = inspectPaymentProvider();
    const storage = inspectSupabaseStorageConfiguration();
    const payload = {
      payment,
      storage: {
        configured: storage.configured,
        buckets: Object.values(storage.buckets).map((b) => ({
          id: b.id,
          isPublic: b.isPublic,
        })),
      },
      cacheMode: redisCache.mode,
    };
    const { etag } = writeFileCache(CACHE_KEY_PROVIDER, payload, 120);
    sendCachedPublicJson(req, res, payload, etag, 60);
  });

  // -------------------------------------------------------------------------
  // SEO: Dynamic Public Sitemap (ONLY public published pages/items)
  // -------------------------------------------------------------------------
  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`)
      .trim()
      .replace(/\/+$/, '');
    const state = loadPlatformState();
    const now = new Date().toISOString().slice(0, 10);

    const urls: { loc: string; lastmod: string; priority: string }[] = [
      { loc: `${baseUrl}/`, lastmod: now, priority: '1.0' },
    ];

    for (const prod of Object.values(state.products)) {
      if (!prod.isPublished) continue;
      // Only include safe public slug metadata (never private object keys)
      urls.push({
        loc: `${baseUrl}/?view=marketplace&item=${encodeURIComponent(prod.slug)}`,
        lastmod: (prod.updatedAt || prod.createdAt).slice(0, 10),
        priority: '0.7',
      });
    }

    for (const svc of Object.values(state.services)) {
      if (!svc.isActive) continue;
      urls.push({
        loc: `${baseUrl}/?view=work&service=${encodeURIComponent(svc.slug)}`,
        lastmod: (svc.updatedAt || svc.createdAt).slice(0, 10),
        priority: '0.8',
      });
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map(
        (u) =>
          `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n    <priority>${u.priority}</priority>\n  </url>`
      )
      .join('\n')}\n</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  });

  // -------------------------------------------------------------------------
  // Real Media View Counter (rate-limited)
  // -------------------------------------------------------------------------
  app.post('/api/media/:fileId/view', async (req: Request, res: Response) => {
    const fileId = req.params.fileId;
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    const ip = resolveClientIp(req);
    const limit = await redisCache.checkRateLimit(`view:${ip}:${fileId}`, 10, 60);
    if (!limit.allowed) {
      res.status(429).json({ error: 'Too many requests.' });
      return;
    }
    const state = loadPlatformState();
    state.mediaViews[fileId] = (state.mediaViews[fileId] || 0) + 1;
    savePlatformState(state);
    res.json({ ok: true, views: state.mediaViews[fileId] });
  });

  // -------------------------------------------------------------------------
  // Marketplace — Public Discovery & Entitlement-Verified Access
  // -------------------------------------------------------------------------
  app.get('/api/marketplace/products', optionalAuth, async (req: AuthedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const accessType = String(req.query.accessType || '').trim().toLowerCase();
    const cursor = String(req.query.cursor || '').trim();
    const limitParam = Number(req.query.limit || 24);
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, Math.round(limitParam)), 60) : 24;

    const isDefaultPublicQuery = !q && !category && !accessType && !cursor && !req.user;
    if (isDefaultPublicQuery) {
      const fileHit = readFileCache<unknown>(CACHE_KEY_PRODUCTS);
      if (fileHit) {
        sendCachedPublicJson(req, res, fileHit.data, fileHit.etag, 30);
        return;
      }
      const cached = await redisCache.get<unknown>(CACHE_KEY_PRODUCTS);
      if (cached) {
        const { etag } = writeFileCache(CACHE_KEY_PRODUCTS, cached, PUBLIC_CACHE_TTL_SECONDS);
        sendCachedPublicJson(req, res, cached, etag, 30);
        return;
      }
    }

    const state = loadPlatformState();
    let list = Object.values(state.products)
      .filter((p) => p.isPublished)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (category && category !== 'all') {
      list = list.filter((p) => p.category.toLowerCase() === category);
    }
    if (accessType === 'free' || accessType === 'premium') {
      list = list.filter((p) => p.accessType === accessType);
    }
    if (q) {
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    const startIdx = cursor ? Math.max(0, list.findIndex((p) => p.id === cursor) + 1) : 0;
    const page = list.slice(startIdx, startIdx + limit);
    const nextCursor = startIdx + limit < list.length ? page[page.length - 1]?.id || null : null;

    const items = page.map((prod) => {
      const ent = req.user ? hasActiveEntitlement(state, req.user.uid, prod.id) : null;
      return {
        ...toPublicProduct(prod, {
          hasEntitlement: Boolean(ent),
          isAdmin: Boolean(req.user?.isAdmin),
        }),
        isTestEntitlement: Boolean(ent?.isTestEntitlement),
      };
    });

    const payload = { items, total: list.length, nextCursor };
    if (isDefaultPublicQuery) {
      await redisCache.set(CACHE_KEY_PRODUCTS, payload, PUBLIC_CACHE_TTL_SECONDS);
      const { etag } = writeFileCache(CACHE_KEY_PRODUCTS, payload, PUBLIC_CACHE_TTL_SECONDS);
      sendCachedPublicJson(req, res, payload, etag, 30);
      return;
    }
    res.json(payload);
  });

  app.get('/api/marketplace/products/:productId', optionalAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const prod = state.products[req.params.productId];
    if (!prod || (!prod.isPublished && !req.user?.isAdmin)) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const ent = req.user ? hasActiveEntitlement(state, req.user.uid, prod.id) : null;
    res.json({
      ...toPublicProduct(prod, {
        hasEntitlement: Boolean(ent),
        isAdmin: Boolean(req.user?.isAdmin),
      }),
      isTestEntitlement: Boolean(ent?.isTestEntitlement),
    });
  });

  app.post(
    '/api/marketplace/products/:productId/checkout',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      const parsed = checkoutBodySchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid checkout request.' });
        return;
      }

      const limit = await redisCache.checkRateLimit(`checkout:${req.user!.uid}`, 12, 60);
      if (!limit.allowed) {
        res.status(429).json({ error: 'Too many checkout attempts. Please wait a moment.' });
        return;
      }

      const state = loadPlatformState();
      const prod = state.products[req.params.productId];
      if (!prod || !prod.isPublished) {
        res.status(404).json({ error: 'Product is not available.' });
        return;
      }

      const existing = hasActiveEntitlement(state, req.user!.uid, prod.id);
      if (existing) {
        res.json({
          alreadyOwned: true,
          entitlement: existing,
          message: 'You already have access to this item.',
        });
        return;
      }

      const now = new Date().toISOString();
      const purchaseId = createStableId('pur');
      const entId = createStableId('ent');

      // FREE digital products grant immediate free entitlement
      if (prod.accessType === 'free' || prod.priceMinor === 0) {
        state.purchases[purchaseId] = {
          id: purchaseId,
          userId: req.user!.uid,
          userEmail: req.user!.email,
          productId: prod.id,
          productTitle: prod.title,
          amountMinor: 0,
          currency: prod.currency,
          status: 'paid',
          provider: 'free-claim',
          providerSessionId: `free_${purchaseId}`,
          isTestEntitlement: false,
          createdAt: now,
          updatedAt: now,
        };
        state.entitlements[entId] = {
          id: entId,
          userId: req.user!.uid,
          productId: prod.id,
          purchaseId,
          grantedVia: 'free_claim',
          isTestEntitlement: false,
          createdAt: now,
        };
        savePlatformState(state);
        res.status(201).json({
          purchase: state.purchases[purchaseId],
          entitlement: state.entitlements[entId],
          isTestMode: false,
          message: 'Free item unlocked.',
        });
        return;
      }

      // PREMIUM digital products — never fake a live payment
      const providerStatus = inspectPaymentProvider();
      if (parsed.data.mode === 'live' && !providerStatus.liveConfigured) {
        res.status(503).json({
          error:
            'No live payment gateway is configured on this server yet. Connect a payment provider in server environment variables, or use Sandbox Test Mode (non-production only).',
        });
        return;
      }

      if (!providerStatus.sandboxTestEnabled && !providerStatus.liveConfigured) {
        res.status(503).json({
          error: 'Payments are not currently configured on this server.',
        });
        return;
      }

      if (providerStatus.sandboxTestEnabled) {
        const session = createSandboxCheckoutSession({
          orderId: purchaseId,
          productId: prod.id,
          amountMinor: prod.priceMinor,
          currency: prod.currency,
        });
        state.purchases[purchaseId] = {
          id: purchaseId,
          userId: req.user!.uid,
          userEmail: req.user!.email,
          productId: prod.id,
          productTitle: prod.title,
          amountMinor: prod.priceMinor,
          currency: prod.currency,
          status: 'test_sandbox',
          provider: 'sandbox-test',
          providerSessionId: session.sessionId,
          isTestEntitlement: true,
          note: session.note,
          createdAt: now,
          updatedAt: now,
        };
        state.entitlements[entId] = {
          id: entId,
          userId: req.user!.uid,
          productId: prod.id,
          purchaseId,
          grantedVia: 'sandbox_test',
          isTestEntitlement: true,
          createdAt: now,
        };
        savePlatformState(state);
        res.status(201).json({
          purchase: state.purchases[purchaseId],
          entitlement: state.entitlements[entId],
          isTestMode: true,
          message: session.note,
        });
        return;
      }

      res.status(501).json({
        error: `Live ${providerStatus.provider} checkout session handler is ready to be connected to your merchant keys.`,
      });
    }
  );

  app.post(
    '/api/marketplace/products/:productId/signed-url',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const state = loadPlatformState();
      const prod = state.products[req.params.productId];
      if (!prod) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }

      const download = Boolean(req.body?.download);
      const isFree = prod.accessType === 'free' || prod.priceMinor === 0;
      const entitlement = hasActiveEntitlement(state, req.user!.uid, prod.id);
      const allowed = req.user!.isAdmin || isFree || Boolean(entitlement);

      if (!allowed) {
        res.status(403).json({ error: 'Purchase or entitlement required to access this premium asset.' });
        return;
      }

      const targetFileId = prod.deliveryFileId || prod.previewFileId;
      if (!targetFileId) {
        res.status(404).json({ error: 'No deliverable media file is attached to this product yet.' });
        return;
      }

      const meta = loadMetaState();
      const obj = meta.objects[targetFileId];
      if (!obj) {
        res.status(404).json({ error: 'Attached media object was not found in server storage.' });
        return;
      }

      const uaHash = hashUserAgent(req.headers['user-agent']);
      const exp = Date.now() + 5 * 60 * 1000; // Short-lived 5-minute signed URL
      const token = createSignedMediaToken(
        {
          fileId: obj.fileId,
          storageKey: obj.storageKey,
          mimeType: obj.mimeType,
          downloadName: obj.originalName,
          allowDownload: true,
          protectedView: !download,
          uaHash,
          dl: download,
          exp,
        },
        signingSecret
      );

      res.json({
        url: `/api/media/stream?token=${encodeURIComponent(token)}`,
        expiresAt: new Date(exp).toISOString(),
        mimeType: obj.mimeType,
        sizeBytes: obj.sizeBytes,
        isTestEntitlement: Boolean(entitlement?.isTestEntitlement),
      });
    }
  );

  app.get('/api/marketplace/purchases', requireAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const mine = Object.values(state.purchases)
      .filter((p) => p.userId === req.user!.uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ items: mine });
  });

  // -------------------------------------------------------------------------
  // Admin Marketplace Management
  // -------------------------------------------------------------------------
  app.get('/api/admin/marketplace/products', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const items = Object.values(state.products).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ items });
  });

  app.post('/api/admin/marketplace/products', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = productBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data.' });
      return;
    }
    const state = loadPlatformState();
    const now = new Date().toISOString();
    const id = createStableId('prd');
    const slug = `${toSafeSlug(parsed.data.title)}-${id.slice(-5)}`;
    const record = {
      id,
      slug,
      ...parsed.data,
      priceMinor: parsed.data.accessType === 'free' ? 0 : parsed.data.priceMinor,
      createdBy: req.user!.email,
      createdAt: now,
      updatedAt: now,
    };
    state.products[id] = record;
    savePlatformState(state);
    await redisCache.del(CACHE_KEY_PRODUCTS);
    deleteFileCache(CACHE_KEY_PRODUCTS);

    const meta = loadMetaState();
    recordSecurityEvent(meta, {
      type: 'admin_action',
      summary: `Created marketplace product: ${record.title} (${record.accessType})`,
      actor: req.user!.email,
    });
    saveMetaState(meta);

    res.status(201).json({ product: record });
  });

  app.put('/api/admin/marketplace/products/:productId', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = productBodySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product update.' });
      return;
    }
    const state = loadPlatformState();
    const existing = state.products[req.params.productId];
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const nextAccess = parsed.data.accessType ?? existing.accessType;
    const updated = {
      ...existing,
      ...parsed.data,
      priceMinor: nextAccess === 'free' ? 0 : parsed.data.priceMinor ?? existing.priceMinor,
      updatedAt: new Date().toISOString(),
    };
    state.products[existing.id] = updated;
    savePlatformState(state);
    await redisCache.del(CACHE_KEY_PRODUCTS);
    deleteFileCache(CACHE_KEY_PRODUCTS);
    res.json({ product: updated });
  });

  app.delete('/api/admin/marketplace/products/:productId', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const existing = state.products[req.params.productId];
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    delete state.products[existing.id];
    savePlatformState(state);
    await redisCache.del(CACHE_KEY_PRODUCTS);
    deleteFileCache(CACHE_KEY_PRODUCTS);
    res.json({ deleted: true });
  });

  app.get('/api/admin/marketplace/purchases', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const items = Object.values(state.purchases).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ items });
  });

  app.post('/api/admin/marketplace/purchases/:purchaseId/status', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = purchaseStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid purchase status update.' });
      return;
    }
    const state = loadPlatformState();
    const purchase = state.purchases[req.params.purchaseId];
    if (!purchase) {
      res.status(404).json({ error: 'Purchase not found.' });
      return;
    }
    const now = new Date().toISOString();
    purchase.status = parsed.data.status;
    if (parsed.data.note) purchase.note = parsed.data.note;
    purchase.updatedAt = now;

    if (parsed.data.status === 'refunded' || parsed.data.status === 'revoked') {
      for (const ent of Object.values(state.entitlements)) {
        if (ent.purchaseId === purchase.id) {
          ent.revokedAt = now;
        }
      }
    }
    savePlatformState(state);

    const meta = loadMetaState();
    recordSecurityEvent(meta, {
      type: 'admin_action',
      summary: `Updated purchase ${purchase.id} status to ${purchase.status}`,
      actor: req.user!.email,
    });
    saveMetaState(meta);

    res.json({ purchase });
  });

  // -------------------------------------------------------------------------
  // Work With Us — Public Services & Client Inquiries/Projects
  // -------------------------------------------------------------------------
  app.get('/api/work/services', async (req: Request, res: Response) => {
    const fileHit = readFileCache<unknown>(CACHE_KEY_SERVICES);
    if (fileHit) {
      sendCachedPublicJson(req, res, fileHit.data, fileHit.etag, 45);
      return;
    }
    const cached = await redisCache.get<unknown>(CACHE_KEY_SERVICES);
    if (cached) {
      const { etag } = writeFileCache(CACHE_KEY_SERVICES, cached, PUBLIC_CACHE_TTL_SECONDS);
      sendCachedPublicJson(req, res, cached, etag, 45);
      return;
    }
    const state = loadPlatformState();
    const items = Object.values(state.services)
      .filter((s) => s.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt));
    const payload = { items };
    await redisCache.set(CACHE_KEY_SERVICES, payload, PUBLIC_CACHE_TTL_SECONDS);
    const { etag } = writeFileCache(CACHE_KEY_SERVICES, payload, PUBLIC_CACHE_TTL_SECONDS);
    sendCachedPublicJson(req, res, payload, etag, 45);
  });

  app.post('/api/work/inquiries', optionalAuth, async (req: AuthedRequest, res: Response) => {
    const ip = resolveClientIp(req);
    const limit = await redisCache.checkRateLimit(`inquiry:${ip}`, 8, 300);
    if (!limit.allowed) {
      res.status(429).json({ error: 'Too many requests submitted. Please try again in a few minutes.' });
      return;
    }
    const parsed = inquiryBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please check the inquiry fields.' });
      return;
    }
    const state = loadPlatformState();
    const linkedService = parsed.data.serviceId ? state.services[parsed.data.serviceId] : undefined;
    const now = new Date().toISOString();
    const id = createStableId('inq');
    const inquiry = {
      id,
      clientUserId: req.user?.uid || null,
      serviceId: linkedService?.id || null,
      serviceTitle: linkedService?.title || 'Custom Creative Request',
      clientName: parsed.data.clientName,
      clientEmail: parsed.data.clientEmail.toLowerCase(),
      clientPhone: parsed.data.clientPhone,
      companyName: parsed.data.companyName,
      projectTitle: parsed.data.projectTitle,
      description: parsed.data.description,
      budgetRange: parsed.data.budgetRange,
      expectedDeadline: parsed.data.expectedDeadline,
      status: 'NEW' as ProjectStatus,
      internalNotes: '',
      createdAt: now,
      updatedAt: now,
    };
    state.inquiries[id] = inquiry;
    savePlatformState(state);

    res.status(201).json({
      inquiry: toClientSafeInquiry(inquiry),
      message: 'Your project inquiry has been submitted.',
    });
  });

  app.get('/api/work/my-requests', requireAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const uid = req.user!.uid;
    const email = req.user!.email.toLowerCase();

    const inquiries = Object.values(state.inquiries)
      .filter((i) => i.clientUserId === uid || (email && i.clientEmail.toLowerCase() === email))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toClientSafeInquiry);

    const projects = Object.values(state.projects)
      .filter((p) => p.clientUserId === uid || (email && p.clientEmail.toLowerCase() === email))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toClientSafeProject);

    res.json({ inquiries, projects });
  });

  app.get('/api/work/assigned-projects', requireAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const uid = req.user!.uid;
    const email = req.user!.email.toLowerCase();

    const projects = Object.values(state.projects)
      .filter(
        (p) =>
          req.user!.isAdmin ||
          p.assignments.some(
            (a) => a.assigneeUid === uid || (email && a.assigneeEmail.toLowerCase() === email)
          )
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => (req.user!.isAdmin ? p : toClientSafeProject(p)));

    res.json({ projects });
  });

  app.post('/api/work/projects/:projectId/messages', requireAuth, (req: AuthedRequest, res: Response) => {
    const parsed = messageBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Message cannot be empty.' });
      return;
    }
    const state = loadPlatformState();
    const project = state.projects[req.params.projectId];
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const uid = req.user!.uid;
    const email = req.user!.email.toLowerCase();
    const isOwner = project.clientUserId === uid || (email && project.clientEmail.toLowerCase() === email);
    const isAssignee = project.assignments.some(
      (a) => a.assigneeUid === uid || (email && a.assigneeEmail.toLowerCase() === email)
    );
    if (!req.user!.isAdmin && !isOwner && !isAssignee) {
      res.status(403).json({ error: 'You do not have access to this project thread.' });
      return;
    }

    const msg = {
      id: createStableId('pmsg'),
      projectId: project.id,
      senderId: uid,
      senderLabel: req.user!.isAdmin ? 'Admin Team' : isAssignee ? 'Assigned Specialist' : project.clientName,
      body: parsed.data.body,
      // Only administrators can post internal team notes
      isInternal: req.user!.isAdmin ? parsed.data.isInternal : false,
      createdAt: new Date().toISOString(),
    };
    project.messages.push(msg);
    project.updatedAt = msg.createdAt;
    savePlatformState(state);

    res.status(201).json({ message: msg });
  });

  // -------------------------------------------------------------------------
  // Admin Work With Us Management
  // -------------------------------------------------------------------------
  app.get('/api/admin/work/services', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const items = Object.values(state.services).sort(
      (a, b) => a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt)
    );
    res.json({ items });
  });

  app.post('/api/admin/work/services', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = serviceBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service details.' });
      return;
    }
    const state = loadPlatformState();
    const now = new Date().toISOString();
    const id = createStableId('svc');
    const record = {
      id,
      slug: `${toSafeSlug(parsed.data.title)}-${id.slice(-5)}`,
      ...parsed.data,
      createdBy: req.user!.email,
      createdAt: now,
      updatedAt: now,
    };
    state.services[id] = record;
    savePlatformState(state);
    await redisCache.del(CACHE_KEY_SERVICES);
    deleteFileCache(CACHE_KEY_SERVICES);
    res.status(201).json({ service: record });
  });

  app.put('/api/admin/work/services/:serviceId', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = serviceBodySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service update.' });
      return;
    }
    const state = loadPlatformState();
    const existing = state.services[req.params.serviceId];
    if (!existing) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }
    const updated = { ...existing, ...parsed.data, updatedAt: new Date().toISOString() };
    state.services[existing.id] = updated;
    savePlatformState(state);
    await redisCache.del(CACHE_KEY_SERVICES);
    deleteFileCache(CACHE_KEY_SERVICES);
    res.json({ service: updated });
  });

  app.delete('/api/admin/work/services/:serviceId', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    if (!state.services[req.params.serviceId]) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }
    delete state.services[req.params.serviceId];
    savePlatformState(state);
    await redisCache.del(CACHE_KEY_SERVICES);
    deleteFileCache(CACHE_KEY_SERVICES);
    res.json({ deleted: true });
  });

  app.get('/api/admin/work/inquiries', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const statusFilter = String(req.query.status || '').trim().toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const state = loadPlatformState();
    let items = Object.values(state.inquiries).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (statusFilter && statusFilter !== 'ALL') {
      items = items.filter((i) => i.status === statusFilter);
    }
    if (q) {
      items = items.filter(
        (i) =>
          i.projectTitle.toLowerCase().includes(q) ||
          i.clientName.toLowerCase().includes(q) ||
          i.clientEmail.toLowerCase().includes(q) ||
          i.serviceTitle.toLowerCase().includes(q)
      );
    }
    res.json({ items });
  });

  app.post('/api/admin/work/inquiries/:inquiryId/status', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status update.' });
      return;
    }
    const state = loadPlatformState();
    const inq = state.inquiries[req.params.inquiryId];
    if (!inq) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }
    inq.status = parsed.data.status;
    if (typeof req.body?.internalNotes === 'string') {
      inq.internalNotes = req.body.internalNotes.slice(0, 4000);
    }
    inq.updatedAt = new Date().toISOString();
    savePlatformState(state);
    res.json({ inquiry: inq });
  });

  app.post('/api/admin/work/inquiries/:inquiryId/convert', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const inq = state.inquiries[req.params.inquiryId];
    if (!inq) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }
    if (inq.convertedProjectId && state.projects[inq.convertedProjectId]) {
      res.json({ project: state.projects[inq.convertedProjectId], alreadyConverted: true });
      return;
    }
    const now = new Date().toISOString();
    const projectId = createStableId('prj');
    const project: ClientProjectRecord = {
      id: projectId,
      inquiryId: inq.id,
      clientUserId: inq.clientUserId,
      clientName: inq.clientName,
      clientEmail: inq.clientEmail,
      serviceId: inq.serviceId,
      serviceTitle: inq.serviceTitle,
      title: inq.projectTitle,
      description: inq.description,
      status: 'REVIEWING',
      budgetRange: inq.budgetRange,
      expectedDeadline: inq.expectedDeadline,
      internalNotes: inq.internalNotes,
      assignments: [],
      quotes: [],
      messages: [],
      statusHistory: [
        {
          id: createStableId('psh'),
          projectId,
          fromStatus: inq.status,
          toStatus: 'REVIEWING',
          note: 'Converted inquiry into active client project.',
          changedBy: req.user!.email,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    inq.status = 'REVIEWING';
    inq.convertedProjectId = projectId;
    inq.updatedAt = now;
    state.projects[projectId] = project;
    savePlatformState(state);

    const meta = loadMetaState();
    recordSecurityEvent(meta, {
      type: 'admin_action',
      summary: `Converted inquiry "${inq.projectTitle}" into project ${projectId}`,
      actor: req.user!.email,
    });
    saveMetaState(meta);

    res.status(201).json({ project });
  });

  app.get('/api/admin/work/projects', requireAuth, requireAdmin, (_req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const items = Object.values(state.projects).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ items });
  });

  app.post('/api/admin/work/projects/:projectId/status', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project status.' });
      return;
    }
    const state = loadPlatformState();
    const project = state.projects[req.params.projectId];
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const nextStatus = parsed.data.status;
    if (project.status !== nextStatus) {
      const allowed = VALID_STATUS_TRANSITIONS[project.status] || [];
      if (!allowed.includes(nextStatus)) {
        res.status(400).json({
          error: `Cannot transition project from ${project.status} to ${nextStatus}. Allowed next statuses: ${allowed.join(', ') || 'none'}.`,
        });
        return;
      }
      const now = new Date().toISOString();
      project.statusHistory.push({
        id: createStableId('psh'),
        projectId: project.id,
        fromStatus: project.status,
        toStatus: nextStatus,
        note: parsed.data.note,
        changedBy: req.user!.email,
        createdAt: now,
      });
      project.status = nextStatus;
      project.updatedAt = now;
      savePlatformState(state);
    }
    res.json({ project });
  });

  app.post('/api/admin/work/projects/:projectId/notes', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const note = typeof req.body?.internalNotes === 'string' ? req.body.internalNotes.slice(0, 4000) : null;
    if (note === null) {
      res.status(400).json({ error: 'internalNotes string is required.' });
      return;
    }
    const state = loadPlatformState();
    const project = state.projects[req.params.projectId];
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    project.internalNotes = note;
    project.updatedAt = new Date().toISOString();
    savePlatformState(state);
    res.json({ project });
  });

  app.post('/api/admin/work/projects/:projectId/assign', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = assignBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid assignment data.' });
      return;
    }
    const state = loadPlatformState();
    const project = state.projects[req.params.projectId];
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const exists = project.assignments.some((a) => a.assigneeUid === parsed.data.assigneeUid);
    if (!exists) {
      project.assignments.push({
        assigneeUid: parsed.data.assigneeUid,
        assigneeEmail: parsed.data.assigneeEmail.toLowerCase(),
        roleLabel: parsed.data.roleLabel,
        assignedAt: new Date().toISOString(),
      });
      project.updatedAt = new Date().toISOString();
      savePlatformState(state);
    }
    res.json({ project });
  });

  app.post('/api/admin/work/projects/:projectId/quotes', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = quoteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quotation details.' });
      return;
    }
    const state = loadPlatformState();
    const project = state.projects[req.params.projectId];
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const now = new Date().toISOString();
    const quote = {
      id: createStableId('quo'),
      projectId: project.id,
      amountMinor: parsed.data.amountMinor,
      currency: parsed.data.currency,
      scopeSummary: parsed.data.scopeSummary,
      validUntil: parsed.data.validUntil,
      status: 'sent' as const,
      createdBy: req.user!.email,
      createdAt: now,
    };
    project.quotes.push(quote);
    if (
      parsed.data.advanceToQuotationSent &&
      (project.status === 'NEW' || project.status === 'REVIEWING')
    ) {
      project.statusHistory.push({
        id: createStableId('psh'),
        projectId: project.id,
        fromStatus: project.status,
        toStatus: 'QUOTATION_SENT',
        note: `Quotation sent (${quote.currency} ${(quote.amountMinor / 100).toFixed(2)}).`,
        changedBy: req.user!.email,
        createdAt: now,
      });
      project.status = 'QUOTATION_SENT';
    }
    project.updatedAt = now;
    savePlatformState(state);
    res.status(201).json({ quote, project });
  });

  // -------------------------------------------------------------------------
  // STORIES (Visual Swipeable Feed — Admin Published, Interactive)
  // -------------------------------------------------------------------------
  app.get('/api/stories', optionalAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const nowMs = Date.now();
    const uid = req.user?.uid || '';
    const items = Object.values(state.stories)
      .filter((s) => {
        if (!s.isPublished && !req.user?.isAdmin) return false;
        if (s.expiresAt && Date.parse(s.expiresAt) < nowMs && !req.user?.isAdmin) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({
        ...s,
        likesCount: s.likedBy.length,
        isLiked: Boolean(uid && s.likedBy.includes(uid)),
        hasMedia: Boolean(s.fileId),
        streamUrl: s.fileId
          ? mintStreamPayload(req, s.fileId, { allowDownload: false, protectedView: true })?.url || null
          : null,
        likedBy: undefined,
      }));
    res.json({ items });
  });

  app.post('/api/stories/:storyId/like', requireAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const story = state.stories[req.params.storyId];
    if (!story) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    const uid = req.user!.uid;
    const idx = story.likedBy.indexOf(uid);
    if (idx >= 0) {
      story.likedBy.splice(idx, 1);
    } else {
      story.likedBy.push(uid);
    }
    savePlatformState(state);
    res.json({ isLiked: idx < 0, likesCount: story.likedBy.length });
  });

  app.post('/api/stories/:storyId/view', async (req: Request, res: Response) => {
    const ip = resolveClientIp(req);
    const limit = await redisCache.checkRateLimit(`storyview:${ip}:${req.params.storyId}`, 6, 60);
    if (!limit.allowed) {
      res.json({ ok: true });
      return;
    }
    const state = loadPlatformState();
    const story = state.stories[req.params.storyId];
    if (!story) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    story.viewCount = (story.viewCount || 0) + 1;
    savePlatformState(state);
    res.json({ ok: true, viewCount: story.viewCount });
  });

  app.post('/api/admin/stories', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = storyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid story details.' });
      return;
    }
    const state = loadPlatformState();
    const id = createStableId('str');
    const now = new Date();
    const expiresAt =
      parsed.data.expiresHours > 0
        ? new Date(now.getTime() + parsed.data.expiresHours * 3600 * 1000).toISOString()
        : undefined;
    const record = {
      id,
      title: parsed.data.title,
      caption: parsed.data.caption,
      mediaKind: parsed.data.mediaKind,
      fileId: parsed.data.fileId || undefined,
      bgStyle: parsed.data.bgStyle,
      tags: parsed.data.tags,
      likedBy: [],
      viewCount: 0,
      isPublished: parsed.data.isPublished,
      createdBy: req.user!.email,
      createdAt: now.toISOString(),
      expiresAt,
    };
    state.stories[id] = record;
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_STORIES);
    res.status(201).json({ story: record });
  });

  app.delete('/api/admin/stories/:storyId', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    if (!state.stories[req.params.storyId]) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    delete state.stories[req.params.storyId];
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_STORIES);
    res.json({ deleted: true });
  });

  // -------------------------------------------------------------------------
  // E-BOOKS (Paid Digital Bookstore & Reader)
  // -------------------------------------------------------------------------
  app.get('/api/ebooks', optionalAuth, (req: AuthedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const state = loadPlatformState();

    let list = Object.values(state.ebooks)
      .filter((b) => b.isPublished || req.user?.isAdmin)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (category && category !== 'all') {
      list = list.filter((b) => b.category.toLowerCase() === category);
    }
    if (q) {
      list = list.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.description.toLowerCase().includes(q) ||
          b.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    const metaObjects = loadMetaState().objects;
    const items = list.map((book) => {
      const ent = req.user ? hasActiveEntitlement(state, req.user.uid, book.id) : null;
      const isFree = book.priceMinor === 0;
      const hasAccess = Boolean(req.user?.isAdmin || isFree || ent);
      const fileObj = book.bookFileId ? metaObjects[book.bookFileId] : undefined;
      const extLower = (fileObj?.extension || '').toLowerCase();
      const bookFormat: 'TXT' | 'PDF' | null = !fileObj
        ? null
        : extLower === '.txt' || fileObj.mimeType?.startsWith('text/plain')
        ? 'TXT'
        : 'PDF';
      const { bookFileId, coverFileId, ...rest } = book;
      return {
        ...rest,
        bookFileId: req.user?.isAdmin ? bookFileId : undefined,
        coverFileId: req.user?.isAdmin ? coverFileId : undefined,
        hasBookFile: Boolean(bookFileId),
        bookFormat,
        coverUrl: coverFileId
          ? mintStreamPayload(req, coverFileId, { allowDownload: false, protectedView: false })?.url || null
          : null,
        hasAccess,
        isTestEntitlement: Boolean(ent?.isTestEntitlement),
      };
    });

    res.json({ items });
  });

  app.post('/api/ebooks/:ebookId/checkout', requireAuth, async (req: AuthedRequest, res: Response) => {
    const limit = await redisCache.checkRateLimit(`ebuy:${req.user!.uid}`, 12, 60);
    if (!limit.allowed) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    const state = loadPlatformState();
    const book = state.ebooks[req.params.ebookId];
    if (!book || !book.isPublished) {
      res.status(404).json({ error: 'E-book not found.' });
      return;
    }
    const existing = hasActiveEntitlement(state, req.user!.uid, book.id);
    if (existing) {
      res.json({ alreadyOwned: true, message: 'Already in your library.' });
      return;
    }

    const now = new Date().toISOString();
    const purchaseId = createStableId('ebp');
    const entId = createStableId('ebe');

    if (book.priceMinor === 0) {
      state.purchases[purchaseId] = {
        id: purchaseId,
        userId: req.user!.uid,
        userEmail: req.user!.email,
        productId: book.id,
        productTitle: `[E-Book] ${book.title}`,
        amountMinor: 0,
        currency: book.currency,
        status: 'paid',
        provider: 'free-claim',
        providerSessionId: `free_${purchaseId}`,
        isTestEntitlement: false,
        createdAt: now,
        updatedAt: now,
      };
      state.entitlements[entId] = {
        id: entId,
        userId: req.user!.uid,
        productId: book.id,
        purchaseId,
        grantedVia: 'free_claim',
        isTestEntitlement: false,
        createdAt: now,
      };
      savePlatformState(state);
      res.status(201).json({ isTestMode: false, message: 'Added to your library.' });
      return;
    }

    const providerStatus = inspectPaymentProvider();
    if (!providerStatus.sandboxTestEnabled && !providerStatus.liveConfigured) {
      res.status(503).json({ error: 'Checkout is currently unavailable.' });
      return;
    }

    if (providerStatus.sandboxTestEnabled) {
      const session = createSandboxCheckoutSession({
        orderId: purchaseId,
        productId: book.id,
        amountMinor: book.priceMinor,
        currency: book.currency,
      });
      state.purchases[purchaseId] = {
        id: purchaseId,
        userId: req.user!.uid,
        userEmail: req.user!.email,
        productId: book.id,
        productTitle: `[E-Book] ${book.title}`,
        amountMinor: book.priceMinor,
        currency: book.currency,
        status: 'test_sandbox',
        provider: 'sandbox-test',
        providerSessionId: session.sessionId,
        isTestEntitlement: true,
        note: 'Added to your library.',
        createdAt: now,
        updatedAt: now,
      };
      state.entitlements[entId] = {
        id: entId,
        userId: req.user!.uid,
        productId: book.id,
        purchaseId,
        grantedVia: 'sandbox_test',
        isTestEntitlement: true,
        createdAt: now,
      };
      savePlatformState(state);
      res.status(201).json({ isTestMode: true, message: 'E-book unlocked and added to your library.' });
      return;
    }

    res.status(501).json({ error: 'Online checkout is being finalized.' });
  });

  app.post('/api/ebooks/:ebookId/read-url', requireAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const book = state.ebooks[req.params.ebookId];
    if (!book) {
      res.status(404).json({ error: 'E-book not found.' });
      return;
    }
    const ent = hasActiveEntitlement(state, req.user!.uid, book.id);
    if (!req.user!.isAdmin && book.priceMinor > 0 && !ent) {
      res.status(403).json({ error: 'Unlock this e-book to read the full edition.' });
      return;
    }
    if (!book.bookFileId) {
      res.status(404).json({ error: 'Full file is not attached yet.' });
      return;
    }
    const download = Boolean(req.body?.download);
    const payload = mintStreamPayload(req, book.bookFileId, {
      allowDownload: true,
      protectedView: !download,
      download,
    });
    if (!payload) {
      res.status(404).json({ error: 'E-book file is unavailable.' });
      return;
    }
    res.json({ ...payload, isTestEntitlement: Boolean(ent?.isTestEntitlement) });
  });

  app.post('/api/admin/ebooks', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = ebookBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid e-book details.' });
      return;
    }
    const state = loadPlatformState();
    const id = createStableId('ebk');
    const now = new Date().toISOString();
    const record = {
      id,
      slug: `${toSafeSlug(parsed.data.title)}-${id.slice(-5)}`,
      ...parsed.data,
      coverFileId: parsed.data.coverFileId || undefined,
      bookFileId: parsed.data.bookFileId || undefined,
      createdBy: req.user!.email,
      createdAt: now,
      updatedAt: now,
    };
    state.ebooks[id] = record;
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_EBOOKS);
    res.status(201).json({ ebook: record });
  });

  app.put('/api/admin/ebooks/:ebookId', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = ebookBodySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid e-book update.' });
      return;
    }
    const state = loadPlatformState();
    const existing = state.ebooks[req.params.ebookId];
    if (!existing) {
      res.status(404).json({ error: 'E-book not found.' });
      return;
    }
    const updated = { ...existing, ...parsed.data, updatedAt: new Date().toISOString() };
    state.ebooks[existing.id] = updated;
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_EBOOKS);
    res.json({ ebook: updated });
  });

  app.delete('/api/admin/ebooks/:ebookId', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    if (!state.ebooks[req.params.ebookId]) {
      res.status(404).json({ error: 'E-book not found.' });
      return;
    }
    delete state.ebooks[req.params.ebookId];
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_EBOOKS);
    res.json({ deleted: true });
  });

  // -------------------------------------------------------------------------
  // CLIENT WORK SHOWCASE (Portfolio of Admin-Posted Client Projects)
  // -------------------------------------------------------------------------
  app.get('/api/work/showcase', optionalAuth, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    const items = Object.values(state.showcase)
      .filter((s) => s.isPublished || req.user?.isAdmin)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({
        ...s,
        streamUrl: s.fileId
          ? mintStreamPayload(req, s.fileId, { allowDownload: false, protectedView: true })?.url || null
          : null,
        mimeType: s.fileId ? loadMetaState().objects[s.fileId]?.mimeType || null : null,
      }));
    res.json({ items });
  });

  app.post('/api/admin/work/showcase', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const parsed = showcaseBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid portfolio item.' });
      return;
    }
    const state = loadPlatformState();
    const id = createStableId('shw');
    const now = new Date().toISOString();
    const record = {
      id,
      ...parsed.data,
      fileId: parsed.data.fileId || undefined,
      createdBy: req.user!.email,
      createdAt: now,
      updatedAt: now,
    };
    state.showcase[id] = record;
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_SHOWCASE);
    res.status(201).json({ item: record });
  });

  app.delete('/api/admin/work/showcase/:id', requireAuth, requireAdmin, (req: AuthedRequest, res: Response) => {
    const state = loadPlatformState();
    if (!state.showcase[req.params.id]) {
      res.status(404).json({ error: 'Showcase item not found.' });
      return;
    }
    delete state.showcase[req.params.id];
    savePlatformState(state);
    deleteFileCache(CACHE_KEY_SHOWCASE);
    res.json({ deleted: true });
  });
}
