import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, LayoutGrid, LogOut, Menu, UserCog } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatRole } from '../lib/esLabels';
import { PropertyDoc, Role } from '../types/models';

function getInitials(name?: string | null): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface NavbarProps {
  activeProperty?: PropertyDoc | null;
  activeRole?: Role | null;
  onOpenMobileMenu?: () => void;
  mobileMenuOpen?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeProperty,
  activeRole,
  onOpenMobileMenu,
  mobileMenuOpen = false,
}) => {
  const { profile, userProperties, signOut } = useAuth();
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [avatarFailedUrl, setAvatarFailedUrl] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setDropdownOpen(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setAccountMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSwitchProperty = (propertyId: string) => {
    setDropdownOpen(false);
    navigate(`/p/${propertyId}/dashboard`);
  };

  const handleOpenProfile = () => {
    setAccountMenuOpen(false);
    navigate(activeProperty ? `/p/${activeProperty.id}/profile` : '/profile');
  };

  const accent = activeProperty?.accentColor || '#1e293b';
  const showAvatarImage = Boolean(profile?.photoUrl && avatarFailedUrl !== profile.photoUrl);

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="h-[3px] w-full transition-colors duration-200" style={{ backgroundColor: accent }} />
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Mobile Menu Trigger + Brand + Property Switcher */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                setAccountMenuOpen(false);
                onOpenMobileMenu();
              }}
              aria-label="Abrir menú de navegación"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-workspace-drawer"
              className="lg:hidden inline-flex items-center justify-center h-11 w-11 -ml-1.5 rounded-lg text-slate-700 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/')}
            className={`${
              activeProperty ? 'hidden sm:inline-flex' : 'inline-flex'
            } items-center text-base font-bold tracking-tight text-slate-900 hover:text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
          >
            Habita Property
          </button>

          <span
            className={`${
              activeProperty ? 'hidden sm:inline' : 'inline'
            } text-slate-300 select-none shrink-0`}
            aria-hidden="true"
          >
            /
          </span>

          {/* Property Switcher Dropdown */}
          <div className="relative min-w-0 max-w-full sm:max-w-[260px]" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setDropdownOpen((o) => !o);
              }}
              aria-expanded={dropdownOpen}
              aria-haspopup="menu"
              className="w-full flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 text-sm font-medium text-slate-900 transition-colors max-w-full cursor-pointer"
            >
              <span className="truncate whitespace-nowrap">
                {activeProperty ? (
                  activeProperty.name
                ) : (
                  <>
                    <span className="sm:hidden">Propiedades</span>
                    <span className="hidden sm:inline">Todas las propiedades</span>
                  </>
                )}
              </span>
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            </button>

            {dropdownOpen && (
              <div
                role="menu"
                className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-[62px] sm:top-full sm:mt-1.5 sm:w-76 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-50"
              >
                <div className="px-3.5 py-2 flex items-center justify-between text-xs text-slate-500 border-b border-slate-100">
                  <span className="font-medium text-slate-700">Cambiar propiedad</span>
                  <span className="tabular-nums">
                    {userProperties.length}{' '}
                    {userProperties.length === 1 ? 'disponible' : 'disponibles'}
                  </span>
                </div>

                {userProperties.length === 0 ? (
                  <div className="px-3.5 py-4 text-xs text-slate-500">
                    Aún no hay propiedades vinculadas a tu cuenta.
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto py-1">
                    {userProperties.map(({ property, member }) => {
                      const isCurrent = activeProperty?.id === property.id;
                      return (
                        <button
                          key={property.id}
                          type="button"
                          role="menuitem"
                          onClick={() => handleSwitchProperty(property.id)}
                          className={`w-full px-3.5 py-2.5 min-h-[44px] text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                            isCurrent ? 'bg-slate-50' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {property.name}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 truncate">
                              {formatRole(member.role)}
                              {member.unitNumber ? ` · Unidad ${member.unitNumber}` : ''}
                            </div>
                          </div>
                          {isCurrent && (
                            <Check className="h-4 w-4 shrink-0" style={{ color: property.accentColor }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="border-t border-slate-100 mt-1 pt-1 px-1.5 space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDropdownOpen(false);
                      navigate('/');
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    Ver todas las propiedades
                  </button>
                </div>
              </div>
            )}
          </div>

          {activeRole && (
            <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap shrink-0">
              · Acceso {formatRole(activeRole)}
            </span>
          )}
        </div>

        {/* Zone 3: Account Identity & Actions */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Mobile Compact Account Menu */}
          <div className="relative sm:hidden" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                setAccountMenuOpen((o) => !o);
              }}
              aria-label="Menú de cuenta"
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              className="h-11 w-11 -mr-1.5 inline-flex items-center justify-center rounded-full hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 transition-colors cursor-pointer"
            >
              <div
                className="h-8 w-8 rounded-full overflow-hidden flex items-center justify-center text-white text-xs font-semibold shrink-0 border border-slate-200"
                style={{ backgroundColor: showAvatarImage ? '#f1f5f9' : accent }}
              >
                {showAvatarImage ? (
                  <img
                    src={profile?.photoUrl || ''}
                    alt={profile?.name || 'Perfil'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailedUrl(profile?.photoUrl || null)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{getInitials(profile?.name)}</span>
                )}
              </div>
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-64 max-w-[calc(100vw-1.5rem)] bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-50"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-100">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {profile?.name || 'Usuario'}
                  </div>
                  {profile?.email && (
                    <div className="text-xs text-slate-500 truncate mt-0.5">{profile.email}</div>
                  )}
                </div>

                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleOpenProfile}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <UserCog className="h-4 w-4 text-slate-500 shrink-0" />
                    <span>Configuración de perfil</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      signOut();
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <LogOut className="h-4 w-4 text-slate-500 shrink-0" />
                    <span>Cerrar sesión</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Desktop Account Identity & Actions */}
          <div className="hidden sm:flex items-center gap-2.5 px-1.5 py-1">
            <div
              className="h-8 w-8 rounded-full overflow-hidden flex items-center justify-center text-white text-xs font-semibold shrink-0 border border-slate-200"
              style={{ backgroundColor: showAvatarImage ? '#f1f5f9' : accent }}
            >
              {showAvatarImage ? (
                <img
                  src={profile?.photoUrl || ''}
                  alt={profile?.name || 'Perfil'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailedUrl(profile?.photoUrl || null)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>{getInitials(profile?.name)}</span>
              )}
            </div>
            <div className="text-right leading-tight">
              <div className="text-xs font-medium text-slate-900 whitespace-nowrap">
                {profile?.name}
              </div>
              <div className="text-[11px] text-slate-500 whitespace-nowrap">{profile?.email}</div>
            </div>
          </div>

          {!activeProperty && (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserCog className="h-3.5 w-3.5" />
              <span>Configuración de perfil</span>
            </button>
          )}

          <button
            type="button"
            onClick={signOut}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </header>
  );
};
