import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, limit, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import {
  createTicket,
  fetchTicketComments,
  updateTicketWithComment,
} from '../services/propertyService';
import {
  FIELD_LIMITS,
  PendingAttachment,
  TICKET_CATEGORIES,
  TICKET_TYPES,
  TicketCategory,
  TicketCommentDoc,
  TicketDoc,
  TicketPriority,
  TicketStatus,
  TicketType,
} from '../types/models';
import { AttachmentDisplay, AttachmentInput } from '../components/AttachmentViewer';
import { DetailPanelShell } from '../components/DetailPanelShell';
import {
  formatRole,
  formatTicketCategory,
  PRIORITY_LABEL,
  TICKET_STATUS_LABEL,
  TICKET_TYPE_LABEL,
} from '../lib/esLabels';

const priorityText: Record<TicketPriority, string> = {
  high: 'text-red-700 font-semibold',
  medium: 'text-amber-700 font-medium',
  low: 'text-slate-600',
};

const statusText: Record<TicketStatus, string> = {
  open: 'text-red-700 font-semibold',
  in_progress: 'text-amber-700 font-semibold',
  resolved: 'text-emerald-700 font-semibold',
};

const typeText: Record<TicketType, string> = {
  maintenance: 'text-slate-700',
  request: 'text-blue-700',
  complaint: 'text-rose-700',
};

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
  if (!ts) return 'Hace un momento';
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

