import { auth } from './firebase';
import { cachedFetch, invalidateClientCache } from './clientCache';
import type {
  ClientProjectItem,
  ClientWorkShowcaseItem,
  CreativeServiceItem,
  EbookItem,
  MarketplaceProductItem,
  MarketplacePurchaseItem,
  PaymentProviderStatusInfo,
  ProjectStatus,
  ServerMediaObjectItem,
  ServiceInquiryItem,
  StoryItem,
} from '../types/models';

async function getOptionalHeaders(extra?: Record<string, string>): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) return { ...extra };
  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}`, ...extra };
  } catch {
    return { ...extra };
  }
}

async function getRequiredHeaders(extra?: Record<string, string>): Promise<HeadersInit> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}`, ...extra };
}

async function parseJson<T>(res: Response, fallback: string): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(fallback);
    }
  }
  if (!res.ok) {
    const err =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : fallback;
    throw new Error(err);
  }
  return (data ?? {}) as T;
}

export function formatMoney(amountMinor: number, currency = 'INR'): string {
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: major % 1 === 0 ? 0 : 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

// ---------------------------------------------------------------------------
// Admin Media Library Picker
// ---------------------------------------------------------------------------
export async function adminFetchMediaObjects(): Promise<ServerMediaObjectItem[]> {
  const res = await fetch('/api/admin/media-objects', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: ServerMediaObjectItem[] }>(res, 'Could not load media library.');
  return data.items || [];
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------
export async function fetchStories(forceFresh = false): Promise<StoryItem[]> {
  return cachedFetch(
    'stories:list',
    async () => {
      const res = await fetch('/api/stories', {
        headers: await getOptionalHeaders(),
      });
      const data = await parseJson<{ items: StoryItem[] }>(res, 'Could not load stories.');
      return data.items || [];
    },
    20_000,
    forceFresh
  );
}

export async function toggleStoryLike(storyId: string): Promise<{ isLiked: boolean; likesCount: number }> {
  const res = await fetch(`/api/stories/${encodeURIComponent(storyId)}/like`, {
    method: 'POST',
    headers: await getRequiredHeaders(),
  });
  invalidateClientCache('stories:');
  return parseJson(res, 'Could not update like.');
}

export async function recordStoryView(storyId: string): Promise<void> {
  await fetch(`/api/stories/${encodeURIComponent(storyId)}/view`, { method: 'POST' }).catch(() => undefined);
}

export async function adminCreateStory(payload: {
  title: string;
  caption: string;
  mediaKind: 'image' | 'video' | 'text';
  fileId?: string;
  bgStyle: string;
  tags: string[];
  isPublished: boolean;
  expiresHours: number;
}): Promise<void> {
  const res = await fetch('/api/admin/stories', {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  await parseJson(res, 'Could not publish story.');
  invalidateClientCache('stories:');
}

export async function adminDeleteStory(storyId: string): Promise<void> {
  const res = await fetch(`/api/admin/stories/${encodeURIComponent(storyId)}`, {
    method: 'DELETE',
    headers: await getRequiredHeaders(),
  });
  await parseJson(res, 'Could not delete story.');
  invalidateClientCache('stories:');
}

// ---------------------------------------------------------------------------
// E-Books (Paid Digital Bookstore & Reader)
// ---------------------------------------------------------------------------
export async function fetchEbooks(params?: { q?: string; category?: string }): Promise<EbookItem[]> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set('q', params.q);
  if (params?.category && params.category !== 'all') sp.set('category', params.category);
  const key = `ebooks:${sp.toString() || 'all'}`;
  return cachedFetch(
    key,
    async () => {
      const res = await fetch(`/api/ebooks?${sp.toString()}`, {
        headers: await getOptionalHeaders(),
      });
      const data = await parseJson<{ items: EbookItem[] }>(res, 'Could not load e-books.');
      return data.items || [];
    },
    30_000
  );
}

export async function checkoutEbook(ebookId: string): Promise<{ isTestMode?: boolean; message: string }> {
  const res = await fetch(`/api/ebooks/${encodeURIComponent(ebookId)}/checkout`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({}),
  });
  const result = await parseJson<{ isTestMode?: boolean; message: string }>(res, 'Checkout could not be completed.');
  invalidateClientCache('ebooks:');
  return result;
}

export async function requestEbookReadUrl(
  ebookId: string,
  download = false
): Promise<{ url: string; mimeType: string; originalName: string; isTestEntitlement?: boolean }> {
  const res = await fetch(`/api/ebooks/${encodeURIComponent(ebookId)}/read-url`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ download }),
  });
  return parseJson(res, 'Unlock this e-book to read the full edition.');
}

