import { FirebaseError } from 'firebase/app';

const APP_CHECK_ERROR_SIGNATURES = [
  'appcheck/',
  'app-check',
  'app check',
  'recaptcha',
  'captcha-check-failed',
  'invalid-app-credential',
  'missing-recaptcha-token',
  'invalid-recaptcha-token',
];

export function isAppCheckError(err: unknown): boolean {
  const code = err instanceof FirebaseError ? err.code.toLowerCase() : '';
  const message =
    err instanceof Error
      ? err.message.toLowerCase()
      : typeof err === 'string'
        ? err.toLowerCase()
        : '';

  return APP_CHECK_ERROR_SIGNATURES.some(
    (sig) => code.includes(sig) || message.includes(sig)
  );
}

export function toFriendlyAuthError(err: unknown): string | null {
  const code = err instanceof FirebaseError ? err.code : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return null;
  }

  if (isAppCheckError(err)) {
    return 'No pudimos verificar la seguridad de tu navegador (reCAPTCHA). Desactiva temporalmente bloqueadores de anuncios o recarga la página e inténtalo de nuevo.';
  }

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo electrónico o contraseña incorrectos. Verifica tus datos e inténtalo de nuevo.';
    case 'auth/invalid-email':
      return 'Ingresa una dirección de correo electrónico válida.';
    case 'auth/email-already-in-use':
      return 'Ya existe una cuenta con este correo. Intenta iniciar sesión.';
    case 'auth/weak-password':
      return 'Elige una contraseña más segura con al menos 6 caracteres.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
    case 'auth/popup-blocked':
      return 'Tu navegador bloqueó la ventana de inicio de sesión. Permite las ventanas emergentes o inicia sesión con correo y contraseña.';
    case 'auth/network-request-failed':
      return 'No se pudo conectar en este momento. Verifica tu conexión a internet e inténtalo de nuevo.';
    case 'auth/user-disabled':
      return 'Esta cuenta ha sido deshabilitada. Comunícate con el administrador de tu propiedad.';
    default:
      return 'No pudimos completar el inicio de sesión en este momento. Inténtalo de nuevo o usa otro método.';
  }
}

export function toFriendlyAppError(
  err: unknown,
  fallback = 'Ocurrió un error inesperado. Por favor, inténtalo de nuevo.'
): string {
  if (isAppCheckError(err)) {
    return 'No pudimos verificar tu navegador para proteger tu cuenta. Si usas un bloqueador de anuncios o modo estricto de privacidad, permítenos cargar la verificación y recarga la página.';
  }

  const code = err instanceof FirebaseError ? err.code.toLowerCase() : '';
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lower = raw.toLowerCase();

  if (code === 'functions/unauthenticated') {
    return 'Tu sesión o la verificación de seguridad expiró. Recarga la página e inicia sesión nuevamente.';
  }
  if (code === 'functions/permission-denied') {
    return 'No tienes permiso para realizar esta acción en la propiedad actual.';
  }
  if (code === 'functions/failed-precondition') {
    return 'No se cumplieron los requisitos de seguridad para completar esta solicitud. Recarga la página e inténtalo de nuevo.';
  }
  if (lower.includes('client is offline') || lower.includes('network')) {
    return 'Tenemos problemas para conectar con tu espacio de trabajo. Verifica tu conexión e inténtalo de nuevo.';
  }
  if (lower.includes('storage/unauthorized') || lower.includes('permission') || lower.includes('insufficient')) {
    return 'No tienes permiso para realizar esta acción en la propiedad actual.';
  }
  if (lower.includes('storage/retry-limit-exceeded') || lower.includes('storage/canceled')) {
    return 'No se pudo completar la carga del archivo. Intenta subirlo nuevamente.';
  }
  if (lower.includes('quota')) {
    return 'Se alcanzó temporalmente la capacidad del servicio. Inténtalo más tarde.';
  }

  // Never leak raw Firebase/Firestore/JSON strings into the user interface
  if (
    !raw ||
    raw.startsWith('{') ||
    lower.includes('firebase') ||
    lower.includes('firestore') ||
    lower.includes('storage/') ||
    lower.includes('auth/') ||
    lower.includes('functions/')
  ) {
    return fallback;
  }

  return raw;
}
