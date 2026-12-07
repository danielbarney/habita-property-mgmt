import { getAppCheck, type VerifyAppCheckTokenResponse } from 'firebase-admin/app-check';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://habita-property-mgmt.web.app',
  'https://habita-property-mgmt.firebaseapp.com',
];

const EMULATOR_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

function isFunctionsEmulator(): boolean {
  return process.env.FUNCTIONS_EMULATOR === 'true';
}

export class HttpAuthError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function getAllowedOrigins(): Set<string> {
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...(isFunctionsEmulator() ? EMULATOR_ALLOWED_ORIGINS : []),
    ...configured,
  ]);
}

/**
 * Applies strict origin allowlist CORS headers (never wildcard `*` on authenticated routes).
 * Returns `true` when the request was an OPTIONS preflight that has already been answered.
 */
export function applyStrictCors(req: Request, res: Response): boolean {
  const origin = req.header('Origin') || '';
  const allowedOrigins = getAllowedOrigins();

  res.setHeader('Vary', 'Origin');

  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Firebase-AppCheck'
    );
    res.setHeader('Access-Control-Max-Age', '3600');
  }

  if (req.method === 'OPTIONS') {
    if (origin && !allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'Origin not allowed' });
      return true;
    }
    res.status(204).send('');
    return true;
  }

  if (origin && !allowedOrigins.has(origin)) {
    throw new HttpAuthError(403, 'Origin not allowed');
  }

  return false;
}

/**
 * Verifies the `X-Firebase-AppCheck` header on custom HTTP Cloud Functions (`onRequest`).
 * Set `consume: true` for replay-protected endpoints (requires Firebase App Check Token Verifier IAM role).
 */
export async function verifyAppCheckHeader(
  req: Request,
  options: { consume?: boolean } = {}
): Promise<VerifyAppCheckTokenResponse> {
  const token = req.header('X-Firebase-AppCheck')?.trim();
  if (!token) {
    // Match `onCall({ enforceAppCheck: true })` behavior inside the local Functions emulator.
    if (isFunctionsEmulator()) {
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        appId: 'emulator',
        token: {
          iss: 'emulator',
          sub: 'emulator',
          aud: [],
          exp: nowSec + 3600,
          iat: nowSec,
          app_id: 'emulator',
        },
      };
    }
    throw new HttpAuthError(401, 'Missing App Check token');
  }

  try {
    const verification = await getAppCheck().verifyToken(
      token,
      options.consume ? { consume: true } : undefined
    );

    if (options.consume && verification.alreadyConsumed) {
      throw new HttpAuthError(401, 'App Check token already consumed');
    }

    return verification;
  } catch (err) {
    if (err instanceof HttpAuthError) {
      throw err;
    }
    throw new HttpAuthError(401, 'Invalid App Check token');
  }
}

/**
 * Verifies the Firebase Auth Bearer ID token and requires a verified email address.
 */
export async function verifyBearerIdToken(req: Request): Promise<DecodedIdToken> {
  const authHeader = req.header('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new HttpAuthError(401, 'Missing Authorization bearer token');
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    throw new HttpAuthError(401, 'Empty Authorization bearer token');
  }

  try {
    const decoded = await getAuth().verifyIdToken(idToken, true);
    if (!decoded.email_verified) {
      throw new HttpAuthError(403, 'Verified email required');
    }
    return decoded;
  } catch (err) {
    if (err instanceof HttpAuthError) {
      throw err;
    }
    throw new HttpAuthError(401, 'Invalid or revoked ID token');
  }
}
