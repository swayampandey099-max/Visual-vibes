import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_ROOT, ensureStorageDirs } from './storageStore.ts';

/**
 * Atomic JSON persistence store for Marketplace & Work With Us entities.
 * Mirrors the exact relational schema defined in
 * supabase/migrations/0002_marketplace_and_services.sql so preview deployments
 * work end-to-end immediately with zero fake/seed data.
 */

export type ProductAccessType = 'free' | 'premium';
export type PurchaseStatus = 'pending' | 'paid' | 'test_sandbox' | 'failed' | 'refunded' | 'revoked';
export type ProjectStatus =
  | 'NEW'
  | 'REVIEWING'
  | 'QUOTATION_SENT'
  | 'APPROVED'
  | 'IN_PROGRESS'
  | 'REVIEW'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export const ALLOWED_PROJECT_STATUSES: ProjectStatus[] = [
  'NEW',
  'REVIEWING',
  'QUOTATION_SENT',
  'APPROVED',
  'IN_PROGRESS',
  'REVIEW',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
];

export const VALID_STATUS_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  NEW: ['REVIEWING', 'QUOTATION_SENT', 'REJECTED', 'CANCELLED'],
  REVIEWING: ['QUOTATION_SENT', 'APPROVED', 'REJECTED', 'CANCELLED'],
  QUOTATION_SENT: ['APPROVED', 'REVIEWING', 'REJECTED', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['REVIEW', 'CANCELLED'],
  REVIEW: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  REJECTED: ['REVIEWING'],
  CANCELLED: ['REVIEWING'],
};

