import type { NextFunction, Request, Response } from 'express';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { BOOTSTRAP_ADMIN_EMAILS, isAdminEmail } from '../src/shared/mediaConfig.ts';

/**
 * AUTHENTICATION LAYER ONLY.
 * Strictly verifies caller identity (who you are) via Firebase ID tokens.
 * Does NOT make file-sharing, object-storage, or Firestore data-permission decisions.
 */
const adminEnv = process.env.ADMIN_EMAIL || process.env.ADMIN_EMAILS || BOOTSTRAP_ADMIN_EMAILS.join(',');
const ADMIN_EMAILS = adminEnv.toLowerCase().split(',').map((s) => s.trim());

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

export interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export interface AuthedRequest extends Request {
  user?: VerifiedUser;
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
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
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

export function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}
