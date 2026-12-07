import React, { useState } from 'react';
import { CheckCircle2, LogOut, Mail, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toFriendlyAuthError } from '../lib/friendlyErrors';

export const VerifyEmailView: React.FC = () => {
  const { firebaseUser, resendVerificationEmail, checkEmailVerification, signOut } = useAuth();
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCheck = async () => {
    setError(null);
    setNotice(null);
    setChecking(true);
    try {
      const verified = await checkEmailVerification();
      if (!verified) {
        setNotice(
          'Tu correo electrónico aún no está verificado. Haz clic en el enlace de tu bandeja de entrada e inténtalo de nuevo.'
        );
      }
    } catch (err: unknown) {
      setError(
        toFriendlyAuthError(err) || 'No pudimos comprobar el estado ahora mismo. Inténtalo de nuevo.'
      );
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      await resendVerificationEmail();
      setNotice('Se ha enviado un nuevo enlace de verificación a tu correo electrónico.');
    } catch (err: unknown) {
      setError(
        toFriendlyAuthError(err) || 'Espera un momento antes de solicitar otro correo.'
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-8 space-y-5">
        <div className="h-10 w-10 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center">
          <Mail className="h-5 w-5" />
        </div>

        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Verifica tu correo electrónico
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Enviamos un enlace de confirmación a{' '}
            <span className="font-medium text-slate-900">{firebaseUser?.email}</span>. Abre ese
            correo para confirmar tu cuenta antes de acceder a tus propiedades.
          </p>
        </div>

        {notice && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={handleCheck}
            disabled={checking}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{checking ? 'Verificando...' : 'Ya verifiqué mi correo'}</span>
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{resending ? 'Enviando...' : 'Reenviar correo'}</span>
            </button>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
