import React, { lazy, Suspense, useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { trackPageView } from './lib/analytics';
import { toFriendlyAppError } from './lib/friendlyErrors';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthView } from './components/AuthView';
import { VerifyEmailView } from './components/VerifyEmailView';

const PropertyHub = lazy(() =>
  import('./components/PropertyHub').then((m) => ({ default: m.PropertyHub }))
);
const WorkspaceLayout = lazy(() =>
  import('./components/WorkspaceLayout').then((m) => ({ default: m.WorkspaceLayout }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const UnitsPage = lazy(() =>
  import('./pages/UnitsPage').then((m) => ({ default: m.UnitsPage }))
);
const TicketsPage = lazy(() =>
  import('./pages/TicketsPage').then((m) => ({ default: m.TicketsPage }))
);
const CommunityRequestsPage = lazy(() =>
  import('./pages/CommunityRequestsPage').then((m) => ({ default: m.CommunityRequestsPage }))
);
const AnnouncementsPage = lazy(() =>
  import('./pages/AnnouncementsPage').then((m) => ({ default: m.AnnouncementsPage }))
);
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage }))
);
const FinancePage = lazy(() =>
  import('./pages/FinancePage').then((m) => ({ default: m.FinancePage }))
);
const MembersPage = lazy(() =>
  import('./pages/MembersPage').then((m) => ({ default: m.MembersPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const StandaloneProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.StandaloneProfilePage }))
);

const PageLoadingFallback: React.FC = () => (
  <div className="min-h-[40vh] flex items-center justify-center text-sm text-slate-500">
    Cargando sección...
  </div>
);

const ServiceUnavailableView: React.FC<{
  rawError: string;
  onRetry: () => void;
  onSignOut: () => void;
}> = ({ rawError, onRetry, onSignOut }) => {
  const friendlyMessage = toFriendlyAppError(
    rawError,
    'No pudimos conectar con tu espacio de trabajo en este momento. Verifica tu conexión e inténtalo de nuevo.'
  );

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-8 space-y-5">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              No se pudo cargar el espacio de trabajo
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">Conexión interrumpida</p>
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">{friendlyMessage}</p>

        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reintentar</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-sm font-medium transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const AppRoutes: React.FC = () => {
  const {
    firebaseUser,
    loading,
    needsEmailVerification,
    connectionError,
    retryConnection,
    signOut,
  } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();
  const prevUidRef = useRef<string | null>(null);

  useEffect(() => {
    const currentUid = firebaseUser?.uid ?? null;
    if (prevUidRef.current && prevUidRef.current !== currentUid && location.pathname !== '/') {
      navigate('/', { replace: true });
    }
    prevUidRef.current = currentUid;
  }, [firebaseUser?.uid, location.pathname, navigate]);

  useEffect(() => {
    if (!loading && firebaseUser && !needsEmailVerification && !connectionError) {
      trackPageView(location.pathname);
    }
  }, [loading, firebaseUser, needsEmailVerification, connectionError, location.pathname]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FB] text-sm text-slate-500">
        Cargando Habita Property...
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthView />;
  }

  if (needsEmailVerification) {
    return <VerifyEmailView />;
  }

  if (connectionError) {
    return (
      <ServiceUnavailableView
        rawError={connectionError}
        onRetry={retryConnection}
        onSignOut={signOut}
      />
    );
  }

  return (
    <Suspense fallback={<PageLoadingFallback />}>
      <Routes>
        <Route path="/" element={<PropertyHub />} />
        <Route path="/profile" element={<StandaloneProfilePage />} />

        <Route path="/p/:propertyId" element={<WorkspaceLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="units" element={<UnitsPage />} />
          <Route path="tickets" element={<TicketsPage />} />
          <Route path="requests" element={<CommunityRequestsPage />} />
          <Route path="announcements" element={<AnnouncementsPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="profile" element={<ProfilePage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
