import { httpsCallable, type HttpsCallableOptions } from 'firebase/functions';
import { auth, functions, getAppCheckTokenHeader } from '../lib/firebase';
import { toFriendlyAppError } from '../lib/friendlyErrors';

export interface VerifyPropertySessionRequest {
  propertyId: string;
}

export interface VerifyPropertySessionResponse {
  ok: boolean;
  uid: string;
  propertyId: string;
  role: 'admin' | 'staff' | 'owner' | 'tenant';
  unitNumber: string;
  appCheckVerified: boolean;
}

export interface SensitiveAuditActionRequest {
  propertyId: string;
  action: string;
  targetId?: string;
  summary: string;
}

export interface SensitiveAuditActionResponse {
  ok: boolean;
  auditId: string;
  replayProtected: boolean;
}

/**
 * Invokes a Cloud Functions v2 `onCall` endpoint with automatic App Check token attachment.
 * Pass `{ limitedUseAppCheckTokens: true }` for endpoints with `consumeAppCheckToken: true`.
 */
export async function callProtectedFunction<TReq, TRes>(
  functionName: string,
  payload: TReq,
  options?: HttpsCallableOptions
): Promise<TRes> {
  try {
    const callable = httpsCallable<TReq, TRes>(functions, functionName, options);
    const response = await callable(payload);
    return response.data;
  } catch (err) {
    throw new Error(
      toFriendlyAppError(
        err,
        'No se pudo completar la solicitud segura con el servidor. Inténtalo nuevamente.'
      )
    );
  }
}

/**
 * Calls the standard App Check–enforced `verifyPropertySession` callable function.
 */
export function verifyPropertySession(
  propertyId: string
): Promise<VerifyPropertySessionResponse> {
  return callProtectedFunction<
    VerifyPropertySessionRequest,
    VerifyPropertySessionResponse
  >('verifyPropertySession', { propertyId });
}

/**
 * Calls the replay-protected `logSensitiveAuditAction` callable function.
 * Requests a single-use App Check token (`limitedUseAppCheckTokens: true`) matching
 * `consumeAppCheckToken: true` on the backend.
 */
export function logSensitiveAuditAction(
  payload: SensitiveAuditActionRequest
): Promise<SensitiveAuditActionResponse> {
  return callProtectedFunction<
    SensitiveAuditActionRequest,
    SensitiveAuditActionResponse
  >('logSensitiveAuditAction', payload, {
    limitedUseAppCheckTokens: true,
  });
}

/**
 * Calls a custom HTTP Cloud Function (`onRequest`) protected by both
 * Firebase Auth (`Authorization: Bearer`) and App Check (`X-Firebase-AppCheck`).
 */
export async function callProtectedHttpFunction<TRes>(
  endpointUrl: string,
  init: RequestInit = {}
): Promise<TRes> {
  const parsed = new URL(endpointUrl);
  if (parsed.protocol !== 'https:' && !(import.meta.env.DEV && parsed.protocol === 'http:')) {
    throw new Error('URL de función no permitida.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Debes iniciar sesión para realizar esta operación.');
  }

  const [idToken, appCheckHeader] = await Promise.all([
    currentUser.getIdToken(),
    getAppCheckTokenHeader(),
  ]);

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${idToken}`);
  headers.set('Content-Type', 'application/json');
  for (const [key, value] of Object.entries(appCheckHeader)) {
    headers.set(key, value);
  }

  const response = await fetch(parsed.toString(), {
    ...init,
    headers,
  });

  if (!response.ok) {
    let serverMsg = '';
    try {
      const errBody = (await response.json()) as { error?: string };
      serverMsg = errBody.error || '';
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(
      toFriendlyAppError(
        serverMsg || `HTTP ${response.status}`,
        'No se pudo completar la solicitud protegida.'
      )
    );
  }

  return (await response.json()) as TRes;
}
