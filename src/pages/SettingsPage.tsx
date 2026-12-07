import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImageOff, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useProperty } from '../contexts/PropertyContext';
import { deletePropertyWorkspace, updatePropertySettings } from '../services/propertyService';
import { RoleGuard } from '../components/RoleGuard';
import { AttachmentInput } from '../components/AttachmentViewer';
import { FIELD_LIMITS, PendingAttachment } from '../types/models';
import { toFriendlyAppError } from '../lib/friendlyErrors';

export const SettingsPage: React.FC = () => {
  const { profile, refreshUserProperties } = useAuth();
  const { propertyId, property } = useProperty();
  const navigate = useNavigate();

  const [name, setName] = useState(property?.name || '');
  const [address, setAddress] = useState(property?.address || '');
  const [accentColor, setAccentColor] = useState(property?.accentColor || '#1e293b');
  const [coverPhoto, setCoverPhoto] = useState<PendingAttachment | null>(null);
  const [removeCoverImage, setRemoveCoverImage] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!property) return;
    setName(property.name || '');
    setAddress(property.address || '');
    setAccentColor(property.accentColor || '#1e293b');
    setImageError(false);
  }, [property?.id, property?.name, property?.address, property?.accentColor, property?.coverImage]);

  const existingCoverUrl = property?.coverImage || '';
  const showPendingPreview = Boolean(coverPhoto?.previewUrl);
  const showExistingCover = Boolean(existingCoverUrl && !removeCoverImage && !imageError && !showPendingPreview);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    setError(null);
    setSaving(true);
    try {
      await updatePropertySettings(propertyId, {
        name,
        address,
        accentColor,
        coverPhoto,
        removeCoverImage,
        existingCoverImagePath: property?.coverImagePath,
      });
      setCoverPhoto(null);
      setRemoveCoverImage(false);
      await refreshUserProperties();
      setSaved(true);
    } catch (err: unknown) {
      setError(
        toFriendlyAppError(err, 'No pudimos guardar la configuración en este momento. Intenta de nuevo.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProperty = async () => {
    if (!profile) return;
    setError(null);
    setDeleting(true);
    try {
      await deletePropertyWorkspace(propertyId, profile);
      await refreshUserProperties();
      navigate('/', { replace: true });
    } catch (err: unknown) {
      setError(
        toFriendlyAppError(err, 'No pudimos eliminar la propiedad en este momento. Intenta de nuevo.')
      );
      setDeleting(false);
    }
  };

  return (
    <RoleGuard allowedRoles={['admin']}>
      <div className="max-w-xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Configuración e imagen de la propiedad
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Configura la identidad, foto de portada y color principal de{' '}
            <span className="font-medium text-slate-700">{property?.name || 'esta propiedad'}</span>.
          </p>
        </div>

        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
        >
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          {saved && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
              La configuración de la propiedad se guardó y actualizó para todos los miembros activos.
            </div>
          )}

          {/* Foto de portada de la propiedad */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">
                Foto de portada de la propiedad
              </label>
              {showExistingCover && (
                <button
                  type="button"
                  onClick={() => {
                    setRemoveCoverImage(true);
                    setSaved(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
                >
                  <ImageOff className="h-3.5 w-3.5" />
                  <span>Quitar foto</span>
                </button>
              )}
              {removeCoverImage && existingCoverUrl && !showPendingPreview && (
                <button
                  type="button"
                  onClick={() => {
                    setRemoveCoverImage(false);
                    setSaved(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Conservar foto actual</span>
                </button>
              )}
            </div>

            {showPendingPreview ? (
              <div className="relative h-44 w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={coverPhoto?.previewUrl || ''}
                  alt="Vista previa de la nueva foto de portada"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-slate-950/75 to-transparent">
                  <span className="text-[11px] font-medium text-white">
                    Vista previa de la nueva portada — guarda la configuración para publicarla
                  </span>
                </div>
              </div>
            ) : showExistingCover ? (
              <div className="relative h-44 w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={existingCoverUrl}
                  alt={`Portada de ${property?.name || 'la propiedad'}`}
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-slate-950/55 to-transparent" />
              </div>
            ) : (
              <div
                className="h-28 w-full rounded-lg px-4 pb-3 flex items-end justify-between border border-slate-200"
                style={{
                  background: `linear-gradient(135deg, ${accentColor} 0%, #0f172a 100%)`,
                }}
              >
                <span className="text-xs text-white/85">
                  {removeCoverImage
                    ? 'La foto de portada se eliminará al guardar'
                    : 'Sin foto de portada — usando color principal'}
                </span>
              </div>
            )}

            <AttachmentInput
              id="settings-property-cover-photo"
              label={
                existingCoverUrl && !removeCoverImage
                  ? 'Reemplazar foto de portada'
                  : 'Subir foto de portada'
              }
              imagesOnly
              placeholderText="Elige una foto exterior (JPG, PNG, WebP · hasta 10 MB)"
              value={coverPhoto}
              onChange={(next) => {
                setError(null);
                setSaved(false);
                setCoverPhoto(next);
                if (next) {
                  setRemoveCoverImage(false);
                }
              }}
              onError={(msg) => setError(msg)}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Nombre de la propiedad
            </label>
            <input
              required
              maxLength={FIELD_LIMITS.NAME_MAX}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSaved(false);
              }}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Dirección</label>
            <input
              required
              maxLength={FIELD_LIMITS.ADDRESS_MAX}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setSaved(false);
              }}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Color principal del espacio
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={accentColor}
                onChange={(e) => {
                  setAccentColor(e.target.value);
                  setSaved(false);
                }}
                className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
              />
              <span className="text-xs font-mono text-slate-600">{accentColor}</span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              {saving
                ? coverPhoto
                  ? 'Subiendo y guardando...'
                  : 'Guardando...'
                : 'Guardar configuración'}
            </button>
          </div>
        </form>

        {/* Sección de eliminación de propiedad */}
        <section className="bg-white rounded-xl border border-red-200 p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
            <Trash2 className="h-4 w-4" />
            <span>Eliminar propiedad</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Elimina permanentemente{' '}
            <span className="font-medium text-slate-900">{property?.name}</span> y todas sus
            unidades, reportes de mantenimiento, solicitudes, avisos, cuotas, gastos e invitaciones
            de la base de datos.
          </p>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="px-4 py-2 rounded-lg border border-red-300 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
            >
              Eliminar esta propiedad
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteProperty}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Eliminando...' : 'Confirmar eliminación permanente'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}
        </section>
      </div>
    </RoleGuard>
  );
};
