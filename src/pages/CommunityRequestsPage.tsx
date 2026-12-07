import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, limit, onSnapshot, query, Timestamp } from 'firebase/firestore';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import {
  addCommunityRequestComment,
  castPollVote,
  createCommunityRequest,
  deleteCommunityRequest,
  deleteCommunityRequestComment,
  fetchCommunityRequestComments,
  fetchPollVotes,
  updateCommunityRequestStatus,
} from '../services/propertyService';
import {
  COMMUNITY_REQUEST_CATEGORIES,
  CommunityCommentDoc,
  CommunityRequestCategory,
  CommunityRequestDoc,
  FIELD_LIMITS,
  PendingAttachment,
  PollVoteDoc,
  TicketStatus,
} from '../types/models';
import { AttachmentDisplay, AttachmentInput } from '../components/AttachmentViewer';
import { DetailPanelShell } from '../components/DetailPanelShell';
import {
  formatCommunityCategory,
  formatRole,
  REQUEST_STATUS_LABEL,
} from '../lib/esLabels';

const statusText: Record<TicketStatus, string> = {
  open: 'text-blue-700 font-semibold',
  in_progress: 'text-amber-700 font-semibold',
  resolved: 'text-emerald-700 font-semibold',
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

export const CommunityRequestsPage: React.FC = () => {
  const { propertyId, property, member, isAdmin, isStaffOrAdmin } = useProperty();
  const [searchParams, setSearchParams] = useSearchParams();
  const [requests, setRequests] = useState<CommunityRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));

  // Create request form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<CommunityRequestCategory>('Amenities');
  const [unitNumber, setUnitNumber] = useState(member?.unitNumber || '');
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Filters & search
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | TicketStatus>('all');
  const [filterPoll, setFilterPoll] = useState<'all' | 'polls'>('all');

  // Toggleable status & note form inside the bottom detail panel
  const [showStatusForm, setShowStatusForm] = useState(false);
  const [draftStatus, setDraftStatus] = useState<TicketStatus>('open');
  const [draftStatusNote, setDraftStatusNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Votes per request
  const [votesByRequest, setVotesByRequest] = useState<Record<string, PollVoteDoc[]>>({});
  const [votingRequestId, setVotingRequestId] = useState<string | null>(null);
  const fetchedVotesRef = useRef<Set<string>>(new Set());

  // Discussion comments per request
  const [commentsByRequest, setCommentsByRequest] = useState<Record<string, CommunityCommentDoc[]>>(
    {}
  );
  const [loadingComments, setLoadingComments] = useState<Record<string, boolean>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [postingCommentId, setPostingCommentId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const memberUid = member?.uid ?? '';
  const canCreateRequest = !isAdmin;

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

    const path = `properties/${propertyId}/requests`;
    const q = query(collection(db, 'properties', propertyId, 'requests'), limit(100));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityRequestDoc));
        list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setRequests(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );

    return () => unsub();
  }, [propertyId, memberUid]);

  useEffect(() => {
    fetchedVotesRef.current.clear();
  }, [propertyId]);

  // Load votes once for any poll-enabled request not yet fetched
  useEffect(() => {
    if (!propertyId || requests.length === 0) return;
    const pollRequests = requests.filter(
      (r) => r.pollEnabled && !fetchedVotesRef.current.has(r.id)
    );
    if (pollRequests.length === 0) return;

    pollRequests.forEach((r) => fetchedVotesRef.current.add(r.id));

    let cancelled = false;
    (async () => {
      const results = await Promise.all(
        pollRequests.map(async (r) => {
          try {
            const votes = await fetchPollVotes(propertyId, r.id);
            return [r.id, votes] as const;
          } catch {
            return [r.id, [] as PollVoteDoc[]] as const;
          }
        })
      );
      if (cancelled) return;
      setVotesByRequest((prev) => {
        const next = { ...prev };
        for (const [reqId, votes] of results) {
          next[reqId] = votes;
        }
        return next;
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [propertyId, requests]);

  // Reset status edit form & comment draft whenever the selected request changes
  useEffect(() => {
    setShowStatusForm(false);
    setStatusError(null);
    setDraftStatusNote('');
    setCommentDraft('');
  }, [selectedId]);

  // Auto-load comments when selecting a request
  useEffect(() => {
    if (!propertyId || !selectedId) return;
    if (commentsByRequest[selectedId] !== undefined) return;

    let cancelled = false;
    setLoadingComments((prev) => ({ ...prev, [selectedId]: true }));
    fetchCommunityRequestComments(propertyId, selectedId)
      .then((list) => {
        if (cancelled) return;
        setCommentsByRequest((prev) => ({ ...prev, [selectedId]: list }));
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setActionError(toFriendlyAppError(err, 'No pudimos cargar los comentarios.'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingComments((prev) => ({ ...prev, [selectedId]: false }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId, selectedId, commentsByRequest]);

  const handleAddPollOption = () => {
    if (pollOptions.length >= FIELD_LIMITS.POLL_OPTIONS_MAX) return;
    setPollOptions((prev) => [...prev, '']);
  };

  const handleRemovePollOption = (idx: number) => {
    if (pollOptions.length <= 2) return;
    setPollOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdatePollOption = (idx: number, value: string) => {
    setPollOptions((prev) => prev.map((opt, i) => (i === idx ? value : opt)));
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!member || isAdmin) return;
    setFormError(null);

    if (pollEnabled) {
      const filled = pollOptions.map((o) => o.trim()).filter(Boolean);
      if (filled.length < 2) {
        setFormError('Ingresa al menos 2 opciones para la encuesta.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const createdId = await createCommunityRequest(propertyId, {
        title,
        description,
        category,
        unitNumber: isStaffOrAdmin ? unitNumber : member.unitNumber || 'Común',
        createdBy: member.uid,
        createdByName: member.name,
        attachment,
        pollEnabled,
        pollQuestion,
        pollOptions,
      });
      setTitle('');
      setDescription('');
      setAttachment(null);
      setPollEnabled(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setShowForm(false);
      if (createdId) {
        setSelectedId(createdId);
      }
    } catch (err: unknown) {
      setFormError(
        toFriendlyAppError(err, 'No pudimos publicar la solicitud comunitaria. Intenta de nuevo.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatusForm = (req: CommunityRequestDoc) => {
    if (showStatusForm) {
      setShowStatusForm(false);
      setStatusError(null);
      return;
    }
    setDraftStatus(req.status);
    setDraftStatusNote('');
    setStatusError(null);
    setShowStatusForm(true);
  };

  const handleSaveStatusUpdate = async (e: React.FormEvent, req: CommunityRequestDoc) => {
    e.preventDefault();
    if (!member || !isStaffOrAdmin) return;
    const trimmedNote = draftStatusNote.trim();
    const statusChanged = draftStatus !== req.status;

    if (!statusChanged && !trimmedNote) {
      setStatusError('Selecciona un nuevo estado o agrega una nota antes de guardar.');
      return;
    }

    setStatusError(null);
    setSavingStatus(true);
    try {
      if (statusChanged) {
        await updateCommunityRequestStatus(propertyId, req.id, draftStatus);
      }
      if (trimmedNote) {
        await addCommunityRequestComment(propertyId, req.id, {
          body: trimmedNote,
          authorUid: member.uid,
          authorName: member.name,
          authorRole: member.role,
          authorUnit: member.unitNumber || '',
        });
        const refreshed = await fetchCommunityRequestComments(propertyId, req.id);
        setCommentsByRequest((prev) => ({ ...prev, [req.id]: refreshed }));
      }
      setDraftStatusNote('');
      setShowStatusForm(false);
    } catch (err: unknown) {
      setStatusError(
        toFriendlyAppError(err, 'No pudimos guardar el cambio de estado. Intenta de nuevo.')
      );
    } finally {
      setSavingStatus(false);
    }
  };

  const handleDeleteRequest = async (req: CommunityRequestDoc) => {
    setActionError(null);
    try {
      if (selectedId === req.id) {
        setSelectedId(null);
      }
      await deleteCommunityRequest(propertyId, req.id, req.attachment);
    } catch (err: unknown) {
      setActionError(toFriendlyAppError(err, 'No pudimos eliminar la solicitud.'));
    }
  };

  const handleVote = async (req: CommunityRequestDoc, optionIndex: number) => {
    if (!member || req.status === 'resolved') return;
    setActionError(null);
    setVotingRequestId(req.id);
    try {
      const hasExistingVote = (votesByRequest[req.id] || []).some(
        (v) => v.voterUid === member.uid
      );
      await castPollVote(propertyId, req.id, {
        voterUid: member.uid,
        voterName: member.name,
        optionIndex,
        isVoteChange: hasExistingVote,
      });
      const updated = await fetchPollVotes(propertyId, req.id);
      setVotesByRequest((prev) => ({ ...prev, [req.id]: updated }));
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No pudimos registrar tu voto. Intenta de nuevo.')
      );
    } finally {
      setVotingRequestId(null);
    }
  };

  const handlePostComment = async (e: React.FormEvent, req: CommunityRequestDoc) => {
    e.preventDefault();
    if (!member) return;
    const draft = commentDraft.trim();
    if (!draft) return;

    setActionError(null);
    setPostingCommentId(req.id);
    try {
      await addCommunityRequestComment(propertyId, req.id, {
        body: draft,
        authorUid: member.uid,
        authorName: member.name,
        authorRole: member.role,
        authorUnit: member.unitNumber || '',
      });
      setCommentDraft('');
      const refreshed = await fetchCommunityRequestComments(propertyId, req.id);
      setCommentsByRequest((prev) => ({ ...prev, [req.id]: refreshed }));
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No pudimos publicar el comentario. Intenta de nuevo.')
      );
    } finally {
      setPostingCommentId(null);
    }
  };

  const handleDeleteComment = async (req: CommunityRequestDoc, commentId: string) => {
    setActionError(null);
    try {
      const currentCount = req.commentCount ?? commentsByRequest[req.id]?.length ?? 1;
      await deleteCommunityRequestComment(propertyId, req.id, commentId, currentCount);
      const refreshed = await fetchCommunityRequestComments(propertyId, req.id);
      setCommentsByRequest((prev) => ({ ...prev, [req.id]: refreshed }));
    } catch (err: unknown) {
      setActionError(toFriendlyAppError(err, 'No pudimos eliminar el comentario.'));
    }
  };

  const visibleRequests = requests.filter((r) => {
    if (filterStatus !== 'all' && r.status !== filterStatus) return false;
    if (filterPoll === 'polls' && !r.pollEnabled) return false;
    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase();
      return (
        (r.title || '').toLowerCase().includes(term) ||
        (r.description || '').toLowerCase().includes(term) ||
        (r.unitNumber || '').toLowerCase().includes(term) ||
        (r.createdByName || '').toLowerCase().includes(term) ||
        (formatCommunityCategory(r.category) || '').toLowerCase().includes(term)
      );
    }
    return true;
  });

  const selectedRequest = visibleRequests.find((r) => r.id === selectedId) ?? null;
  const canEditSelectedStatus = Boolean(
    selectedRequest && (isAdmin || (isStaffOrAdmin && selectedRequest.status !== 'resolved'))
  );
  const selectedVotes = selectedRequest ? votesByRequest[selectedRequest.id] || [] : [];
  const selectedMyVote = selectedVotes.find((v) => v.voterUid === memberUid);
  const selectedComments = selectedRequest ? commentsByRequest[selectedRequest.id] || [] : [];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Solicitudes comunitarias
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isAdmin
              ? `Comunidad · Revisa las propuestas de residentes, encuestas y conversaciones de ${property?.name}.`
              : 'Comunidad · Visible para todos los residentes. Comparte propuestas, vota en encuestas y comenta.'}
          </p>
        </div>

        {canCreateRequest && (
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 self-start whitespace-nowrap cursor-pointer"
            style={{ backgroundColor: property?.accentColor }}
          >
            <Plus className="h-4 w-4" />
            <span>Nueva solicitud</span>
          </button>
        )}
      </div>

      {actionError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700 flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-500 hover:text-red-700 cursor-pointer"
            aria-label="Cerrar mensaje de error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Create Form */}
      {canCreateRequest && showForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
        >
          {formError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Título de la solicitud
              </label>
              <input
                required
                maxLength={FIELD_LIMITS.TICKET_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Instalar estacionamiento para bicicletas en el garaje techado"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CommunityRequestCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {COMMUNITY_REQUEST_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {formatCommunityCategory(cat)}
                  </option>
                ))}
              </select>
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
              placeholder="Explica la idea, cómo beneficia a la comunidad y cualquier contexto útil..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                placeholder="405 o Área común"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100"
              />
            </div>
            <div className="sm:col-span-2">
              <AttachmentInput
                id="community-request-attachment"
                label="Adjuntar foto o documento de propuesta (opcional)"
                value={attachment}
                onChange={(next) => {
                  setFormError(null);
                  setAttachment(next);
                }}
                onError={(msg) => setFormError(msg)}
              />
            </div>
          </div>

          {/* Optional Poll Builder */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <BarChart3 className="h-4 w-4 text-slate-700 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Activar encuesta comunitaria
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Permite que todos los residentes de {property?.name} voten sobre este tema (1
                    voto por miembro).
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={pollEnabled}
                onChange={(e) => setPollEnabled(e.target.checked)}
                className="h-4 w-4 mt-1 rounded border-slate-300 cursor-pointer"
              />
            </label>

            {pollEnabled && (
              <div className="space-y-3 pt-3 border-t border-slate-200/80">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pregunta de la encuesta (opcional — por defecto usa el título)
                  </label>
                  <input
                    maxLength={FIELD_LIMITS.POLL_QUESTION_MAX}
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="¿Deberíamos instalar racks compartidos para bicicletas en el garaje norte?"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">
                      Opciones de la encuesta (2 a {FIELD_LIMITS.POLL_OPTIONS_MAX})
                    </label>
                    {pollOptions.length < FIELD_LIMITS.POLL_OPTIONS_MAX && (
                      <button
                        type="button"
                        onClick={handleAddPollOption}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Agregar opción</span>
                      </button>
                    )}
                  </div>

                  {pollOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        required
                        maxLength={FIELD_LIMITS.POLL_OPTION_MAX}
                        value={opt}
                        onChange={(e) => handleUpdatePollOption(idx, e.target.value)}
                        placeholder={
                          idx === 0
                            ? 'Opción 1 (ej. Sí — a favor)'
                            : idx === 1
                            ? 'Opción 2 (ej. No — mantener igual)'
                            : `Opción ${idx + 1}`
                        }
                        className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleRemovePollOption(idx)}
                          aria-label={`Eliminar opción ${idx + 1}`}
                          className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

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
              {submitting ? 'Publicando...' : 'Publicar solicitud'}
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
            placeholder="Buscar solicitud, categoría o unidad..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {([
              { id: 'all', label: 'Todas' },
              { id: 'polls', label: 'Con encuesta' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterPoll(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filterPoll === item.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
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
                {st === 'all' ? 'Todos los estados' : REQUEST_STATUS_LABEL[st]}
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
      ) : visibleRequests.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 px-6 py-12 text-center">
          <Users className="h-8 w-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-medium text-slate-900">
            No hay solicitudes con estos filtros
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'Las propuestas y encuestas comunitarias de los residentes aparecerán aquí.'
              : 'Crea una solicitud comunitaria o una encuesta para conocer la opinión de tus vecinos.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full table-fixed md:table-auto text-sm text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-3.5 sm:px-5 py-3">Solicitud</th>
                  <th className="hidden md:table-cell px-4 lg:px-5 py-3">Unidad</th>
                  <th className="hidden lg:table-cell px-5 py-3">Participación</th>
                  <th className="px-2.5 sm:px-5 py-3 w-24 sm:w-28 md:w-auto text-right md:text-left">
                    Estado
                  </th>
                  <th className="hidden lg:table-cell px-5 py-3 text-right">Fecha</th>
                  <th className="pl-1 pr-3 sm:px-4 py-3 w-8 sm:w-10" aria-label="Seleccionar" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRequests.map((req) => {
                  const isSelected = selectedRequest?.id === req.id;
                  const voteCount = (votesByRequest[req.id] || []).length;
                  const commentCount =
                    commentsByRequest[req.id] !== undefined
                      ? commentsByRequest[req.id].length
                      : req.commentCount ?? 0;

                  return (
                    <tr
                      key={req.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => setSelectedId(isSelected ? null : req.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(isSelected ? null : req.id);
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
                            {req.title}
                          </span>
                          {req.pollEnabled && (
                            <BarChart3
                              className="h-3.5 w-3.5 text-indigo-600 shrink-0"
                              aria-label="Incluye encuesta"
                            />
                          )}
                          {req.attachment && (
                            <Paperclip
                              className="h-3.5 w-3.5 text-slate-400 shrink-0"
                              aria-label="Tiene archivo adjunto"
                            />
                          )}
                        </div>
                        <div className="md:hidden text-xs text-slate-500 mt-0.5 truncate tabular-nums">
                          Unidad {req.unitNumber}
                          {req.pollEnabled ? ` · ${voteCount} v.` : ''}
                          {` · ${commentCount} com.`} · {formatShortDate(req.createdAt)}
                        </div>
                        <div className="hidden md:block text-xs text-slate-500 mt-0.5 truncate">
                          Propuesto por {req.createdByName}
                          <span className="lg:hidden tabular-nums">
                            {req.pollEnabled ? ` · ${voteCount} votos` : ''} · {commentCount} com. ·{' '}
                            {formatShortDate(req.createdAt)}
                          </span>
                        </div>
                      </td>
                      <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-700">
                        Unidad {req.unitNumber}
                      </td>
                      <td className="hidden lg:table-cell px-5 py-3.5 whitespace-nowrap text-xs text-slate-500 font-mono tabular-nums">
                        <div className="space-y-0.5 leading-snug">
                          {req.pollEnabled && (
                            <div className="text-slate-700">
                              {voteCount} {voteCount === 1 ? 'voto' : 'votos'}
                            </div>
                          )}
                          <div>
                            {commentCount} {commentCount === 1 ? 'comentario' : 'comentarios'}
                          </div>
                        </div>
                      </td>
                      <td
                        className={`px-2.5 sm:px-5 py-3.5 whitespace-nowrap text-xs text-right md:text-left ${statusText[req.status]}`}
                      >
                        {REQUEST_STATUS_LABEL[req.status]}
                      </td>
                      <td className="hidden lg:table-cell px-5 py-3.5 whitespace-nowrap text-right text-xs text-slate-500 font-mono tabular-nums">
                        {formatShortDate(req.createdAt)}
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
          {!selectedRequest && (
            <p className="text-xs text-slate-500 px-1">
              Toca cualquier fila de la tabla para ver detalles, votar o comentar.
            </p>
          )}
        </div>
      )}

      {/* Bottom Target / Detail Panel */}
      {selectedRequest && (
        <DetailPanelShell
          selectedKey={selectedRequest.id}
          ariaLabel="Detalle de la solicitud comunitaria"
          title={selectedRequest.title}
          accentColor={property?.accentColor}
          canEditStatus={canEditSelectedStatus}
          isEditingStatus={showStatusForm}
          onToggleEditStatus={() => toggleStatusForm(selectedRequest)}
          editButtonLabel="Cambiar estado"
          readOnlyHint={
            !isAdmin && isStaffOrAdmin && selectedRequest.status === 'resolved'
              ? 'Resuelta · solo administrador puede reabrir'
              : undefined
          }
          canDelete={isAdmin}
          onDelete={() => handleDeleteRequest(selectedRequest)}
          onClose={() => setSelectedId(null)}
          metadata={
            <>
              <span className={statusText[selectedRequest.status]}>
                {REQUEST_STATUS_LABEL[selectedRequest.status]}
              </span>
              {selectedRequest.pollEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-indigo-700">
                    {selectedRequest.status === 'resolved' ? 'Encuesta cerrada' : 'Encuesta activa'}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatCommunityCategory(selectedRequest.category)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Unidad {selectedRequest.unitNumber}</span>
              <span aria-hidden="true">·</span>
              <span>Propuesto por {selectedRequest.createdByName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDateTime(selectedRequest.createdAt)}</span>
            </>
          }
          editForm={
            <form
              onSubmit={(e) => handleSaveStatusUpdate(e, selectedRequest)}
              className="space-y-4"
            >
              {statusError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                  {statusError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nuevo estado de la solicitud
                </label>
                <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                  {([
                    { value: 'open', label: 'Abierta' },
                    { value: 'in_progress', label: 'En revisión' },
                    { value: 'resolved', label: 'Resuelta (Cerrar encuesta)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraftStatus(opt.value)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        draftStatus === opt.value
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nota de seguimiento (opcional · se publicará en comentarios)
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.TICKET_COMMENT_MAX}
                  value={draftStatusNote}
                  onChange={(e) => setDraftStatusNote(e.target.value)}
                  placeholder="Comparte el motivo del cambio o los siguientes pasos con la comunidad..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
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
          {/* Description & Attachment */}
          <div className="space-y-3">
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {selectedRequest.description}
            </p>
            {selectedRequest.attachment && (
              <div className="pt-2">
                <div className="text-xs font-medium text-slate-500 mb-1">Archivo adjunto</div>
                <AttachmentDisplay attachment={selectedRequest.attachment} />
              </div>
            )}
          </div>

          {/* Interactive Poll */}
          {selectedRequest.pollEnabled && selectedRequest.pollOptions.length >= 2 && (
            <div className="pt-5 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <BarChart3 className="h-4 w-4 text-slate-600 shrink-0" />
                  <span>{selectedRequest.pollQuestion || selectedRequest.title}</span>
                </div>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {selectedVotes.length}{' '}
                  {selectedVotes.length === 1 ? 'voto' : 'votos'}
                  {selectedRequest.status === 'resolved'
                    ? ' · Encuesta cerrada'
                    : ' · Haz clic en una opción para votar'}
                </span>
              </div>

              <div className="space-y-2">
                {selectedRequest.pollOptions.map((optionLabel, idx) => {
                  const optionVotes = selectedVotes.filter((v) => v.optionIndex === idx).length;
                  const pct =
                    selectedVotes.length > 0
                      ? Math.round((optionVotes / selectedVotes.length) * 100)
                      : 0;
                  const isSelected = selectedMyVote?.optionIndex === idx;
                  const isPollClosed = selectedRequest.status === 'resolved';
                  const isBusy = votingRequestId === selectedRequest.id;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isPollClosed || isBusy}
                      onClick={() => handleVote(selectedRequest, idx)}
                      className={`relative w-full text-left rounded-lg border overflow-hidden transition-colors ${
                        isPollClosed
                          ? 'cursor-default border-slate-200 bg-white'
                          : isSelected
                          ? 'border-slate-900 bg-white cursor-pointer'
                          : 'border-slate-200 bg-white hover:border-slate-400 cursor-pointer'
                      }`}
                    >
                      <div
                        className="absolute inset-y-0 left-0 transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: isSelected
                            ? `${property?.accentColor || '#1e293b'}22`
                            : '#f1f5f9',
                        }}
                      />
                      <div className="relative px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                            style={
                              isSelected && property?.accentColor
                                ? {
                                    backgroundColor: property.accentColor,
                                    borderColor: property.accentColor,
                                  }
                                : undefined
                            }
                          >
                            {isSelected && <Check className="h-2.5 w-2.5" />}
                          </span>
                          <span
                            className={`text-sm truncate ${
                              isSelected ? 'font-semibold text-slate-900' : 'text-slate-700'
                            }`}
                          >
                            {optionLabel}
                          </span>
                          {isSelected && (
                            <span className="text-[11px] font-medium text-slate-500 shrink-0">
                              (Tu voto)
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                          <span className="text-slate-500">
                            {optionVotes} {optionVotes === 1 ? 'voto' : 'votos'}
                          </span>
                          <span className="font-semibold text-slate-900 w-9 text-right">
                            {pct}%
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Community Comments */}
          <div className="pt-5 border-t border-slate-100 space-y-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <MessageSquare className="h-3.5 w-3.5 text-slate-500" />
              <span>
                Comentarios de la comunidad ({selectedComments.length})
              </span>
            </div>

            {loadingComments[selectedRequest.id] ? (
              <div className="text-xs text-slate-400">Cargando comentarios...</div>
            ) : selectedComments.length === 0 ? (
              <div className="text-xs text-slate-400">
                Aún no hay comentarios. Comparte tu opinión con la comunidad abajo.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {selectedComments.map((c) => {
                  const canDeleteComment = isAdmin || c.authorUid === memberUid;
                  return (
                    <div
                      key={c.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500">
                          <span className="font-semibold text-slate-900">{c.authorName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-600">
                            {formatRole(c.authorRole)}
                          </span>
                          {c.authorUnit && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                Unidad {c.authorUnit}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatDateTime(c.createdAt)}</span>
                        </div>
                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                          {c.body}
                        </p>
                      </div>

                      {canDeleteComment && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(selectedRequest, c.id)}
                          className="p-1 text-slate-300 hover:text-red-600 transition-colors cursor-pointer shrink-0"
                          title="Eliminar comentario"
                          aria-label="Eliminar comentario"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={(e) => handlePostComment(e, selectedRequest)}
              className="flex items-start gap-2 pt-2"
            >
              <input
                type="text"
                maxLength={FIELD_LIMITS.TICKET_COMMENT_MAX}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Escribe un comentario para la comunidad..."
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <button
                type="submit"
                disabled={postingCommentId === selectedRequest.id || !commentDraft.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                style={{ backgroundColor: property?.accentColor }}
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {postingCommentId === selectedRequest.id ? 'Enviando...' : 'Comentar'}
                </span>
              </button>
            </form>
          </div>
        </DetailPanelShell>
      )}
    </div>
  );
};
