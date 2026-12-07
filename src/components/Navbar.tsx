import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, LayoutGrid, LogOut, UserCog } from 'lucide-react';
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
}

export const Navbar: React.FC<NavbarProps> = ({ activeProperty, activeRole }) => {
  const { profile, userProperties, signOut } = useAuth();
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [avatarFailedUrl, setAvatarFailedUrl] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSwitchProperty = (propertyId: string) => {
    setDropdownOpen(false);
    navigate(`/p/${propertyId}/dashboard`);
  };

  const accent = activeProperty?.accentColor || '#1e293b';

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="h-[3px] w-full transition-colors duration-200" style={{ backgroundColor: accent }} />
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
        {/* Zone 1: Brand + Breadcrumb Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-base font-bold tracking-tight text-slate-900 hover:text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Habita Property
          </button>

          <span className="text-slate-300 select-none" aria-hidden="true">
            /
          </span>

          {/* Property Switcher Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen((o) => !o)}
              aria-expanded={dropdownOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-sm font-medium text-slate-900 transition-colors max-w-[260px] cursor-pointer"
            >
              <span className="truncate whitespace-nowrap">
                {activeProperty ? activeProperty.name : 'Todas las propiedades'}
              </span>
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            </button>

            {dropdownOpen && (
              <div
                role="menu"
                className="absolute left-0 mt-1.5 w-76 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-50"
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
                          className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                            isCurrent ? 'bg-slate-50' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {property.name}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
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
                    onClick={() => {
                      setDropdownOpen(false);
                      navigate('/');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    <LayoutGrid className="h-3.5 w-3.5 text-slate-500" />
                    Ver todas las propiedades
                  </button>
                </div>
              </div>
            )}
          </div>

          {activeRole && (
            <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
              · Acceso {formatRole(activeRole)}
            </span>
          )}
        </div>

        {/* Zone 3: Account Identity & Actions */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 px-1.5 py-1">
            <div
              className="h-8 w-8 rounded-full overflow-hidden flex items-center justify-center text-white text-xs font-semibold shrink-0 border border-slate-200"
              style={{
                backgroundColor:
                  profile?.photoUrl && avatarFailedUrl !== profile.photoUrl ? '#f1f5f9' : accent,
              }}
            >
              {profile?.photoUrl && avatarFailedUrl !== profile.photoUrl ? (
                <img
                  src={profile.photoUrl}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailedUrl(profile.photoUrl || null)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>{getInitials(profile?.name)}</span>
              )}
            </div>
            <div className="hidden sm:block text-right leading-tight">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserCog className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Configuración de perfil</span>
              <span className="sm:hidden">Perfil</span>
            </button>
          )}

          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Cerrar sesión</span>
          </button>
        </div>
      </div>
    </header>
  );
};