export async function adminCreateEbook(payload: {
  title: string;
  author: string;
  description: string;
  excerpt: string;
  category: string;
  priceMinor: number;
  currency: string;
  pageCount: number | null;
  coverFileId?: string;
  bookFileId?: string;
  tags: string[];
  isPublished: boolean;
}): Promise<void> {
  const res = await fetch('/api/admin/ebooks', {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  await parseJson(res, 'Could not publish e-book.');
  invalidateClientCache('ebooks:');
}

export async function adminDeleteEbook(ebookId: string): Promise<void> {
  const res = await fetch(`/api/admin/ebooks/${encodeURIComponent(ebookId)}`, {
    method: 'DELETE',
    headers: await getRequiredHeaders(),
  });
  await parseJson(res, 'Could not delete e-book.');
  invalidateClientCache('ebooks:');
}

// ---------------------------------------------------------------------------
// Client Work Showcase (Portfolio)
// ---------------------------------------------------------------------------
export async function fetchShowcaseItems(): Promise<ClientWorkShowcaseItem[]> {
  return cachedFetch(
    'showcase:list',
    async () => {
      const res = await fetch('/api/work/showcase', {
        headers: await getOptionalHeaders(),
      });
      const data = await parseJson<{ items: ClientWorkShowcaseItem[] }>(res, 'Could not load client work.');
      return data.items || [];
    },
    45_000
  );
}

export async function adminCreateShowcaseItem(payload: {
  title: string;
  clientLabel: string;
  category: string;
  summary: string;
  mediaKind: 'image' | 'video' | 'audio' | 'document';
  fileId?: string;
  tags: string[];
  isPublished: boolean;
}): Promise<void> {
  const res = await fetch('/api/admin/work/showcase', {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  await parseJson(res, 'Could not add portfolio item.');
  invalidateClientCache('showcase:');
}

export async function adminDeleteShowcaseItem(id: string): Promise<void> {
  const res = await fetch(`/api/admin/work/showcase/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: await getRequiredHeaders(),
  });
  await parseJson(res, 'Could not remove portfolio item.');
  invalidateClientCache('showcase:');
}

// ---------------------------------------------------------------------------
// Checkout Mode Status
// ---------------------------------------------------------------------------
export async function fetchProviderStatus(): Promise<{
  payment: PaymentProviderStatusInfo;
}> {
  return cachedFetch(
    'provider:status',
    async () => {
      const res = await fetch('/api/marketplace/provider-status');
      return parseJson(res, 'Unable to load store status.');
    },
    120_000
  );
}

// ---------------------------------------------------------------------------
// Marketplace (Public + Authenticated)
// ---------------------------------------------------------------------------
export async function fetchMarketplaceProducts(params?: {
  q?: string;
  category?: string;
  accessType?: 'all' | 'free' | 'premium';
  cursor?: string;
  limit?: number;
}): Promise<{ items: MarketplaceProductItem[]; total: number; nextCursor: string | null }> {
  const sp = new URLSearchParams();
  if (params?.q) sp.set('q', params.q);
  if (params?.category && params.category !== 'all') sp.set('category', params.category);
  if (params?.accessType && params.accessType !== 'all') sp.set('accessType', params.accessType);
  if (params?.cursor) sp.set('cursor', params.cursor);
  if (params?.limit) sp.set('limit', String(params.limit));
  const qs = sp.toString();
  const canCache = !params?.cursor && !params?.q;
  const fetcher = async () => {
    const res = await fetch(`/api/marketplace/products?${qs}`, {
      headers: await getOptionalHeaders(),
    });
    return parseJson<{ items: MarketplaceProductItem[]; total: number; nextCursor: string | null }>(
      res,
      'Could not load items.'
    );
  };
  return canCache ? cachedFetch(`products:${qs || 'all'}`, fetcher, 35_000) : fetcher();
}

export async function checkoutMarketplaceProduct(
  productId: string,
  mode: 'live' | 'sandbox_test' = 'sandbox_test'
): Promise<{
  alreadyOwned?: boolean;
  isTestMode?: boolean;
  message: string;
  purchase?: MarketplacePurchaseItem;
}> {
  const res = await fetch(`/api/marketplace/products/${encodeURIComponent(productId)}/checkout`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ mode }),
  });
  return parseJson(res, 'Checkout could not be completed.');
}

export async function requestProductSignedUrl(
  productId: string,
  download = false
): Promise<{ url: string; expiresAt: string; mimeType: string; sizeBytes: number; isTestEntitlement?: boolean }> {
  const res = await fetch(`/api/marketplace/products/${encodeURIComponent(productId)}/signed-url`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ download }),
  });
  return parseJson(res, 'This item is locked.');
}

export async function fetchMyPurchases(): Promise<MarketplacePurchaseItem[]> {
  const res = await fetch('/api/marketplace/purchases', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: MarketplacePurchaseItem[] }>(res, 'Could not load purchases.');
  return data.items || [];
}

// ---------------------------------------------------------------------------
// Admin Marketplace CRUD
// ---------------------------------------------------------------------------
export async function adminFetchProducts(): Promise<MarketplaceProductItem[]> {
  const res = await fetch('/api/admin/marketplace/products', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: MarketplaceProductItem[] }>(res, 'Could not load products.');
  return data.items || [];
}

export async function adminCreateProduct(payload: {
  title: string;
  description: string;
  category: string;
  mediaKind: MarketplaceProductItem['mediaKind'];
  accessType: MarketplaceProductItem['accessType'];
  priceMinor: number;
  currency: string;
  deliveryFileId?: string;
  previewFileId?: string;
  tags: string[];
  isPublished: boolean;
}): Promise<MarketplaceProductItem> {
  const res = await fetch('/api/admin/marketplace/products', {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ product: MarketplaceProductItem }>(res, 'Could not create product.');
  invalidateClientCache('products:');
  return data.product;
}

export async function adminUpdateProduct(
  productId: string,
  payload: Partial<MarketplaceProductItem>
): Promise<MarketplaceProductItem> {
  const res = await fetch(`/api/admin/marketplace/products/${encodeURIComponent(productId)}`, {
    method: 'PUT',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ product: MarketplaceProductItem }>(res, 'Could not update product.');
  invalidateClientCache('products:');
  return data.product;
}

export async function adminDeleteProduct(productId: string): Promise<void> {
  const res = await fetch(`/api/admin/marketplace/products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
    headers: await getRequiredHeaders(),
  });
  await parseJson(res, 'Could not delete product.');
  invalidateClientCache('products:');
}

export async function adminFetchPurchases(): Promise<MarketplacePurchaseItem[]> {
  const res = await fetch('/api/admin/marketplace/purchases', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: MarketplacePurchaseItem[] }>(res, 'Could not load orders.');
  return data.items || [];
}

export async function adminUpdatePurchaseStatus(
  purchaseId: string,
  status: 'paid' | 'refunded' | 'revoked' | 'test_sandbox',
  note = ''
): Promise<MarketplacePurchaseItem> {
  const res = await fetch(`/api/admin/marketplace/purchases/${encodeURIComponent(purchaseId)}/status`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, note }),
  });
  const data = await parseJson<{ purchase: MarketplacePurchaseItem }>(res, 'Could not update order.');
  return data.purchase;
}

