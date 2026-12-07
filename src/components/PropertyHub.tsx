import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Check, Mail } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatRole } from '../lib/esLabels';
import { PropertyInviteDoc } from '../types/models';
import { Navbar } from './Navbar';
import { trackEvent } from '../lib/analytics';
import { toFriendlyAppError } from '../lib/friendlyErrors';

export const PropertyHub: React.FC = () => {
  const {
    userProperties,
    pendingInvites,
    loading,
    refreshUserProperties,
    acceptInvite,
  } = useAuth();
  const navigate = useNavigate();
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const handleAcceptInvite = async (invite: PropertyInviteDoc) => {
    setAcceptingId(invite.id);
    setBanner(null);
    try {
      await acceptInvite(invite);
      await refreshUserProperties();
      navigate(`/p/${invite.propertyId}/dashboard`);
    } catch (err: unknown) {
      setBanner({
        tone: 'error',
        text: toFriendlyAppError(err, 'No se pudo aceptar la invitación. Inténtalo de nuevo.'),
      });
    } finally {
      setAcceptingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB]">
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-slate-200">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Mis Propiedades
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 max-w-xl">
              Cada propiedad funciona en un espacio aislado con roles independientes,
              mantenimiento, solicitudes comunitarias, avisos y finanzas del condominio.
            </p>
          </div>
        </div>

        {/* Status Banner */}
        {banner && (
          <div
            className={`mt-6 rounded-xl border px-4 py-3 text-sm ${
              banner.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* Pending Email Invitations */}
        {pendingInvites.length > 0 && (
          <section className="mt-6 bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
            <div className="px-5 py-3.5 flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Mail className="h-4 w-4 text-slate-500" />
              <span>Invitaciones pendientes ({pendingInvites.length})</span>
            </div>
            {pendingInvites.map((invite) => (
              <div
                key={invite.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">{invite.propertyName}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Rol: {formatRole(invite.role)}
                    {invite.unitNumber ? ` · Unidad ${invite.unitNumber}` : ''}
                    {' · '}Invitado por {invite.invitedByName}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={acceptingId === invite.id}
                  onClick={() => handleAcceptInvite(invite)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap self-start sm:self-auto cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{acceptingId === invite.id ? 'Uniéndote...' : 'Aceptar invitación'}</span>
                </button>
              </div>
            ))}
          </section>
        )}

        {/* Property Directory Grid */}
        <section className="mt-8">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse"
                />
              ))}
            </div>
          ) : userProperties.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 px-8 py-16 text-center">
              <Building2 className="h-10 w-10 text-slate-300 mx-auto mb-3" />
              <h2 className="text-lg font-semibold text-slate-900">
                Aún no tienes propiedades conectadas
              </h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto mt-1.5 leading-relaxed">
                {pendingInvites.length > 0
                  ? 'Acepta una invitación pendiente arriba para acceder al portal de tu propiedad.'
                  : 'Tu cuenta aún no está asignada a ninguna propiedad. Solicita al administrador de tu condominio que te envíe una invitación o vincule tu cuenta.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {userProperties.map(({ property, member }) => {
                const imageKey = `${property.id}:${property.coverImage || ''}`;
                const showPhoto = Boolean(property.coverImage && !failedImages[imageKey]);
                return (
                  <button
                    key={property.id}
                    type="button"
                    onClick={() => {
                      trackEvent('property_selected', { role: member.role });
                      navigate(`/p/${property.id}/dashboard`);
                    }}
                    className="group text-left bg-white rounded-xl border border-slate-200 hover:border-slate-300 transition-colors overflow-hidden flex flex-col cursor-pointer"
                  >
                    {showPhoto ? (
                      <div className="relative h-44 w-full overflow-hidden bg-slate-100">
                        <img
                          src={property.coverImage}
                          alt={`Exterior de ${property.name}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [imageKey]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/60 to-transparent" />
                      </div>
                    ) : (
                      <div
                        className="h-28 w-full px-6 flex items-end pb-4"
                        style={{
                          background: `linear-gradient(135deg, ${property.accentColor} 0%, #0f172a 100%)`,
                        }}
                      >
                        <span className="text-xs font-mono text-white/75 tracking-wide">
                          /p/{property.id}
                        </span>
                      </div>
                    )}

                    <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                      <div>
                        <div className="flex items-baseline justify-between gap-3">
                          <h3 className="text-lg font-semibold text-slate-900 group-hover:underline">
                            {property.name}
                          </h3>
                          <span
                            className="text-xs font-semibold shrink-0"
                            style={{ color: property.accentColor }}
                          >
                            {formatRole(member.role)}
                            {member.unitNumber ? ` · Unidad ${member.unitNumber}` : ''}
                          </span>
                        </div>
                        <p className="text-sm text-slate-500 mt-1">{property.address}</p>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                        <span className="font-mono text-[11px] text-slate-400 truncate max-w-[65%]">
                          {property.id}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 whitespace-nowrap">
                          Abrir espacio
                          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
