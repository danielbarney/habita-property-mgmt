import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, limit, onSnapshot, query, Timestamp } from 'firebase/firestore';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Paperclip,
  Pin,
  Plus,
  Search,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { trackEvent } from '../lib/analytics';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import {
  createAnnouncement,
  deleteAnnouncement,
  toggleAnnouncementPin,
} from '../services/propertyService';
import { AnnouncementDoc, FIELD_LIMITS, PendingAttachment } from '../types/models';
import { AttachmentDisplay, AttachmentInput } from '../components/AttachmentViewer';
import { DetailPanelShell } from '../components/DetailPanelShell';

function formatShortDate(ts?: Timestamp | null): string {
  if (!ts) return 'Hoy';
  try {
    return ts.toDate().toLocaleDateString('es', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatDateTime(ts?: Timestamp | null): string {
  if (!ts) return 'Justo ahora';
  try {
    return ts.toDate().toLocaleString('es', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const AnnouncementsPage: React.FC = () => {
  const { propertyId, property, member, role, isStaffOrAdmin } = useProperty();
  const lastTrackedAnnouncementIdRef = useRef<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [announcements, setAnnouncements] = useState<AnnouncementDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [showForm, setShowForm] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pinned, setPinned] = useState(false);
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPin, setFilterPin] = useState<'all' | 'pinned' | 'normal'>('all');

  // Toggleable status (Pinned vs Normal) edit form inside bottom detail panel
  const [showStatusForm, setShowStatusForm] = useState(false);
  const [draftPinned, setDraftPinned] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    const paramId = searchParams.get('id');
    if (paramId) {
      setSelectedId(paramId);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    const path = `properties/${propertyId}/announcements`;
    const unsub = onSnapshot(
      query(collection(db, 'properties', propertyId, 'announcements'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AnnouncementDoc));
        list.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0);
        });
        setAnnouncements(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return () => unsub();
  }, [propertyId]);

  useEffect(() => {
    setShowStatusForm(false);
    setStatusError(null);
  }, [selectedId]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!member) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await createAnnouncement(propertyId, {
        title,
        body,
        pinned,
        authorName: member.name,
        attachment,
      });
      setTitle('');
      setBody('');
      setPinned(false);
      setAttachment(null);
      setShowForm(false);
    } catch (err: unknown) {
      setFormError(toFriendlyAppError(err, 'No se pudo publicar el aviso. Inténtalo de nuevo.'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatusForm = (announcement: AnnouncementDoc) => {
    if (showStatusForm) {
      setShowStatusForm(false);
      setStatusError(null);
      return;
    }
    setDraftPinned(Boolean(announcement.pinned));
    setStatusError(null);
    setShowStatusForm(true);
  };

  const handleSaveStatus = async (e: React.FormEvent, announcement: AnnouncementDoc) => {
    e.preventDefault();
    if (!isStaffOrAdmin) return;
    setStatusError(null);
    setSavingStatus(true);
    try {
      if (draftPinned !== Boolean(announcement.pinned)) {
        await toggleAnnouncementPin(propertyId, announcement.id, draftPinned);
      }
      setShowStatusForm(false);
    } catch (err: unknown) {
      setStatusError(
        toFriendlyAppError(err, 'No se pudo actualizar el estado del aviso. Inténtalo de nuevo.')
      );
    } finally {
      setSavingStatus(false);
    }
  };

  const handleDelete = async (announcement: AnnouncementDoc) => {
    if (selectedId === announcement.id) {
      setSelectedId(null);
    }
    await deleteAnnouncement(propertyId, announcement.id, announcement.attachment);
  };

  const visibleAnnouncements = announcements.filter((a) => {
    if (filterPin === 'pinned' && !a.pinned) return false;
    if (filterPin === 'normal' && a.pinned) return false;
    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase();
      return (
        (a.title || '').toLowerCase().includes(term) ||
        (a.body || '').toLowerCase().includes(term) ||
        (a.authorName || '').toLowerCase().includes(term)
      );
    }
    return true;
  });

  const selectedAnnouncement =
    visibleAnnouncements.find((a) => a.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedAnnouncement || !role) {
      if (!selectedId) lastTrackedAnnouncementIdRef.current = null;
      return;
    }
    if (lastTrackedAnnouncementIdRef.current === selectedAnnouncement.id) return;
    lastTrackedAnnouncementIdRef.current = selectedAnnouncement.id;
    trackEvent('announcement_viewed', {
      pinned: Boolean(selectedAnnouncement.pinned),
      user_role: role,
    });
  }, [selectedAnnouncement, selectedId, role]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Avisos</h1>
          <p className="text-sm text-slate-500 mt-1">
            Comunicados oficiales, actas de asamblea y novedades de la comunidad en {property?.name}.
          </p>
        </div>

        {isStaffOrAdmin && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 self-start whitespace-nowrap cursor-pointer"
            style={{ backgroundColor: property?.accentColor }}
          >
            <Plus className="h-4 w-4" />
            <span>Publicar aviso</span>
          </button>
        )}
      </div>

      {/* Create Form */}
      {isStaffOrAdmin && showForm && (
        <form
          onSubmit={handlePublish}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          {formError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Título</label>
            <input
              required
              maxLength={FIELD_LIMITS.ANNOUNCEMENT_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Corte programado de agua — Jueves 10:00 AM"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Detalles del aviso
            </label>
            <textarea
              required
              rows={4}
              maxLength={FIELD_LIMITS.ANNOUNCEMENT_BODY_MAX}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <AttachmentInput
            id="announcement-attachment"
            label="Adjuntar foto o documento (PDF, actas, comunicado, imagen · opcional)"
            value={attachment}
            onChange={(next) => {
              setFormError(null);
              setAttachment(next);
            }}
            onError={(msg) => setFormError(msg)}
          />

          <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Fijar aviso en la parte superior</span>
          </label>
          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: property?.accentColor }}
            >
              {submitting ? 'Publicando...' : 'Publicar aviso'}
            </button>
          </div>
        </form>
      )}

      {/* Unified Search + Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar aviso o autor..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
          />
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
          {([
            { id: 'all', label: 'Todos' },
            { id: 'pinned', label: 'Fijados' },
            { id: 'normal', label: 'Publicados' },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilterPin(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filterPin === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unified Master Table List */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 px-5 animate-pulse bg-slate-50/40" />
          ))}
        </div>
      ) : visibleAnnouncements.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 px-6 py-12 text-center">
          <Bell className="h-8 w-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-medium text-slate-900">
            No se encontraron avisos
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Los comunicados y documentos publicados por la administración aparecerán aquí.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full table-fixed md:table-auto text-sm text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-3.5 sm:px-5 py-3">Aviso</th>
                  <th className="hidden md:table-cell px-4 lg:px-5 py-3">Publicado por</th>
                  <th className="px-2.5 sm:px-5 py-3 w-22 sm:w-28 md:w-auto text-right md:text-left">
                    Estado
                  </th>
                  <th className="hidden lg:table-cell px-5 py-3 text-right">Fecha</th>
                  <th className="pl-1 pr-3 sm:px-4 py-3 w-8 sm:w-10" aria-label="Seleccionar" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleAnnouncements.map((a) => {
                  const isSelected = selectedAnnouncement?.id === a.id;
                  return (
                    <tr
                      key={a.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => setSelectedId(isSelected ? null : a.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(isSelected ? null : a.id);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-slate-100 ${
                        isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3.5 sm:px-5 py-3.5 md:max-w-lg">
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          {a.pinned && (
                            <Pin
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: property?.accentColor }}
                              aria-label="Aviso fijado"
                            />
                          )}
                          <span
                            className={`truncate ${
                              isSelected
                                ? 'font-semibold text-slate-950'
                                : 'font-medium text-slate-900'
                            }`}
                          >
                            {a.title}
                          </span>
                          {a.attachment && (
                            <Paperclip
                              className="h-3.5 w-3.5 text-slate-400 shrink-0"
                              aria-label="Tiene archivo adjunto"
                            />
                          )}
                        </div>
                        <div className="md:hidden text-xs text-slate-500 mt-0.5 truncate tabular-nums">
                          {a.authorName} · {formatShortDate(a.createdAt)}
                        </div>
                        <div className="hidden md:block text-xs text-slate-500 mt-0.5 truncate max-w-xl">
                          {a.body}
                        </div>
                      </td>
                      <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 whitespace-nowrap text-xs text-slate-700">
                        <div>{a.authorName}</div>
                        <div className="lg:hidden text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          {formatShortDate(a.createdAt)}
                        </div>
                      </td>
                      <td
                        className={`px-2.5 sm:px-5 py-3.5 whitespace-nowrap text-xs text-right md:text-left ${
                          a.pinned
                            ? 'text-amber-800 font-semibold'
                            : 'text-slate-600 font-medium'
                        }`}
                      >
                        {a.pinned ? 'Fijado' : 'Publicado'}
                      </td>
                      <td className="hidden lg:table-cell px-5 py-3.5 whitespace-nowrap text-right text-xs text-slate-500 font-mono tabular-nums">
                        {formatShortDate(a.createdAt)}
                      </td>
                      <td className="pl-1 pr-3 sm:px-4 py-3.5 text-right text-slate-400">
                        {isSelected ? (
                          <ChevronDown className="h-4 w-4 text-slate-900 inline-block" />
                        ) : (
                          <ChevronRight className="h-4 w-4 inline-block" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!selectedAnnouncement && (
            <p className="text-xs text-slate-500 px-1">
              Toca cualquier fila de la tabla para leer el comunicado completo.
            </p>
          )}
        </div>
      )}

      {/* Bottom Target / Detail Panel */}
      {selectedAnnouncement && (
        <DetailPanelShell
          selectedKey={selectedAnnouncement.id}
          ariaLabel="Detalles del aviso"
          title={selectedAnnouncement.title}
          accentColor={property?.accentColor}
          canEditStatus={isStaffOrAdmin}
          isEditingStatus={showStatusForm}
          onToggleEditStatus={() => toggleStatusForm(selectedAnnouncement)}
          editButtonLabel="Cambiar estado"
          canDelete={isStaffOrAdmin}
          onDelete={() => handleDelete(selectedAnnouncement)}
          onClose={() => setSelectedId(null)}
          metadata={
            <>
              <span
                className={
                  selectedAnnouncement.pinned
                    ? 'text-amber-800 font-semibold'
                    : 'text-slate-600 font-medium'
                }
              >
                {selectedAnnouncement.pinned ? 'Fijado' : 'Publicado'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Publicado por {selectedAnnouncement.authorName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {formatDateTime(selectedAnnouncement.createdAt)}
              </span>
            </>
          }
          editForm={
            <form
              onSubmit={(e) => handleSaveStatus(e, selectedAnnouncement)}
              className="space-y-4"
            >
              {statusError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                  {statusError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Visibilidad del aviso
                </label>
                <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setDraftPinned(false)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      !draftPinned
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Publicado (Normal)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftPinned(true)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      draftPinned
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Fijado arriba
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200/70">
                <button
                  type="button"
                  onClick={() => setShowStatusForm(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingStatus}
                  className="px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: property?.accentColor }}
                >
                  {savingStatus ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          }
        >
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
            {selectedAnnouncement.body}
          </p>

          {selectedAnnouncement.attachment && (
            <div className="pt-4 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-500 mb-1">Archivo adjunto</div>
              <AttachmentDisplay attachment={selectedAnnouncement.attachment} />
            </div>
          )}
        </DetailPanelShell>
      )}
    </div>
  );
};