export const TicketsPage: React.FC = () => {
  const { propertyId, property, member, isAdmin, isStaffOrAdmin } = useProperty();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tickets, setTickets] = useState<TicketDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));

  // Create form state
  const [requestType, setRequestType] = useState<TicketType>('maintenance');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TicketCategory>('Common Areas');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [unitNumber, setUnitNumber] = useState(member?.unitNumber || '');
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Filters & search
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | TicketStatus>('all');
  const [filterType, setFilterType] = useState<'all' | 'maintenance' | 'complaint'>('all');

  // Toggleable status / notes / photos editor inside the bottom detail panel
  const [showStatusForm, setShowStatusForm] = useState(false);
  const [draftStatus, setDraftStatus] = useState<TicketStatus>('in_progress');
  const [draftPriority, setDraftPriority] = useState<TicketPriority>('medium');
  const [draftComment, setDraftComment] = useState('');
  const [draftBeforePhoto, setDraftBeforePhoto] = useState<PendingAttachment | null>(null);
  const [draftAfterPhoto, setDraftAfterPhoto] = useState<PendingAttachment | null>(null);
  const [savingUpdate, setSavingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // History per ticket
  const [commentsByTicket, setCommentsByTicket] = useState<Record<string, TicketCommentDoc[]>>({});
  const [loadingComments, setLoadingComments] = useState<Record<string, boolean>>({});

  const memberUid = member?.uid ?? '';
  const canCreateTicket = !isAdmin;

  useEffect(() => {
    const paramId = searchParams.get('id');
    if (paramId) {
      setSelectedId(paramId);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    setUnitNumber(member?.unitNumber || '');
  }, [member?.unitNumber]);

  useEffect(() => {
    if (!propertyId || !memberUid) return;
    setLoading(true);

    const path = `properties/${propertyId}/tickets`;
    const q = isStaffOrAdmin
      ? query(collection(db, 'properties', propertyId, 'tickets'), limit(100))
      : query(
          collection(db, 'properties', propertyId, 'tickets'),
          where('createdBy', '==', memberUid),
          limit(50)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as TicketDoc));
        list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setTickets(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );

    return () => unsub();
  }, [propertyId, memberUid, isStaffOrAdmin]);

  // Reset edit form whenever the selected ticket changes
  useEffect(() => {
    setShowStatusForm(false);
    setUpdateError(null);
    setDraftComment('');
    setDraftBeforePhoto(null);
    setDraftAfterPhoto(null);
  }, [selectedId]);

  // Auto-load comment history when selecting a ticket
  useEffect(() => {
    if (!propertyId || !selectedId) return;
    if (commentsByTicket[selectedId] !== undefined) return;

    let cancelled = false;
    setLoadingComments((prev) => ({ ...prev, [selectedId]: true }));
    fetchTicketComments(propertyId, selectedId)
      .then((list) => {
        if (cancelled) return;
        setCommentsByTicket((prev) => ({ ...prev, [selectedId]: list }));
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingComments((prev) => ({ ...prev, [selectedId]: false }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId, selectedId, commentsByTicket]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!member || isAdmin) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const createdId = await createTicket(propertyId, {
        requestType,
        title,
        description,
        category,
        priority,
        unitNumber: isStaffOrAdmin ? unitNumber : member.unitNumber || 'Común',
        createdBy: member.uid,
        createdByName: member.name,
        attachment,
      });
      setTitle('');
      setDescription('');
      setAttachment(null);
      setShowForm(false);
      if (createdId) {
        setSelectedId(createdId);
      }
    } catch (err: unknown) {
      setFormError(toFriendlyAppError(err, 'No pudimos enviar el reporte. Intenta de nuevo.'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatusForm = (ticket: TicketDoc) => {
    if (showStatusForm) {
      setShowStatusForm(false);
      setUpdateError(null);
      return;
    }
    setDraftStatus(ticket.status);
    setDraftPriority(ticket.priority);
    setDraftComment('');
    setDraftBeforePhoto(null);
    setDraftAfterPhoto(null);
    setUpdateError(null);
    setShowStatusForm(true);
  };

  const handleSaveTicketUpdate = async (e: React.FormEvent, ticket: TicketDoc) => {
    e.preventDefault();
    if (!member || !isStaffOrAdmin) return;
    const trimmedComment = draftComment.trim();
    const statusChanged = draftStatus !== ticket.status;
    const priorityChanged = draftPriority !== ticket.priority;
    const hasPhoto = Boolean(draftBeforePhoto || draftAfterPhoto);
    if (!statusChanged && !priorityChanged && !trimmedComment && !hasPhoto) {
      setUpdateError(
        'Cambia el estado o prioridad, escribe una nota o adjunta una foto antes de guardar.'
      );
      return;
    }

    setUpdateError(null);
    setSavingUpdate(true);
    try {
      await updateTicketWithComment(propertyId, ticket.id, {
        status: draftStatus,
        priority: draftPriority,
        comment: trimmedComment,
        beforePhoto: draftBeforePhoto,
        afterPhoto: draftAfterPhoto,
        authorUid: member.uid,
        authorName: member.name,
        authorRole: member.role === 'admin' ? 'admin' : 'staff',
      });
      setShowStatusForm(false);
      setDraftComment('');
      setDraftBeforePhoto(null);
      setDraftAfterPhoto(null);

      if (trimmedComment || hasPhoto) {
        const refreshed = await fetchTicketComments(propertyId, ticket.id);
        setCommentsByTicket((prev) => ({ ...prev, [ticket.id]: refreshed }));
      }
    } catch (err: unknown) {
      setUpdateError(
        toFriendlyAppError(err, 'No pudimos guardar la actualización. Intenta de nuevo.')
      );
    } finally {
      setSavingUpdate(false);
    }
  };

  const visibleTickets = tickets.filter((t) => {
    const resolvedType: TicketType = t.requestType || 'maintenance';
    if (resolvedType === 'request') return false;
    if (filterStatus !== 'all' && t.status !== filterStatus) return false;
    if (filterType !== 'all' && resolvedType !== filterType) return false;
    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase();
      return (
        (t.title || '').toLowerCase().includes(term) ||
        (t.description || '').toLowerCase().includes(term) ||
        (t.unitNumber || '').toLowerCase().includes(term) ||
        (t.createdByName || '').toLowerCase().includes(term) ||
        (formatTicketCategory(t.category) || '').toLowerCase().includes(term)
      );
    }
    return true;
  });

  const selectedTicket = visibleTickets.find((t) => t.id === selectedId) ?? null;
  const canEditSelected = Boolean(
    selectedTicket && (isAdmin || (isStaffOrAdmin && selectedTicket.status !== 'resolved'))
  );
  const selectedHistory = selectedTicket ? commentsByTicket[selectedTicket.id] || [] : [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Mantenimiento y Quejas
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isAdmin
              ? 'Privado · Revisa reportes de residentes, actualiza su estado, registra notas y sube evidencia fotográfica.'
              : 'Privado · Reportes de mantenimiento o quejas visibles únicamente para ti y la administración.'}
          </p>
        </div>

        {canCreateTicket && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 self-start whitespace-nowrap cursor-pointer"
            style={{ backgroundColor: property?.accentColor }}
          >
            <Plus className="h-4 w-4" />
            <span>Nuevo mantenimiento / queja</span>
          </button>
        )}
      </div>

      {/* Create Form */}
      {canCreateTicket && showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
        >
          {formError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as TicketType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {TICKET_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Resumen</label>
              <input
                required
                maxLength={FIELD_LIMITS.TICKET_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  requestType === 'complaint'
                    ? 'Ruido excesivo en el patio después del horario de silencio'
                    : 'Fuga de agua en el tragaluz del pasillo común'
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {TICKET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {formatTicketCategory(cat)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prioridad</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TicketPriority)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="low">Baja</option>
                <option value="medium">Media</option>
                <option value="high">Alta</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unidad / Área
              </label>
              <input
                required
                maxLength={FIELD_LIMITS.UNIT_NUMBER_MAX}
                disabled={!isStaffOrAdmin && Boolean(member?.unitNumber)}
                value={unitNumber}
                onChange={(e) => setUnitNumber(e.target.value)}
                placeholder="3B o Área común"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Detalles</label>
            <textarea
              required
              rows={3}
              maxLength={FIELD_LIMITS.TICKET_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Agrega detalles, ubicación o fechas relevantes..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <AttachmentInput
            id="ticket-attachment"
            label="Adjuntar foto o documento de respaldo (opcional)"
            value={attachment}
            onChange={(next) => {
              setFormError(null);
              setAttachment(next);
            }}
            onError={(msg) => setFormError(msg)}
          />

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
              {submitting ? 'Enviando...' : 'Enviar'}
            </button>
          </div>
        </form>
      )}

      {/* Unified Search + Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:max-w-xs">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar reporte, unidad o autor..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(['all', 'maintenance', 'complaint'] as const).map((tp) => (
              <button
                key={tp}
                type="button"
                onClick={() => setFilterType(tp)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterType === tp
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tp === 'all' ? 'Todos' : TICKET_TYPE_LABEL[tp]}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'open', 'in_progress', 'resolved'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterStatus === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'all' ? 'Todos los estados' : TICKET_STATUS_LABEL[st]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Unified Master Table List */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 px-5 animate-pulse bg-slate-50/40" />
          ))}
        </div>
      ) : visibleTickets.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 px-6 py-12 text-center">
          <Wrench className="h-8 w-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-medium text-slate-900">
            No hay reportes con estos filtros
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'Los reportes privados de mantenimiento y quejas enviados por residentes aparecerán aquí.'
              : 'Ajusta los filtros de arriba o envía un reporte privado de mantenimiento o queja.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full table-fixed md:table-auto text-sm text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-3.5 sm:px-5 py-3">Resumen</th>
                  <th className="hidden md:table-cell px-4 lg:px-5 py-3">Unidad</th>
                  <th className="px-2.5 sm:px-5 py-3 w-24 sm:w-28 md:w-auto text-right md:text-left">
                    Estado
                  </th>
                  <th className="hidden lg:table-cell px-5 py-3 text-right">Fecha</th>
                  <th className="pl-1 pr-3 sm:px-4 py-3 w-8 sm:w-10" aria-label="Seleccionar" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleTickets.map((ticket) => {
                  const isSelected = selectedTicket?.id === ticket.id;
                  const hasEvidence = Boolean(ticket.beforePhoto || ticket.afterPhoto);
                  return (
                    <tr
                      key={ticket.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => setSelectedId(isSelected ? null : ticket.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(isSelected ? null : ticket.id);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-slate-100 ${
                        isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3.5 sm:px-5 py-3.5 md:max-w-md">
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <span
                            className={`truncate ${
                              isSelected
                                ? 'font-semibold text-slate-950'
                                : 'font-medium text-slate-900'
                            }`}
                          >
                            {ticket.title}
                          </span>
                          {ticket.attachment && (
                            <Paperclip
                              className="h-3.5 w-3.5 text-slate-400 shrink-0"
                              aria-label="Tiene archivo adjunto"
                            />
                          )}
                          {hasEvidence && (
                            <Camera
                              className="h-3.5 w-3.5 text-slate-400 shrink-0"
                              aria-label="Tiene evidencia fotográfica"
                            />
                          )}
                        </div>
                        <div className="md:hidden text-xs text-slate-500 mt-0.5 truncate tabular-nums">
                          Unidad {ticket.unitNumber} · {formatShortDate(ticket.createdAt)} ·{' '}
                          {ticket.createdByName}
                        </div>
                        <div className="hidden md:block text-xs text-slate-500 mt-0.5 truncate">
                          {formatTicketCategory(ticket.category)} · {ticket.createdByName}
                          <span className="lg:hidden tabular-nums">
                            {' '}
                            · {formatShortDate(ticket.createdAt)}
                          </span>
                        </div>
                      </td>
                      <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-700">
                        Unidad {ticket.unitNumber}
                      </td>
                      <td
                        className={`px-2.5 sm:px-5 py-3.5 whitespace-nowrap text-xs text-right md:text-left ${statusText[ticket.status]}`}
                      >
                        {TICKET_STATUS_LABEL[ticket.status]}
                      </td>
                      <td className="hidden lg:table-cell px-5 py-3.5 whitespace-nowrap text-right text-xs text-slate-500 font-mono tabular-nums">
                        {formatShortDate(ticket.createdAt)}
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
          {!selectedTicket && (
            <p className="text-xs text-slate-500 px-1">
              Toca cualquier fila de la tabla para ver los detalles y gestionar el reporte.
            </p>
          )}
        </div>
      )}

      {/* Bottom Target / Detail Panel */}
      {selectedTicket && (
        <DetailPanelShell
          selectedKey={selectedTicket.id}
          ariaLabel="Detalle del reporte de mantenimiento o queja"
          title={selectedTicket.title}
          accentColor={property?.accentColor}
          canEditStatus={canEditSelected}
          isEditingStatus={showStatusForm}
          onToggleEditStatus={() => toggleStatusForm(selectedTicket)}
          editButtonLabel="Cambiar estado"
          readOnlyHint={
            !isAdmin && isStaffOrAdmin && selectedTicket.status === 'resolved'
              ? 'Resuelto · solo administrador puede reabrir'
              : undefined
          }
          onClose={() => setSelectedId(null)}
          metadata={
            <>
              <span className={statusText[selectedTicket.status]}>
                {TICKET_STATUS_LABEL[selectedTicket.status]}
              </span>
              <span aria-hidden="true">·</span>
              <span className={typeText[selectedTicket.requestType || 'maintenance']}>
                {TICKET_TYPE_LABEL[selectedTicket.requestType || 'maintenance']}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatTicketCategory(selectedTicket.category)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Unidad {selectedTicket.unitNumber}</span>
              <span aria-hidden="true">·</span>
              <span className={priorityText[selectedTicket.priority]}>
                Prioridad {PRIORITY_LABEL[selectedTicket.priority].toLowerCase()}
              </span>
              <span aria-hidden="true">·</span>
              <span>Enviado por {selectedTicket.createdByName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDateTime(selectedTicket.createdAt)}</span>
            </>
          }
          editForm={
            <form
              onSubmit={(e) => handleSaveTicketUpdate(e, selectedTicket)}
              className="space-y-4"
            >
              {updateError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                  {updateError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nuevo estado
                  </label>
                  <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                    {(['open', 'in_progress', 'resolved'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setDraftStatus(st)}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          draftStatus === st
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {TICKET_STATUS_LABEL[st]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Prioridad
                  </label>
                  <select
                    value={draftPriority}
                    onChange={(e) => setDraftPriority(e.target.value as TicketPriority)}
                    className="w-full sm:w-48 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
                  >
                    <option value="low">Prioridad baja</option>
                    <option value="medium">Prioridad media</option>
                    <option value="high">Prioridad alta</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nota o comentario de seguimiento (opcional)
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.TICKET_COMMENT_MAX}
                  value={draftComment}
                  onChange={(e) => setDraftComment(e.target.value)}
                  placeholder="Agrega una nota sobre el avance, visita técnica o resolución..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <AttachmentInput
                  id={`before-photo-${selectedTicket.id}`}
                  label={
                    selectedTicket.beforePhoto
                      ? 'Foto del antes (reemplaza la actual)'
                      : 'Foto del antes (opcional)'
                  }
                  imagesOnly
                  placeholderText="Subir foto del antes (JPG, PNG, WebP)"
                  value={draftBeforePhoto}
                  onChange={(next) => {
                    setUpdateError(null);
                    setDraftBeforePhoto(next);
                  }}
                  onError={(msg) => setUpdateError(msg)}
                />

                <AttachmentInput
                  id={`after-photo-${selectedTicket.id}`}
                  label={
                    selectedTicket.afterPhoto
                      ? 'Foto del después (reemplaza la actual)'
                      : 'Foto del después (opcional)'
                  }
                  imagesOnly
                  placeholderText="Subir foto del después (JPG, PNG, WebP)"
                  value={draftAfterPhoto}
                  onChange={(next) => {
                    setUpdateError(null);
                    setDraftAfterPhoto(next);
                  }}
                  onError={(msg) => setUpdateError(msg)}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
                <span className="text-xs text-slate-500">
                  Las notas y fotos son visibles únicamente para este residente y la administración.
                </span>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowStatusForm(false)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingUpdate}
                    className="px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    style={{ backgroundColor: property?.accentColor }}
                  >
                    {savingUpdate ? 'Guardando...' : 'Guardar cambios'}
                  </button>
                </div>
              </div>
            </form>
          }
        >
          {/* Description & Original Attachment */}
          <div className="space-y-3">
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {selectedTicket.description}
            </p>
            {selectedTicket.attachment && (
              <div className="pt-2">
                <div className="text-xs font-medium text-slate-500 mb-1">Archivo adjunto</div>
                <AttachmentDisplay attachment={selectedTicket.attachment} />
              </div>
            )}
          </div>

          {/* Before / After Photographic Evidence */}
          {(selectedTicket.beforePhoto || selectedTicket.afterPhoto) && (
            <div className="pt-5 border-t border-slate-100 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Camera className="h-3.5 w-3.5 text-slate-500" />
                <span>Evidencia de trabajo (antes y después)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {selectedTicket.beforePhoto && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-amber-800">Antes del trabajo</div>
                    <AttachmentDisplay attachment={selectedTicket.beforePhoto} />
                  </div>
                )}
                {selectedTicket.afterPhoto && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-emerald-800">Después del trabajo</div>
                    <AttachmentDisplay attachment={selectedTicket.afterPhoto} />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Chronological Tracking Notes */}
          <div className="pt-5 border-t border-slate-100 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <MessageSquare className="h-3.5 w-3.5 text-slate-500" />
              <span>Historial de seguimiento y notas</span>
            </div>

            {loadingComments[selectedTicket.id] ? (
              <div className="text-xs text-slate-400">Cargando historial...</div>
            ) : selectedHistory.length === 0 ? (
              selectedTicket.latestComment ? (
                <article className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <div className="text-sm sm:text-base font-semibold text-slate-900 tabular-nums">
                      {formatDateTime(selectedTicket.latestCommentAt)}
                    </div>
                    <div className="text-xs text-slate-600 font-medium">
                      {selectedTicket.latestCommentBy || 'Administración'}
                    </div>
                  </div>
                  <div className="p-4">
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {selectedTicket.latestComment}
                    </p>
                  </div>
                </article>
              ) : (
                <div className="text-xs text-slate-400">
                  Aún no hay notas de seguimiento registradas para este reporte.
                </div>
              )
            ) : (
              <div className="space-y-4">
                {selectedHistory.map((c) => (
                  <article
                    key={c.id}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                  >
                    <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <div className="text-sm sm:text-base font-semibold text-slate-900 tabular-nums">
                        {formatDateTime(c.createdAt)}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
                        <span className={statusText[c.status]}>
                          {TICKET_STATUS_LABEL[c.status]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800">{c.authorName}</span>
                        <span>({formatRole(c.authorRole)})</span>
                      </div>
                    </div>

                    <div className="p-4 space-y-3">
                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {c.body}
                      </p>
                      {(c.beforePhoto || c.afterPhoto) && (
                        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {c.beforePhoto && (
                            <div className="space-y-1">
                              <div className="text-xs font-medium text-amber-800">
                                Antes del trabajo
                              </div>
                              <AttachmentDisplay attachment={c.beforePhoto} />
                            </div>
                          )}
                          {c.afterPhoto && (
                            <div className="space-y-1">
                              <div className="text-xs font-medium text-emerald-800">
                                Después del trabajo
                              </div>
                              <AttachmentDisplay attachment={c.afterPhoto} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </DetailPanelShell>
      )}
    </div>
  );
};
