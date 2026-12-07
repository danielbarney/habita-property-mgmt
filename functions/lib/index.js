"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.protectedHealth = exports.logSensitiveAuditAction = exports.verifyPropertySession = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const logger = __importStar(require("firebase-functions/logger"));
const v2_1 = require("firebase-functions/v2");
const https_1 = require("firebase-functions/v2/https");
const appCheck_js_1 = require("./middleware/appCheck.js");
if ((0, app_1.getApps)().length === 0) {
    (0, app_1.initializeApp)();
}
(0, v2_1.setGlobalOptions)({
    region: 'us-central1',
    maxInstances: 10,
});
const db = (0, firestore_1.getFirestore)();
const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const ACTION_PATTERN = /^[a-z0-9_.:-]{2,64}$/i;
function assertDocId(value, fieldName) {
    if (typeof value !== 'string' || !DOC_ID_PATTERN.test(value.trim())) {
        throw new https_1.HttpsError('invalid-argument', `Invalid ${fieldName}.`);
    }
    return value.trim();
}
function assertVerifiedAuth(auth) {
    if (!auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Authentication required.');
    }
    if (auth.token.email_verified !== true) {
        throw new https_1.HttpsError('permission-denied', 'Verified email address required.');
    }
    return auth;
}
/**
 * Standard App Check–enforced callable (`enforceAppCheck: true`).
 * Verifies both client attestation (App Check) and caller membership inside a property.
 */
exports.verifyPropertySession = (0, https_1.onCall)({
    enforceAppCheck: true,
}, async (request) => {
    const auth = assertVerifiedAuth(request.auth);
    const propertyId = assertDocId(request.data?.propertyId, 'propertyId');
    const memberSnap = await db
        .collection('properties')
        .doc(propertyId)
        .collection('members')
        .doc(auth.uid)
        .get();
    if (!memberSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'Not a member of this property.');
    }
    const memberData = memberSnap.data() || {};
    if (memberData.status !== 'active') {
        throw new https_1.HttpsError('permission-denied', 'Property membership is not active.');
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
});
/**
 * Replay-protected callable (`enforceAppCheck: true` + `consumeAppCheckToken: true`).
 * Requires the client to invoke with `{ limitedUseAppCheckTokens: true }` and the runtime
 * service account to hold the "Firebase App Check Token Verifier" IAM role.
 *
 * Restricted to active `admin` or `staff` members of the target property.
 */
exports.logSensitiveAuditAction = (0, https_1.onCall)({
    enforceAppCheck: true,
    consumeAppCheckToken: true,
}, async (request) => {
    const auth = assertVerifiedAuth(request.auth);
    const propertyId = assertDocId(request.data?.propertyId, 'propertyId');
    const rawAction = typeof request.data?.action === 'string' ? request.data.action.trim() : '';
    if (!ACTION_PATTERN.test(rawAction)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid audit action identifier.');
    }
    const rawSummary = typeof request.data?.summary === 'string' ? request.data.summary.trim() : '';
    if (!rawSummary || rawSummary.length > 500) {
        throw new https_1.HttpsError('invalid-argument', 'Audit summary is required and must be 500 characters or fewer.');
    }
    const rawTargetId = typeof request.data?.targetId === 'string' ? request.data.targetId.trim() : '';
    if (rawTargetId && !DOC_ID_PATTERN.test(rawTargetId)) {
        throw new https_1.HttpsError('invalid-argument', 'Invalid targetId format.');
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
        throw new https_1.HttpsError('permission-denied', 'Only active property administrators or staff can record audit actions.');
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
        createdAt: firestore_1.FieldValue.serverTimestamp(),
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
});
/**
 * Protected HTTP endpoint (`onRequest`) demonstrating manual App Check verification
 * via `X-Firebase-AppCheck`, Firebase Auth Bearer verification, and strict CORS allowlisting.
 */
exports.protectedHealth = (0, https_1.onRequest)(async (req, res) => {
    try {
        if ((0, appCheck_js_1.applyStrictCors)(req, res)) {
            return;
        }
        if (req.method !== 'GET') {
            res.status(405).json({ error: 'Method not allowed' });
            return;
        }
        const [appCheckClaims, authClaims] = await Promise.all([
            (0, appCheck_js_1.verifyAppCheckHeader)(req),
            (0, appCheck_js_1.verifyBearerIdToken)(req),
        ]);
        res.status(200).json({
            ok: true,
            uid: authClaims.uid,
            appCheckAppId: appCheckClaims.appId,
            timestamp: new Date().toISOString(),
        });
    }
    catch (err) {
        if (err instanceof appCheck_js_1.HttpAuthError) {
            res.status(err.statusCode).json({ error: err.message });
            return;
        }
        logger.error('Unhandled error in protectedHealth', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});
//# sourceMappingURL=index.js.map