// ---------------------------------------------------------------------------
// Client Work Services & Inquiries
// ---------------------------------------------------------------------------
export async function fetchCreativeServices(): Promise<CreativeServiceItem[]> {
  return cachedFetch(
    'services:list',
    async () => {
      const res = await fetch('/api/work/services');
      const data = await parseJson<{ items: CreativeServiceItem[] }>(res, 'Could not load services.');
      return data.items || [];
    },
    60_000
  );
}

export async function submitServiceInquiry(payload: {
  serviceId?: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  companyName?: string;
  projectTitle: string;
  description: string;
  budgetRange?: string;
  expectedDeadline?: string;
}): Promise<{ inquiry: ServiceInquiryItem; message: string }> {
  const res = await fetch('/api/work/inquiries', {
    method: 'POST',
    headers: await getOptionalHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Could not send request.');
}

export async function fetchMyWorkRequests(): Promise<{
  inquiries: ServiceInquiryItem[];
  projects: ClientProjectItem[];
}> {
  const res = await fetch('/api/work/my-requests', {
    headers: await getRequiredHeaders(),
  });
  return parseJson(res, 'Could not load your requests.');
}

export async function fetchAssignedProjects(): Promise<ClientProjectItem[]> {
  const res = await fetch('/api/work/assigned-projects', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ projects: ClientProjectItem[] }>(res, 'Could not load assigned projects.');
  return data.projects || [];
}

export async function sendProjectMessage(
  projectId: string,
  body: string,
  isInternal = false
): Promise<void> {
  const res = await fetch(`/api/work/projects/${encodeURIComponent(projectId)}/messages`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ body, isInternal }),
  });
  await parseJson(res, 'Could not send message.');
}

