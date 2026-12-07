import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Bell,
  Building,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LayoutGrid,
  MessageSquareText,
  Settings,
  ShieldX,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { PropertyProvider, useProperty } from '../contexts/PropertyContext';
import { formatRole } from '../lib/esLabels';
import { Navbar } from './Navbar';

interface NavSection {
  id: string;
  title: string;
  items: {
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    show: boolean;
  }[];
}

const WorkspaceShell: React.FC = () => {
  const { propertyId, property, member, role, isAdmin, isStaffOrAdmin, loading, error } =
    useProperty();
  const navigate = useNavigate();
  const location = useLocation();
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const closeDrawerButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    closeDrawerButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen]);

  const navSections: NavSection[] = [
    {
      id: 'general',
      title: 'Principal',
      items: [
        { to: `/p/${propertyId}/dashboard`, label: 'Resumen', icon: LayoutDashboard, show: true },
        {
          to: `/p/${propertyId}/units`,
          label: isStaffOrAdmin ? 'Unidades' : 'Mi Unidad',
          icon: Building,
          show: true,
        },
      ],
    },
    {
      id: 'service',
      title: 'Atención al Residente',
      items: [
        { to: `/p/${propertyId}/tickets`, label: 'Mantenimiento y Quejas', icon: Wrench, show: true },
        {
          to: `/p/${propertyId}/requests`,
          label: 'Solicitudes',
          icon: MessageSquareText,
          show: true,
        },
        { to: `/p/${propertyId}/announcements`, label: 'Avisos', icon: Bell, show: true },
      ],
    },
    {
      id: 'money',
      title: 'Finanzas y Pagos',
      items: [
        { to: `/p/${propertyId}/payments`, label: 'Cuotas', icon: CreditCard, show: true },
        { to: `/p/${propertyId}/finance`, label: 'Finanzas', icon: FileSpreadsheet, show: true },
      ],
    },
    {
      id: 'management',
      title: 'Administración',
      items: [
        { to: `/p/${propertyId}/members`, label: 'Miembros', icon: Users, show: isStaffOrAdmin },
        {
          to: `/p/${propertyId}/settings`,
          label: 'Configuración de propiedad',
          icon: Settings,
          show: isAdmin,
        },
      ],
    },
    {
      id: 'account',
      title: 'Cuenta',
      items: [
        {
          to: `/p/${propertyId}/profile`,
          label: 'Configuración de perfil',
          icon: UserCog,
          show: true,
        },
      ],
    },
  ];

  const visibleSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => item.show),
    }))
    .filter((section) => section.items.length > 0);

  const canOpenMobileDrawer = Boolean(!loading && !error && property && member);

  const renderPropertySummaryCard = () => {
    if (!property || !member) return null;
    return (
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {property.coverImage && failedCoverUrl !== property.coverImage && (
          <div className="h-24 w-full overflow-hidden bg-slate-100 border-b border-slate-100">
            <img
              src={property.coverImage}
              alt={`Portada de ${property.name}`}
              referrerPolicy="no-referrer"
              onError={() => setFailedCoverUrl(property.coverImage || null)}
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="p-4">
          <div className="text-xs text-slate-500">
            Portal {formatRole(member.role)}
            {member.unitNumber ? ` · Unidad ${member.unitNumber}` : ''}
          </div>
          <div className="font-semibold text-slate-900 mt-1 leading-snug">{property.name}</div>
          <div className="text-xs text-slate-500 mt-1 leading-relaxed">{property.address}</div>
        </div>
      </div>
    );
  };

  const renderGroupedNavigation = (variant: 'desktop' | 'mobile') => {
    if (!property) return null;
    const isMobile = variant === 'mobile';
    return (
      <nav
        aria-label={isMobile ? 'Navegación móvil de la propiedad' : 'Navegación de la propiedad'}
        className="bg-white rounded-xl border border-slate-200 p-2.5 divide-y divide-slate-100"
      >
        {visibleSections.map((section, idx) => (
          <div key={section.id} className={idx === 0 ? 'pb-2.5' : 'pt-2.5 pb-2.5 last:pb-0'}>
            <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {section.title}
            </div>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={isMobile ? () => setMobileNavOpen(false) : undefined}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 ${
                        isMobile ? 'min-h-[44px] py-2.5' : 'py-2'
                      } rounded-lg text-sm font-medium transition-colors ${
                        isActive
                          ? 'text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`
                    }
                    style={({ isActive }) =>
                      isActive ? { backgroundColor: property.accentColor } : undefined
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex flex-col">
      <Navbar
        activeProperty={property}
        activeRole={role}
        onOpenMobileMenu={canOpenMobileDrawer ? () => setMobileNavOpen((open) => !open) : undefined}
        mobileMenuOpen={mobileNavOpen}
      />

      {loading ? (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col lg:flex-row gap-8">
          <div className="hidden lg:block lg:w-64 space-y-3 shrink-0">
            <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
          <div className="flex-1 space-y-4">
            <div className="h-10 w-64 bg-slate-200 rounded-lg animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                />
              ))}
            </div>
          </div>
        </div>
      ) : error || !property || !member ? (
        <div className="max-w-lg mx-auto px-4 py-16 text-center">
          <div className="bg-white rounded-xl border border-slate-200 p-8">
            <ShieldX className="h-10 w-10 text-red-600 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-slate-900">Acceso no disponible</h2>
            <p className="text-sm text-slate-500 mt-1.5 mb-6 leading-relaxed">
              {error || 'No tienes una membresía activa para esta propiedad.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              Volver a todas las propiedades
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile / Tablet Slide-Out Hamburger Drawer */}
          <div
            id="mobile-workspace-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`Navegación de ${property.name}`}
            aria-hidden={!mobileNavOpen}
            className={`fixed inset-0 z-50 lg:hidden transition-[visibility] duration-200 motion-reduce:transition-none ${
              mobileNavOpen ? 'visible' : 'invisible pointer-events-none'
            }`}
          >
            {/* Backdrop Scrim */}
            <div
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
              className={`fixed inset-0 bg-slate-950/45 transition-opacity duration-200 motion-reduce:transition-none ${
                mobileNavOpen ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Off-Canvas Left Panel */}
            <div
              className={`relative z-10 h-full w-[min(20rem,86vw)] max-w-full bg-[#F8F9FB] shadow-2xl border-r border-slate-200 flex flex-col transform transition-transform duration-200 ease-out motion-reduce:transition-none ${
                mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
              }`}
            >
              <div
                className="h-[3px] w-full shrink-0"
                style={{ backgroundColor: property.accentColor }}
              />

              <div className="bg-white border-b border-slate-200 px-4 h-14 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="text-sm font-bold tracking-tight text-slate-900 truncate">
                    Habita Property
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">Menú de navegación</div>
                </div>
                <button
                  ref={closeDrawerButtonRef}
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Cerrar menú de navegación"
                  className="inline-flex items-center justify-center h-11 w-11 -mr-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
                {renderPropertySummaryCard()}
                {renderGroupedNavigation('mobile')}
              </div>

              <div className="bg-white border-t border-slate-200 p-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    navigate('/');
                  }}
                  className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <LayoutGrid className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>Ver todas las propiedades</span>
                </button>
              </div>
            </div>
          </div>

          <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 flex-1 flex flex-col lg:flex-row gap-8">
            {/* Desktop Sidebar Navigation */}
            <aside className="hidden lg:block lg:w-64 shrink-0 space-y-4">
              {renderPropertySummaryCard()}
              {renderGroupedNavigation('desktop')}
            </aside>

            {/* Main Isolated Content Viewport */}
            <main className="flex-1 min-w-0">
              <Outlet />
            </main>
          </div>
        </>
      )}
    </div>
  );
};

export const WorkspaceLayout: React.FC = () => {
  const { propertyId = '' } = useParams<{ propertyId: string }>();

  // Keying by propertyId guarantees complete unmount and synchronous state clearing on every switch
  return (
    <PropertyProvider key={propertyId} propertyId={propertyId}>
      <WorkspaceShell key={`shell-${propertyId}`} />
    </PropertyProvider>
  );
};
