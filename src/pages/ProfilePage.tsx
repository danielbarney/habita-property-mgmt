import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Camera, CheckCircle2, Lock, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useProperty } from '../contexts/PropertyContext';
import { ACCEPTED_PHOTO_TYPES, validateAttachmentFile } from '../lib/attachments';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { FIELD_LIMITS, PendingAttachment } from '../types/models';
import { Navbar } from '../components/Navbar';

function getInitials(name?: string | null): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const ProfileSettingsForm: React.FC<{ accentColor?: string }> = ({ accentColor = '#1e293b' }) => {
  const { profile, updateUserProfile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [avatarFile, setAvatarFile] = useState<PendingAttachment | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [imgError, setImgError] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setName(profile.name || '');
    setPhone(profile.phone || '');
    setEmergencyContactName(profile.emergencyContactName || '');
    setEmergencyContactPhone(profile.emergencyContactPhone || '');
    setRemovePhoto(false);
    setImgError(false);
  }, [profile]);

  useEffect(() => {
    return () => {
      if (avatarFile?.previewUrl) {
        URL.revokeObjectURL(avatarFile.previewUrl);
      }
    };
  }, [avatarFile]);

  if (!profile) return null;

  const activePhotoUrl = avatarFile?.previewUrl
    ? avatarFile.previewUrl
    : !removePhoto && !imgError && profile.photoUrl
    ? profile.photoUrl
    : null;

  const handlePhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setSaved(false);
    try {
      const pending = validateAttachmentFile(file, { imagesOnly: true });
      if (avatarFile?.previewUrl) {
        URL.revokeObjectURL(avatarFile.previewUrl);
      }
      setAvatarFile(pending);
      setRemovePhoto(false);
      setImgError(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la imagen seleccionada.');
    }
  };

  const handleClearPhoto = () => {
    if (avatarFile?.previewUrl) {
      URL.revokeObjectURL(avatarFile.previewUrl);
    }
    setAvatarFile(null);
    setRemovePhoto(true);
    setSaved(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      await updateUserProfile({
        name,
        phone,
        emergencyContactName,
        emergencyContactPhone,
        avatarFile,
        removePhoto,
      });
      if (avatarFile?.previewUrl) {
        URL.revokeObjectURL(avatarFile.previewUrl);
      }
      setAvatarFile(null);
      setRemovePhoto(false);
      setSaved(true);
    } catch (err: unknown) {
      setError(
        toFriendlyAppError(
          err,
          'No pudimos guardar los cambios de tu perfil. Intenta de nuevo en unos momentos.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Configuración de perfil
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Actualiza tu nombre, fotografía y datos de contacto en Habita Property.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 p-6 space-y-6"
      >
        {error && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {saved && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>Tu perfil se actualizó correctamente.</span>
          </div>
        )}

        {/* Foto de perfil */}
        <div className="flex items-center gap-4 pb-5 border-b border-slate-100">
          <div
            className="h-16 w-16 rounded-full overflow-hidden flex items-center justify-center text-white text-lg font-semibold shrink-0 border border-slate-200"
            style={{ backgroundColor: activePhotoUrl ? '#f1f5f9' : accentColor }}
          >
            {activePhotoUrl ? (
              <img
                src={activePhotoUrl}
                alt={name || profile.name}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{getInitials(name || profile.name)}</span>
            )}
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="text-sm font-medium text-slate-800">Foto de perfil (opcional)</div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_PHOTO_TYPES}
                onChange={handlePhotoSelected}
                className="hidden"
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5 text-slate-500" />
                <span>{activePhotoUrl ? 'Cambiar foto' : 'Subir foto'}</span>
              </button>
              {activePhotoUrl && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleClearPhoto}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Quitar</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">JPG, PNG, WebP o GIF · Máx. 10 MB</p>
          </div>
        </div>

        <div className="space-y-4">
          {/* Nombre completo */}
          <div>
            <label
              htmlFor="profile-page-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Nombre completo
            </label>
            <input
              id="profile-page-name"
              type="text"
              required
              maxLength={FIELD_LIMITS.NAME_MAX}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSaved(false);
              }}
              placeholder="Tu nombre y apellido"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900"
            />
          </div>

          {/* Correo electrónico (Solo lectura / Bloqueado) */}
          <div>
            <label
              htmlFor="profile-page-email"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Correo electrónico
            </label>
            <div className="relative">
              <input
                id="profile-page-email"
                type="email"
                value={profile.email}
                readOnly
                disabled
                className="w-full pl-3 pr-9 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-500 cursor-not-allowed"
              />
              <Lock
                className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              El correo electrónico está vinculado a tu cuenta y no se puede modificar.
            </p>
          </div>

          {/* Teléfono */}
          <div>
            <label
              htmlFor="profile-page-phone"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Teléfono de contacto (opcional)
            </label>
            <input
              id="profile-page-phone"
              type="tel"
              maxLength={FIELD_LIMITS.PHONE_MAX}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setSaved(false);
              }}
              placeholder="Ej. +52 55 1234 5678"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900"
            />
          </div>

          {/* Contacto de emergencia */}
          <div className="pt-4 border-t border-slate-100">
            <div className="text-xs font-semibold text-slate-800 mb-3">
              Contacto de emergencia (opcional)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="profile-page-emergency-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Nombre del contacto
                </label>
                <input
                  id="profile-page-emergency-name"
                  type="text"
                  maxLength={FIELD_LIMITS.NAME_MAX}
                  value={emergencyContactName}
                  onChange={(e) => {
                    setEmergencyContactName(e.target.value);
                    setSaved(false);
                  }}
                  placeholder="Ej. María López"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="profile-page-emergency-phone"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Teléfono de emergencia
                </label>
                <input
                  id="profile-page-emergency-phone"
                  type="tel"
                  maxLength={FIELD_LIMITS.PHONE_MAX}
                  value={emergencyContactPhone}
                  onChange={(e) => {
                    setEmergencyContactPhone(e.target.value);
                    setSaved(false);
                  }}
                  placeholder="Ej. +52 55 9876 5432"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-slate-100">
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="px-4 py-2 text-sm font-medium text-white rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: accentColor }}
          >
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { property } = useProperty();
  return <ProfileSettingsForm accentColor={property?.accentColor || '#1e293b'} />;
};

export const StandaloneProfilePage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F8F9FB] flex flex-col">
      <Navbar />
      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a Mis Propiedades</span>
        </Link>
        <ProfileSettingsForm />
      </main>
    </div>
  );
};