// ---------------------------------------------------------------------------
// Admin Work CRUD
// ---------------------------------------------------------------------------
export async function adminFetchServices(): Promise<CreativeServiceItem[]> {
  const res = await fetch('/api/admin/work/services', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: CreativeServiceItem[] }>(res, 'Could not load services.');
  return data.items || [];
}

export async function adminCreateService(payload: {
  title: string;
  category: string;
  shortSummary: string;
  description: string;
  deliverables: string[];
  startingPriceMinor: number | null;
  currency: string;
  turnaroundLabel: string;
  isActive: boolean;
  sortOrder: number;
}): Promise<CreativeServiceItem> {
  const res = await fetch('/api/admin/work/services', {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ service: CreativeServiceItem }>(res, 'Could not create service.');
  invalidateClientCache('services:');
  return data.service;
}

export async function adminUpdateService(
  serviceId: string,
  payload: Partial<CreativeServiceItem>
): Promise<CreativeServiceItem> {
  const res = await fetch(`/api/admin/work/services/${encodeURIComponent(serviceId)}`, {
    method: 'PUT',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await parseJson<{ service: CreativeServiceItem }>(res, 'Could not update service.');
  invalidateClientCache('services:');
  return data.service;
}

export async function adminDeleteService(serviceId: string): Promise<void> {
  const res = await fetch(`/api/admin/work/services/${encodeURIComponent(serviceId)}`, {
    method: 'DELETE',
    headers: await getRequiredHeaders(),
  });
  await parseJson(res, 'Could not delete service.');
  invalidateClientCache('services:');
}

export async function adminFetchInquiries(status?: string, q?: string): Promise<ServiceInquiryItem[]> {
  const sp = new URLSearchParams();
  if (status && status !== 'ALL') sp.set('status', status);
  if (q) sp.set('q', q);
  const res = await fetch(`/api/admin/work/inquiries?${sp.toString()}`, {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: ServiceInquiryItem[] }>(res, 'Could not load inquiries.');
  return data.items || [];
}

export async function adminUpdateInquiryStatus(
  inquiryId: string,
  status: ProjectStatus,
  internalNotes?: string
): Promise<void> {
  const res = await fetch(`/api/admin/work/inquiries/${encodeURIComponent(inquiryId)}/status`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, internalNotes }),
  });
  await parseJson(res, 'Could not update inquiry.');
}

export async function adminConvertInquiryToProject(inquiryId: string): Promise<ClientProjectItem> {
  const res = await fetch(`/api/admin/work/inquiries/${encodeURIComponent(inquiryId)}/convert`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({}),
  });
  const data = await parseJson<{ project: ClientProjectItem }>(res, 'Could not convert inquiry.');
  return data.project;
}

export async function adminFetchProjects(): Promise<ClientProjectItem[]> {
  const res = await fetch('/api/admin/work/projects', {
    headers: await getRequiredHeaders(),
  });
  const data = await parseJson<{ items: ClientProjectItem[] }>(res, 'Could not load projects.');
  return data.items || [];
}

export async function adminUpdateProjectStatus(
  projectId: string,
  status: ProjectStatus,
  note = ''
): Promise<void> {
  const res = await fetch(`/api/admin/work/projects/${encodeURIComponent(projectId)}/status`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status, note }),
  });
  await parseJson(res, 'Could not update project status.');
}

export async function adminSaveProjectNotes(projectId: string, internalNotes: string): Promise<void> {
  const res = await fetch(`/api/admin/work/projects/${encodeURIComponent(projectId)}/notes`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ internalNotes }),
  });
  await parseJson(res, 'Could not save notes.');
}

export async function adminAssignProjectMember(
  projectId: string,
  payload: { assigneeUid: string; assigneeEmail: string; roleLabel: string }
): Promise<void> {
  const res = await fetch(`/api/admin/work/projects/${encodeURIComponent(projectId)}/assign`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  await parseJson(res, 'Could not assign member.');
}

export async function adminSendProjectQuote(
  projectId: string,
  payload: {
    amountMinor: number;
    currency: string;
    scopeSummary: string;
    validUntil?: string;
    advanceToQuotationSent?: boolean;
  }
): Promise<void> {
  const res = await fetch(`/api/admin/work/projects/${encodeURIComponent(projectId)}/quotes`, {
    method: 'POST',
    headers: await getRequiredHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  await parseJson(res, 'Could not send quote.');
}
