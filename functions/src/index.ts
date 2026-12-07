import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import {
  applyStrictCors,
  HttpAuthError,
  verifyAppCheckHeader,
  verifyBearerIdToken,
} from './middleware/appCheck.js';

if (getApps().length === 0) {
  initializeApp();
}

setGlobalOptions({
  region: 'us-central1',
  maxInstances: 10,
});

const db = getFirestore();

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const ACTION_PATTERN = /^[a-z0-9_.:-]{2,64}$/i;

function assertDocId(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !DOC_ID_PATTERN.test(value.trim())) {
    throw new HttpsError('invalid-argument', `Invalid ${fieldName}.`);
  }
  return value.trim();
}

function assertVerifiedAuth(auth: { uid: string; token: Record<string, unknown> } | undefined) {
  if (!auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  if (auth.token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Verified email address required.');
  }
  return auth;
}

/**
 * Standard App Check–enforced callable (`enforceAppCheck: true`).
 * Verifies both client attestation (App Check) and caller membership inside a property.
 */
export const verifyPropertySession = onCall(
  {
    enforceAppCheck: true,
  },
  async (request) => {
    const auth = assertVerifiedAuth(request.auth);
    const propertyId = assertDocId(request.data?.propertyId, 'propertyId');

    const memberSnap = await db
      .collection('properties')
      .doc(propertyId)
      .collection('members')
      .doc(auth.uid)
      .get();

    if (!memberSnap.exists) {
      throw new HttpsError('permission-denied', 'Not a member of this property.');
    }

    const memberData = memberSnap.data() || {};
    if (memberData.status !== 'active') {
      throw new HttpsError('permission-denied', 'Property membership is not active.');
    }

    const role = String(memberData.role || 'tenant');
    const unitNumber = String(memberData.unitNumber || '');

    return {
      ok: true,
      uid: auth.uid,
      propertyId,
      role,
      unitNumber,
      appCheckVerified: Boolean(request.app?.appId),
    };
  }
);

/**
 * Replay-protected callable (`enforceAppCheck: true` + `consumeAppCheckToken: true`).
 * Requires the client to invoke with `{ limitedUseAppCheckTokens: true }` and the runtime
 * service account to hold the "Firebase App Check Token Verifier" IAM role.
 *
 * Restricted to active `admin` or `staff` members of the target property.
 */
export const logSensitiveAuditAction = onCall(
  {
    enforceAppCheck: true,
    consumeAppCheckToken: true,
  },
  async (request) => {
    const auth = assertVerifiedAuth(request.auth);
    const propertyId = assertDocId(request.data?.propertyId, 'propertyId');

    const rawAction = typeof request.data?.action === 'string' ? request.data.action.trim() : '';
    if (!ACTION_PATTERN.test(rawAction)) {
      throw new HttpsError('invalid-argument', 'Invalid audit action identifier.');
    }

    const rawSummary =
      typeof request.data?.summary === 'string' ? request.data.summary.trim() : '';
    if (!rawSummary || rawSummary.length > 500) {
      throw new HttpsError(
        'invalid-argument',
        'Audit summary is required and must be 500 characters or fewer.'
      );
    }

    const rawTargetId =
      typeof request.data?.targetId === 'string' ? request.data.targetId.trim() : '';
    if (rawTargetId && !DOC_ID_PATTERN.test(rawTargetId)) {
      throw new HttpsError('invalid-argument', 'Invalid targetId format.');
    }

    const memberSnap = await db
      .collection('properties')
      .doc(propertyId)
      .collection('members')
      .doc(auth.uid)
      .get();

    const memberData = memberSnap.data();
    const role = memberData?.role;
    if (!memberSnap.exists || memberData?.status !== 'active' || (role !== 'admin' && role !== 'staff')) {
      throw new HttpsError(
        'permission-denied',
        'Only active property administrators or staff can record audit actions.'
      );
    }

    const auditRef = await db
      .collection('properties')
      .doc(propertyId)
      .collection('auditLogs')
      .add({
        actorUid: auth.uid,
        actorRole: role,
        action: rawAction,
        targetId: rawTargetId || null,
        summary: rawSummary,
        appCheckAppId: request.app?.appId || null,
        createdAt: FieldValue.serverTimestamp(),
      });

    logger.info('Recorded replay-protected audit event', {
      propertyId,
      auditId: auditRef.id,
      actorUid: auth.uid,
      action: rawAction,
    });

    return {
      ok: true,
      auditId: auditRef.id,
      replayProtected: true,
    };
  }
);

/**
 * Protected HTTP endpoint (`onRequest`) demonstrating manual App Check verification
 * via `X-Firebase-AppCheck`, Firebase Auth Bearer verification, and strict CORS allowlisting.
 */
export const protectedHealth = onRequest(async (req, res) => {
  try {
    if (applyStrictCors(req, res)) {
      return;
    }

    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const [appCheckClaims, authClaims] = await Promise.all([
      verifyAppCheckHeader(req),
      verifyBearerIdToken(req),
    ]);

    res.status(200).json({
      ok: true,
      uid: authClaims.uid,
      appCheckAppId: appCheckClaims.appId,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof HttpAuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    logger.error('Unhandled error in protectedHealth', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
