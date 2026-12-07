import React, { useState } from 'react';
import { Building2, ArrowRight, Lock, Mail } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toFriendlyAuthError } from '../lib/friendlyErrors';
import { FIELD_LIMITS } from '../types/models';

const AUTH_BACKDROP_IMAGE = '/src/assets/images/auth_architecture_backdrop_1796509174828.jpg';

export const AuthView: React.FC = () => {
  const { signInWithGoogle, signInWithEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await signInWithEmail(email, password);
    } catch (err: unknown) {
      setErrorMessage(toFriendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setErrorMessage(toFriendlyAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white grid grid-cols-1 lg:grid-cols-12 items-stretch">
      {/* Left Architectural Visual Panel */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 bg-slate-900 overflow-hidden flex-col justify-between p-12">
        {!imgFailed ? (
          <img
            src={AUTH_BACKDROP_IMAGE}
            alt="Patio residencial moderno de piedra travertino con listones de roble y luz natural"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-slate-950/25" />

        <div className="relative z-10 flex items-center gap-2.5 text-white">
          <div className="h-9 w-9 rounded-lg bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center">
            <Building2 className="h-5 w-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight">Habita Property</span>
        </div>

        <div className="relative z-10 max-w-xl space-y-4">
          <h1 className="text-4xl xl:text-5xl font-bold text-white leading-[1.1] tracking-tight">
            Una sola plataforma. Cada propiedad totalmente aislada.
          </h1>
          <p className="text-base text-slate-200 leading-relaxed max-w-lg">
            Administra comunidades residenciales, mantenimiento, avisos y finanzas del condominio
            con espacios dedicados y roles independientes por edificio.
          </p>
          <div className="pt-4 border-t border-white/15 grid grid-cols-3 gap-6 text-white">
            <div>
              <div className="text-xs text-slate-300">Espacios</div>
              <div className="text-sm font-semibold mt-0.5">Multipropiedad</div>
            </div>
            <div>
              <div className="text-xs text-slate-300">Control de acceso</div>
              <div className="text-sm font-semibold mt-0.5">Admin · Personal · Residente</div>
            </div>
            <div>
              <div className="text-xs text-slate-300">Aislamiento</div>
              <div className="text-sm font-semibold mt-0.5">Estricto por edificio</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <div className="w-full max-w-sm mx-auto">
          <div className="flex items-center gap-2.5 mb-8 lg:hidden">
            <div className="h-9 w-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Building2 className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900">Habita Property</span>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Inicia sesión en Habita Property
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Accede a tus propiedades, reportes de mantenimiento y portales de residentes.
          </p>

          {errorMessage && (
            <div className="mt-5 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  maxLength={FIELD_LIMITS.EMAIL_MAX}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 mb-1">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
            >
              <span>{submitting ? 'Iniciando sesión...' : 'Iniciar sesión'}</span>
              <ArrowRight className="h-4 w-4 opacity-75" />
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px bg-slate-200 flex-1" />
            <span>o</span>
            <span className="h-px bg-slate-200 flex-1" />
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={submitting}
            className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.92 2.29-1.96 2.99v2.48h3.17c1.86-1.71 2.93-4.23 2.93-7.21 0-.4-.04-.79-.23-1.18z"
              />
              <path
                fill="#34A853"
                d="M12.17 21c2.65 0 4.88-.88 6.51-2.39l-3.17-2.48c-.88.59-2 .94-3.34.94-2.56 0-4.74-1.73-5.51-4.06H3.39v2.56C5.01 18.79 8.33 21 12.17 21z"
              />
              <path
                fill="#FBBC05"
                d="M6.66 13.01c-.2-.59-.31-1.22-.31-1.88s.11-1.29.31-1.88V6.69H3.39C2.72 8.03 2.34 9.54 2.34 11.13s.38 3.1 1.05 4.44l3.27-2.56z"
              />
              <path
                fill="#EA4335"
                d="M12.17 5.19c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.04 2.24 14.82 1.26 12.17 1.26c-3.84 0-7.16 2.21-8.78 5.43l3.27 2.56c.77-2.33 2.95-4.06 5.51-4.06z"
              />
            </svg>
            <span>Continuar con Google</span>
          </button>

          <p className="mt-6 text-xs text-slate-500 text-center">
            ¿Necesitas acceso? Las cuentas son gestionadas por el administrador de tu propiedad.
          </p>
        </div>
      </div>
    </div>
  );
};