export interface ProductRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  mediaKind: 'image' | 'video' | 'audio' | 'animation' | 'document';
  accessType: ProductAccessType;
  priceMinor: number;
  currency: string;
  deliveryFileId?: string;
  previewFileId?: string;
  tags: string[];
  isPublished: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseRecord {
  id: string;
  userId: string;
  userEmail: string;
  productId: string;
  productTitle: string;
  amountMinor: number;
  currency: string;
  status: PurchaseStatus;
  provider: string;
  providerSessionId: string;
  isTestEntitlement: boolean;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EntitlementRecord {
  id: string;
  userId: string;
  productId: string;
  purchaseId?: string;
  grantedVia: 'purchase' | 'free_claim' | 'admin_grant' | 'sandbox_test';
  isTestEntitlement: boolean;
  revokedAt?: string;
  createdAt: string;
}

export interface ServiceRecord {
  id: string;
  slug: string;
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
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceInquiryRecord {
  id: string;
  clientUserId: string | null;
  serviceId: string | null;
  serviceTitle: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  companyName: string;
  projectTitle: string;
  description: string;
  budgetRange: string;
  expectedDeadline: string;
  status: ProjectStatus;
  /** Strictly admin-only — NEVER return to clients. */
  internalNotes: string;
  convertedProjectId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectAssignmentRecord {
  assigneeUid: string;
  assigneeEmail: string;
  roleLabel: string;
  assignedAt: string;
}

export interface ProjectMessageRecord {
  id: string;
  projectId: string;
  senderId: string;
  senderLabel: string;
  body: string;
  /** Strictly admin-only when true — NEVER return to clients. */
  isInternal: boolean;
  createdAt: string;
}

export interface ProjectQuoteRecord {
  id: string;
  projectId: string;
  amountMinor: number;
  currency: string;
  scopeSummary: string;
  validUntil: string;
  status: 'sent' | 'accepted' | 'declined';
  createdBy: string;
  createdAt: string;
}

export interface ProjectStatusHistoryRecord {
  id: string;
  projectId: string;
  fromStatus: ProjectStatus | null;
  toStatus: ProjectStatus;
  note: string;
  changedBy: string;
  createdAt: string;
}

export interface ClientProjectRecord {
  id: string;
  inquiryId: string | null;
  clientUserId: string | null;
  clientName: string;
  clientEmail: string;
  serviceId: string | null;
  serviceTitle: string;
  title: string;
  description: string;
  status: ProjectStatus;
  budgetRange: string;
  expectedDeadline: string;
  /** Strictly admin-only — NEVER return to clients. */
  internalNotes: string;
  assignments: ProjectAssignmentRecord[];
  quotes: ProjectQuoteRecord[];
  messages: ProjectMessageRecord[];
  statusHistory: ProjectStatusHistoryRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface StoryRecord {
  id: string;
  title: string;
  caption: string;
  mediaKind: 'image' | 'video' | 'text';
  fileId?: string;
  bgStyle: string;
  tags: string[];
  likedBy: string[];
  viewCount: number;
  isPublished: boolean;
  createdBy: string;
  createdAt: string;
  expiresAt?: string;
}

export interface EbookRecord {
  id: string;
  slug: string;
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
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientWorkShowcaseRecord {
  id: string;
  title: string;
  clientLabel: string;
  category: string;
  summary: string;
  mediaKind: 'image' | 'video' | 'audio' | 'document';
  fileId?: string;
  tags: string[];
  isPublished: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformState {
  version: number;
  products: Record<string, ProductRecord>;
  purchases: Record<string, PurchaseRecord>;
  entitlements: Record<string, EntitlementRecord>;
  services: Record<string, ServiceRecord>;
  inquiries: Record<string, ServiceInquiryRecord>;
  projects: Record<string, ClientProjectRecord>;
  stories: Record<string, StoryRecord>;
  ebooks: Record<string, EbookRecord>;
  showcase: Record<string, ClientWorkShowcaseRecord>;
  mediaViews: Record<string, number>;
}

const PLATFORM_PATH = path.resolve(STORAGE_ROOT, 'platform.json');

function createEmptyPlatformState(): PlatformState {
  return {
    version: 1,
    products: {},
    purchases: {},
    entitlements: {},
    services: {},
    inquiries: {},
    projects: {},
    stories: {},
    ebooks: {},
    showcase: {},
    mediaViews: {},
  };
}

let cachedPlatformState: PlatformState | null = null;
let cachedPlatformMtimeMs = -1;

export function loadPlatformState(): PlatformState {
  ensureStorageDirs();
  if (!fs.existsSync(PLATFORM_PATH)) {
    cachedPlatformState = createEmptyPlatformState();
    cachedPlatformMtimeMs = 0;
    return cachedPlatformState;
  }
  try {
    const stat = fs.statSync(PLATFORM_PATH);
    if (cachedPlatformState && stat.mtimeMs === cachedPlatformMtimeMs) {
      return cachedPlatformState;
    }
    const raw = fs.readFileSync(PLATFORM_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PlatformState>;
    cachedPlatformState = {
      version: 1,
      products: parsed.products || {},
      purchases: parsed.purchases || {},
      entitlements: parsed.entitlements || {},
      services: parsed.services || {},
      inquiries: parsed.inquiries || {},
      projects: parsed.projects || {},
      stories: parsed.stories || {},
      ebooks: parsed.ebooks || {},
      showcase: parsed.showcase || {},
      mediaViews: parsed.mediaViews || {},
    };
    cachedPlatformMtimeMs = stat.mtimeMs;
    return cachedPlatformState;
  } catch {
    return cachedPlatformState || createEmptyPlatformState();
  }
}

export function savePlatformState(state: PlatformState): void {
  ensureStorageDirs();
  const tmpPath = `${PLATFORM_PATH}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, PLATFORM_PATH);
  cachedPlatformState = state;
  try {
    cachedPlatformMtimeMs = fs.statSync(PLATFORM_PATH).mtimeMs;
  } catch {
    cachedPlatformMtimeMs = Date.now();
  }
}

/** Safe slug helper avoiding special characters. */
export function toSafeSlug(value: string): string {
  const base = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base.length >= 3 ? base : `item-${Date.now().toString(36)}`;
}

/** Strips admin-only internalNotes from an inquiry before returning to a client. */
export function toClientSafeInquiry(inq: ServiceInquiryRecord) {
  const { internalNotes: _internalNotes, ...safe } = inq;
  void _internalNotes;
  return safe;
}

/** Strips admin-only internalNotes & internal messages from a project before returning to a client/assignee. */
export function toClientSafeProject(proj: ClientProjectRecord) {
  const { internalNotes: _internalNotes, messages, ...rest } = proj;
  void _internalNotes;
  return {
    ...rest,
    messages: (messages || []).filter((m) => !m.isInternal),
  };
}

/** Strips private deliveryFileId from product listings for unentitled callers. */
export function toPublicProduct(
  prod: ProductRecord,
  options: { hasEntitlement: boolean; isAdmin: boolean }
) {
  const { deliveryFileId, ...rest } = prod;
  return {
    ...rest,
    hasDeliveryAsset: Boolean(deliveryFileId),
    deliveryFileId: options.isAdmin ? deliveryFileId : undefined,
    hasEntitlement: options.hasEntitlement || options.isAdmin || prod.accessType === 'free',
  };
}

export function hasActiveEntitlement(
  state: PlatformState,
  userId: string,
  productId: string
): EntitlementRecord | null {
  for (const ent of Object.values(state.entitlements)) {
    if (ent.userId === userId && ent.productId === productId && !ent.revokedAt) {
      return ent;
    }
  }
  return null;
}
