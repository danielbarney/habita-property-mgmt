import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  Paperclip,
  Plus,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import {
  createPayment,
  reviewPaymentReceipt,
  submitPaymentReceipt,
  subscribeToPropertyPayments,
  updatePaymentStatus,
} from '../services/propertyService';
import {
  FIELD_LIMITS,
  PaymentDoc,
  PaymentStatus,
  PendingAttachment,
  UnitDoc,
} from '../types/models';
import { AttachmentDisplay, AttachmentInput } from '../components/AttachmentViewer';
import { DetailPanelShell } from '../components/DetailPanelShell';
import { formatMonthLabel, PAYMENT_STATUS_LABEL } from '../lib/esLabels';

const statusColor: Record<PaymentStatus, string> = {
  paid: 'text-emerald-700 font-medium',
  in_review: 'text-sky-700 font-semibold',
  pending: 'text-amber-700 font-medium',
  overdue: 'text-red-700 font-semibold',
};

function formatDateTime(ts: PaymentDoc['receiptSubmittedAt']): string {
  if (!ts) return '';
  try {
    return ts.toDate().toLocaleString('es-MX', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const PaymentsPage: React.FC = () => {
  const { propertyId, property, member, role, isAdmin, isStaffOrAdmin } = useProperty();
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [units, setUnits] = useState<UnitDoc[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(true);

  // Filtros de cuotas (por mes y estado)
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | PaymentStatus>('all');

  // Formulario de registro de cuota (Admin / Personal)
  const [showDuesForm, setShowDuesForm] = useState(false);
  const [duesError, setDuesError] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [duesAmount, setDuesAmount] = useState(420);
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<'pending' | 'paid' | 'overdue'>('pending');
  const [submittingDues, setSubmittingDues] = useState(false);

  // Subida de comprobante SPEI (Residente)
  const [uploadTargetPayment, setUploadTargetPayment] = useState<PaymentDoc | null>(null);
  const [speiFile, setSpeiFile] = useState<PendingAttachment | null>(null);
  const [speiNote, setSpeiNote] = useState('');
  const [speiError, setSpeiError] = useState<string | null>(null);
  const [submittingSpei, setSubmittingSpei] = useState(false);

  // Revisión de comprobantes SPEI (Admin / Personal)
  const [reviewingPaymentId, setReviewingPaymentId] = useState<string | null>(null);
  const [rejectingPaymentId, setRejectingPaymentId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [inspectPayment, setInspectPayment] = useState<PaymentDoc | null>(null);
  const [mobilePaymentId, setMobilePaymentId] = useState<string | null>(null);

  const memberUid = member?.uid ?? '';
  const memberUnit = member?.unitNumber ?? '';
  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (!propertyId || !memberUid) return;
    setLoadingPayments(true);

    const unsubPayments = subscribeToPropertyPayments(
      propertyId,
      {
        isStaffOrAdmin,
        memberUid,
        memberUnit,
        role,
        staffLimit: 200,
      },
      (list) => {
        setPayments(list);
        setLoadingPayments(false);
      }
    );

    let unsubUnits = () => {};
    if (isStaffOrAdmin) {
      const unitsPath = `properties/${propertyId}/units`;
      unsubUnits = onSnapshot(
        query(collection(db, 'properties', propertyId, 'units'), limit(100)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitDoc));
          list.sort((a, b) =>
            (a.unitNumber || '').localeCompare(b.unitNumber || '', undefined, { numeric: true })
          );
          setUnits(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, unitsPath)
      );
    }

    return () => {
      unsubPayments();
      unsubUnits();
    };
  }, [propertyId, memberUid, memberUnit, role, isStaffOrAdmin]);

  // Mantener sincronizado el modal de inspección en tiempo real
  useEffect(() => {
    if (!inspectPayment) return;
    const latest = payments.find((p) => p.id === inspectPayment.id);
    if (latest) {
      setInspectPayment(latest);
    } else {
      setInspectPayment(null);
    }
  }, [payments, inspectPayment]);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    payments.forEach((p) => {
      if (p.dueDate && p.dueDate.length >= 7) {
        months.add(p.dueDate.slice(0, 7));
      }
    });
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [payments]);

  const monthFilteredPayments = useMemo(
    () =>
      selectedMonth === 'all'
        ? payments
        : payments.filter((p) => p.dueDate.startsWith(selectedMonth)),
    [payments, selectedMonth]
  );

  const visiblePayments = useMemo(
    () =>
      filterStatus === 'all'
        ? monthFilteredPayments
        : monthFilteredPayments.filter((p) => p.status === filterStatus),
    [monthFilteredPayments, filterStatus]
  );

  const mobileSelectedPayment = useMemo(
    () => (mobilePaymentId ? payments.find((p) => p.id === mobilePaymentId) ?? null : null),
    [payments, mobilePaymentId]
  );

  const groupedByMonth = useMemo(() => {
    const map = new Map<string, PaymentDoc[]>();
    for (const p of visiblePayments) {
      const key = p.dueDate.slice(0, 7) || 'sin-fecha';
      const arr = map.get(key) || [];
      arr.push(p);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [visiblePayments]);

  const inReviewPayments = useMemo(
    () => payments.filter((p) => p.status === 'in_review'),
    [payments]
  );

  const paidInScope = monthFilteredPayments.filter((p) => p.status === 'paid');
  const pendingOrOverdueInScope = monthFilteredPayments.filter(
    (p) => p.status === 'pending' || p.status === 'overdue'
  );
  const inReviewInScope = monthFilteredPayments.filter((p) => p.status === 'in_review');

  const totalPaid = paidInScope.reduce((sum, p) => sum + p.amount, 0);
  const totalOutstanding = pendingOrOverdueInScope.reduce((sum, p) => sum + p.amount, 0);
  const totalInReview = inReviewInScope.reduce((sum, p) => sum + p.amount, 0);

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === selectedUnitId) || null,
    [units, selectedUnitId]
  );

  const handleSelectUnitForDues = (nextUnitId: string) => {
    setSelectedUnitId(nextUnitId);
    const chosen = units.find((u) => u.id === nextUnitId);
    if (chosen) {
      setDuesAmount(chosen.monthlyHoaDues ?? chosen.monthlyRent ?? 420);
    }
  };

  const handleCreateDues = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) {
      setDuesError('Selecciona una unidad para registrar la cuota.');
      return;
    }
    const primaryUid = selectedUnit.ownerUid || selectedUnit.residentUid || '';
    if (!primaryUid) {
      setDuesError('La unidad seleccionada debe tener al menos un miembro vinculado.');
      return;
    }
    setDuesError(null);
    setSubmittingDues(true);
    try {
      await createPayment(propertyId, {
        unitNumber: selectedUnit.unitNumber,
        residentUid: primaryUid,
        ownerUid: selectedUnit.ownerUid || '',
        tenantUid: selectedUnit.residentUid || '',
        amount: Number(duesAmount),
        dueDate,
        status,
      });
      setSelectedUnitId('');
      setShowDuesForm(false);
    } catch (err: unknown) {
      setDuesError(
        toFriendlyAppError(err, 'No pudimos registrar el cobro de cuota. Intenta de nuevo.')
      );
    } finally {
      setSubmittingDues(false);
    }
  };

  const openSpeiUploadModal = (payment: PaymentDoc) => {
    setUploadTargetPayment(payment);
    setSpeiFile(null);
    setSpeiNote(payment.receiptNote || '');
    setSpeiError(null);
  };

  const closeSpeiUploadModal = () => {
    if (submittingSpei) return;
    if (speiFile?.previewUrl) {
      URL.revokeObjectURL(speiFile.previewUrl);
    }
    setUploadTargetPayment(null);
    setSpeiFile(null);
    setSpeiNote('');
    setSpeiError(null);
  };

  const handleSubmitSpeiReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadTargetPayment || !member) return;
    if (!speiFile) {
      setSpeiError('Adjunta tu comprobante de transferencia SPEI (PDF o imagen) antes de enviar.');
      return;
    }

    setSpeiError(null);
    setSubmittingSpei(true);
    try {
      await submitPaymentReceipt(propertyId, uploadTargetPayment.id, {
        residentUid: member.uid,
        submittedByName: member.name,
        receiptFile: speiFile,
        receiptNote: speiNote,
        previousReceipt: uploadTargetPayment.receipt,
      });
      if (speiFile.previewUrl) {
        URL.revokeObjectURL(speiFile.previewUrl);
      }
      setUploadTargetPayment(null);
      setSpeiFile(null);
      setSpeiNote('');
    } catch (err: unknown) {
      setSpeiError(
        toFriendlyAppError(
          err,
          'No pudimos subir tu comprobante SPEI. Verifica tu conexión e intenta de nuevo.'
        )
      );
    } finally {
      setSubmittingSpei(false);
    }
  };

  const handleApprovePayment = async (payment: PaymentDoc) => {
    if (!member) return;
    setReviewError(null);
    setReviewingPaymentId(payment.id);
    try {
      await reviewPaymentReceipt(propertyId, payment.id, {
        decision: 'approve',
        reviewerName: member.name,
      });
      if (rejectingPaymentId === payment.id) {
        setRejectingPaymentId(null);
        setRejectReason('');
      }
    } catch (err: unknown) {
      setReviewError(
        toFriendlyAppError(err, 'No pudimos marcar el pago como completado. Intenta de nuevo.')
      );
    } finally {
      setReviewingPaymentId(null);
    }
  };

  const handleRejectPayment = async (payment: PaymentDoc) => {
    if (!member) return;
    setReviewError(null);
    setReviewingPaymentId(payment.id);
    const fallbackStatus: 'pending' | 'overdue' =
      payment.dueDate < todayIso ? 'overdue' : 'pending';
    try {
      await reviewPaymentReceipt(propertyId, payment.id, {
        decision: 'reject',
        rejectStatus: fallbackStatus,
        reviewNote: rejectReason,
        reviewerName: member.name,
      });
      setRejectingPaymentId(null);
      setRejectReason('');
    } catch (err: unknown) {
      setReviewError(
        toFriendlyAppError(err, 'No pudimos devolver el comprobante. Intenta de nuevo.')
      );
    } finally {
      setReviewingPaymentId(null);
    }
  };

  const handleDropdownStatusChange = async (payment: PaymentDoc, nextStatus: PaymentStatus) => {
    if (!member) return;
    setReviewError(null);
    try {
      if (payment.status === 'in_review' && nextStatus === 'paid') {
        await reviewPaymentReceipt(propertyId, payment.id, {
          decision: 'approve',
          reviewerName: member.name,
        });
      } else {
        await updatePaymentStatus(propertyId, payment.id, nextStatus);
      }
    } catch (err: unknown) {
      setReviewError(
        toFriendlyAppError(err, 'No pudimos actualizar el estado del pago. Intenta de nuevo.')
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isStaffOrAdmin ? 'Cuotas de Mantenimiento' : 'Mis Cuotas de Mantenimiento'}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isStaffOrAdmin
              ? 'Consulta el listado mensual de cuotas por unidad y valida los comprobantes SPEI recibidos.'
              : 'Revisa tus cuotas mensuales y sube tu comprobante de transferencia SPEI para solicitar la validación de pago.'}
          </p>
        </div>

        {isStaffOrAdmin && (
          <button
            type="button"
            onClick={() => setShowDuesForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 whitespace-nowrap self-start cursor-pointer"
            style={{ backgroundColor: property?.accentColor }}
          >
            <Plus className="h-4 w-4" />
            <span>Registrar cuota</span>
          </button>
        )}
      </div>

      {/* Resumen de cuotas (solo cuotas, sin reportes de egresos) */}
      <section className="bg-white rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {selectedMonth === 'all'
              ? isStaffOrAdmin
                ? 'Cuotas pagadas'
                : 'Mis cuotas pagadas'
              : `Pagado en ${formatMonthLabel(selectedMonth)}`}
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1.5 font-mono tabular-nums">
            ${totalPaid.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {paidInScope.length} {paidInScope.length === 1 ? 'cuota liquidada' : 'cuotas liquidadas'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Pendiente o vencido</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 font-mono tabular-nums">
            ${totalOutstanding.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {pendingOrOverdueInScope.length}{' '}
            {pendingOrOverdueInScope.length === 1 ? 'cuota por cubrir' : 'cuotas por cubrir'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Comprobantes SPEI en revisión</div>
          <div className="text-2xl font-bold text-sky-700 mt-1.5 font-mono tabular-nums">
            {inReviewInScope.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            ${totalInReview.toLocaleString()} pendiente de validación
          </div>
        </div>
      </section>

      {reviewError && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700 flex items-center justify-between gap-3">
          <span>{reviewError}</span>
          <button
            type="button"
            onClick={() => setReviewError(null)}
            className="text-red-500 hover:text-red-700 cursor-pointer"
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Panel de revisión de comprobantes SPEI para Administrador y Personal */}
      {isStaffOrAdmin && inReviewPayments.length > 0 && (
        <section className="bg-white rounded-xl border border-slate-200 border-l-4 border-l-sky-600 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-sky-50/40">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-700 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                Pagos SPEI por revisar ({inReviewPayments.length})
              </h2>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Verifica el comprobante de transferencia bancaria enviado por cada residente y marca la
              cuota como pagada.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {inReviewPayments.map((p) => {
              const isBusy = reviewingPaymentId === p.id;
              const isRejecting = rejectingPaymentId === p.id;
              return (
                <div key={p.id} className="p-5 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                          Unidad {p.unitNumber}
                        </span>
                        <span className="text-base font-bold text-slate-900 font-mono tabular-nums">
                          ${p.amount.toLocaleString()}
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {formatMonthLabel(p.dueDate.slice(0, 7))} ({p.dueDate})
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Enviado por{' '}
                        <span className="font-medium text-slate-700">
                          {p.receiptSubmittedByName || 'Residente'}
                        </span>
                        {p.receiptSubmittedAt && (
                          <span> · {formatDateTime(p.receiptSubmittedAt)}</span>
                        )}
                      </div>
                      {p.receiptNote && (
                        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                          <span className="font-medium text-slate-900">
                            Referencia / nota SPEI:
                          </span>{' '}
                          {p.receiptNote}
                        </div>
                      )}
                      {p.receipt && <AttachmentDisplay attachment={p.receipt} />}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleApprovePayment(p)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{isBusy ? 'Procesando...' : 'Marcar como pagado'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          if (isRejecting) {
                            setRejectingPaymentId(null);
                            setRejectReason('');
                          } else {
                            setRejectingPaymentId(p.id);
                            setRejectReason('');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5 text-slate-500" />
                        <span>Devolver</span>
                      </button>
                    </div>
                  </div>

                  {isRejecting && (
                    <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3.5 space-y-2.5">
                      <label className="block text-xs font-medium text-amber-900">
                        Motivo de devolución para el residente (opcional)
                      </label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.PAYMENT_NOTE_MAX}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Ej. Comprobante ilegible, clave de rastreo no coincide o monto incompleto"
                        className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg text-slate-900"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingPaymentId(null);
                            setRejectReason('');
                          }}
                          className="px-3 py-1.5 text-xs text-slate-600 hover:bg-white rounded-md cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRejectPayment(p)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? 'Devolviendo...' : 'Confirmar devolución'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Formulario para registrar cuota */}
      {isStaffOrAdmin && showDuesForm && (
        <form
          onSubmit={handleCreateDues}
          className="bg-white rounded-xl border border-slate-200 p-6 grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          {duesError && (
            <div className="sm:col-span-3 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
              {duesError}
            </div>
          )}
          {units.length > 0 ? (
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
              <select
                required
                value={selectedUnitId}
                onChange={(e) => handleSelectUnitForDues(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Selecciona una unidad...</option>
                {units.map((u) => {
                  const primaryUid = u.ownerUid || u.residentUid;
                  const membersSummary = [
                    u.ownerName ? `Dueño: ${u.ownerName}` : null,
                    u.residentName ? `Inquilino: ${u.residentName}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <option key={u.id} value={u.id} disabled={!primaryUid}>
                      Unidad {u.unitNumber}
                      {membersSummary ? ` — ${membersSummary}` : ' — Sin asignar'} ($
                      {(u.monthlyHoaDues ?? u.monthlyRent ?? 0).toLocaleString()}/mes)
                    </option>
                  );
                })}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                La cuota se asigna por unidad y será visible en el portal tanto para el dueño como
                para el inquilino vinculados.
              </p>
            </div>
          ) : (
            <div className="sm:col-span-3 rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-600">
              Agrega una unidad vinculada a un miembro en la sección{' '}
              <Link
                to={`/p/${propertyId}/units`}
                className="font-medium text-slate-900 underline underline-offset-2"
              >
                Unidades
              </Link>{' '}
              antes de registrar cuotas.
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Monto de cuota ($)
            </label>
            <input
              type="number"
              required
              min={0}
              max={1000000}
              value={duesAmount}
              onChange={(e) => setDuesAmount(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fecha de cobro</label>
            <input
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'pending' | 'paid' | 'overdue')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="pending">Pendiente</option>
              <option value="paid">Pagado</option>
              <option value="overdue">Vencido</option>
            </select>
          </div>
          <div className="sm:col-span-3 flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowDuesForm(false)}
              className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submittingDues || units.length === 0 || !selectedUnitId}
              className="px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: property?.accentColor }}
            >
              {submittingDues ? 'Guardando...' : 'Guardar cuota'}
            </button>
          </div>
        </form>
      )}

      {/* Barra de filtros: Mes + Estado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(['all', 'in_review', 'pending', 'overdue', 'paid'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filterStatus === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'all'
                ? 'Todos'
                : st === 'in_review' && inReviewInScope.length > 0
                ? `${PAYMENT_STATUS_LABEL[st]} (${inReviewInScope.length})`
                : PAYMENT_STATUS_LABEL[st]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
          <select
            aria-label="Filtrar cuotas por mes"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800"
          >
            <option value="all">Todos los meses ({availableMonths.length})</option>
            {availableMonths.map((monthKey) => (
              <option key={monthKey} value={monthKey}>
                {formatMonthLabel(monthKey)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Lista de cuotas agrupadas por mes */}
      {loadingPayments ? (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 px-5 animate-pulse bg-slate-50/40" />
          ))}
        </div>
      ) : groupedByMonth.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 px-6 py-12 text-center">
          <CreditCard className="h-8 w-8 text-slate-300 mx-auto mb-2.5" />
          <div className="text-sm font-medium text-slate-900">
            No se encontraron registros de cuotas
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {isStaffOrAdmin
              ? 'Registra las cuotas mensuales para dar seguimiento a cada unidad.'
              : 'Los estados de cuenta de cuotas asignados a tu unidad aparecerán aquí por mes.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByMonth.map(([monthKey, monthPayments]) => {
            const monthPaid = monthPayments
              .filter((p) => p.status === 'paid')
              .reduce((sum, p) => sum + p.amount, 0);
            const monthTotal = monthPayments.reduce((sum, p) => sum + p.amount, 0);

            return (
              <section
                key={monthKey}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">
                      {formatMonthLabel(monthKey)}
                    </h2>
                    <span className="text-xs text-slate-500">
                      · {monthPayments.length}{' '}
                      {monthPayments.length === 1 ? 'cuota' : 'cuotas'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    Pagado: <span className="font-semibold text-emerald-700">${monthPaid.toLocaleString()}</span>{' '}
                    / ${monthTotal.toLocaleString()}
                  </div>
                </div>

                <div className="overflow-hidden">
                  <table className="w-full table-fixed md:table-auto text-sm text-left">
                    <thead className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-3.5 sm:px-5 py-3">Unidad</th>
                        <th className="hidden lg:table-cell px-4 lg:px-5 py-3">Fecha de cobro</th>
                        <th className="hidden md:table-cell px-4 lg:px-5 py-3 text-right">Cuota</th>
                        <th className="px-2.5 sm:px-5 py-3 w-24 sm:w-28 md:w-auto text-right md:text-left">
                          Estado
                        </th>
                        <th className="hidden md:table-cell px-4 lg:px-5 py-3">Comprobante SPEI</th>
                        {isStaffOrAdmin && (
                          <th className="hidden md:table-cell px-4 lg:px-5 py-3 text-right">
                            Conciliar
                          </th>
                        )}
                        <th className="md:hidden pl-1 pr-3 py-3 w-8" aria-label="Ver detalle" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthPayments.map((p) => {
                        const isAssignedToUnit =
                          p.residentUid === memberUid ||
                          p.ownerUid === memberUid ||
                          p.tenantUid === memberUid ||
                          (Boolean(memberUnit) && p.unitNumber === memberUnit);
                        const canUploadSpei =
                          isAssignedToUnit && (p.status === 'pending' || p.status === 'overdue');
                        const canReplaceSpei = isAssignedToUnit && p.status === 'in_review';
                        const canMutate = isAdmin || (isStaffOrAdmin && p.status !== 'paid');
                        const isMobileSelected = mobileSelectedPayment?.id === p.id;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => {
                              if (window.matchMedia('(max-width: 767px)').matches) {
                                setMobilePaymentId(p.id);
                              }
                            }}
                            className={`cursor-pointer md:cursor-default transition-colors ${
                              isMobileSelected ? 'bg-slate-100/90 md:bg-transparent' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="px-3.5 sm:px-5 py-3.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold text-slate-900 font-mono tabular-nums truncate">
                                  Unidad {p.unitNumber}
                                </span>
                                {p.receipt && (
                                  <Paperclip
                                    className="md:hidden h-3.5 w-3.5 text-slate-400 shrink-0"
                                    aria-label="Tiene comprobante SPEI"
                                  />
                                )}
                              </div>
                              <div className="md:hidden text-xs text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                                ${p.amount.toLocaleString()} · {p.dueDate}
                              </div>
                              <div className="hidden md:block lg:hidden text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                {p.dueDate}
                              </div>
                            </td>
                            <td className="hidden lg:table-cell px-4 lg:px-5 py-3.5 text-slate-600 font-mono tabular-nums whitespace-nowrap">
                              {p.dueDate}
                            </td>
                            <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                              ${p.amount.toLocaleString()}
                            </td>
                            <td className="px-2.5 sm:px-5 py-3.5 text-right md:text-left">
                              <div className={`text-xs whitespace-nowrap ${statusColor[p.status]}`}>
                                {PAYMENT_STATUS_LABEL[p.status]}
                              </div>
                              {p.status !== 'paid' && p.reviewNote && (
                                <div className="hidden md:block text-[11px] text-amber-700 mt-0.5 max-w-xs">
                                  Devuelto: {p.reviewNote}
                                </div>
                              )}
                              {p.status === 'paid' && p.reviewedByName && (
                                <div className="hidden md:block text-[11px] text-slate-400 mt-0.5">
                                  Validado por {p.reviewedByName}
                                </div>
                              )}
                            </td>
                            <td className="hidden md:table-cell px-4 lg:px-5 py-3.5">
                              <div className="flex flex-wrap items-center gap-2">
                                {canUploadSpei && (
                                  <button
                                    type="button"
                                    onClick={() => openSpeiUploadModal(p)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-medium transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
                                    style={{ backgroundColor: property?.accentColor || '#1e293b' }}
                                  >
                                    <Upload className="h-3.5 w-3.5" />
                                    <span>Subir comprobante</span>
                                  </button>
                                )}
                                {p.receipt && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectPayment(p)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap cursor-pointer"
                                  >
                                    <FileText className="h-3.5 w-3.5 text-slate-500" />
                                    <span>Ver comprobante</span>
                                  </button>
                                )}
                                {canReplaceSpei && (
                                  <button
                                    type="button"
                                    onClick={() => openSpeiUploadModal(p)}
                                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap cursor-pointer"
                                  >
                                    Actualizar
                                  </button>
                                )}
                                {!canUploadSpei && !p.receipt && (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </div>
                            </td>
                            {isStaffOrAdmin && (
                              <td className="hidden md:table-cell px-4 lg:px-5 py-3.5 text-right whitespace-nowrap">
                                {canMutate ? (
                                  <div className="inline-flex items-center justify-end gap-2">
                                    {p.status === 'in_review' && (
                                      <button
                                        type="button"
                                        disabled={reviewingPaymentId === p.id}
                                        onClick={() => handleApprovePayment(p)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                                      >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        <span>Aprobar</span>
                                      </button>
                                    )}
                                    <select
                                      aria-label={`Estado de pago de la unidad ${p.unitNumber} con vencimiento ${p.dueDate}`}
                                      value={p.status}
                                      onChange={(e) =>
                                        handleDropdownStatusChange(
                                          p,
                                          e.target.value as PaymentStatus
                                        )
                                      }
                                      className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                                    >
                                      <option value="paid">Pagado</option>
                                      {p.status === 'in_review' && (
                                        <option value="in_review">En revisión</option>
                                      )}
                                      <option value="pending">Pendiente</option>
                                      <option value="overdue">Vencido</option>
                                    </select>
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">
                                    Liquidado (solo administrador)
                                  </span>
                                )}
                              </td>
                            )}
                            <td className="md:hidden pl-1 pr-3 py-3.5 text-right text-slate-400">
                              <ChevronRight className="h-4 w-4 inline-block" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
          <p className="md:hidden text-xs text-slate-500 px-1">
            Toca cualquier cuota para ver detalles, comprobante SPEI o conciliar el pago.
          </p>
        </div>
      )}

      {/* Hoja inferior móvil: Detalle y gestión de cuota */}
      {mobileSelectedPayment && (() => {
        const p = mobileSelectedPayment;
        const isAssignedToUnit =
          p.residentUid === memberUid ||
          p.ownerUid === memberUid ||
          p.tenantUid === memberUid ||
          (Boolean(memberUnit) && p.unitNumber === memberUnit);
        const canUploadSpei =
          isAssignedToUnit && (p.status === 'pending' || p.status === 'overdue');
        const canReplaceSpei = isAssignedToUnit && p.status === 'in_review';
        const canMutate = isAdmin || (isStaffOrAdmin && p.status !== 'paid');
        const isBusy = reviewingPaymentId === p.id;
        const isRejecting = rejectingPaymentId === p.id;

        return (
          <DetailPanelShell
            mobileOnly
            selectedKey={p.id}
            ariaLabel={`Detalle de cuota de la Unidad ${p.unitNumber}`}
            title={`Unidad ${p.unitNumber}`}
            accentColor={property?.accentColor}
            onClose={() => setMobilePaymentId(null)}
            metadata={
              <>
                <span className={statusColor[p.status]}>{PAYMENT_STATUS_LABEL[p.status]}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  ${p.amount.toLocaleString()}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{p.dueDate}</span>
              </>
            }
          >
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs">
              <div>
                <div className="text-slate-500">Periodo</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {formatMonthLabel(p.dueDate.slice(0, 7))}
                </div>
              </div>
              <div className="text-right">
                <div className="text-slate-500">Cuota mensual</div>
                <div className="font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  ${p.amount.toLocaleString()}
                </div>
              </div>
            </div>

            {p.status !== 'paid' && p.reviewNote && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                <span className="font-semibold">Devuelto:</span> {p.reviewNote}
              </div>
            )}

            {p.status === 'paid' && p.reviewedByName && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
                Validado por <span className="font-semibold">{p.reviewedByName}</span>
                {p.reviewedAt ? ` · ${formatDateTime(p.reviewedAt)}` : ''}
              </div>
            )}

            {/* Comprobante SPEI */}
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-700">Comprobante SPEI</div>
              {p.receiptSubmittedByName && (
                <div className="text-xs text-slate-500">
                  Enviado por{' '}
                  <span className="font-medium text-slate-800">{p.receiptSubmittedByName}</span>
                  {p.receiptSubmittedAt && <span> · {formatDateTime(p.receiptSubmittedAt)}</span>}
                </div>
              )}
              {p.receiptNote && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                  <span className="font-medium text-slate-900">Referencia SPEI:</span>{' '}
                  {p.receiptNote}
                </div>
              )}
              {p.receipt ? (
                <AttachmentDisplay attachment={p.receipt} />
              ) : (
                <p className="text-xs text-slate-500">Aún no se ha adjuntado comprobante SPEI.</p>
              )}

              {(canUploadSpei || canReplaceSpei) && (
                <button
                  type="button"
                  onClick={() => {
                    setMobilePaymentId(null);
                    openSpeiUploadModal(p);
                  }}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
                  style={{ backgroundColor: property?.accentColor || '#1e293b' }}
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {canReplaceSpei ? 'Actualizar comprobante SPEI' : 'Subir comprobante SPEI'}
                  </span>
                </button>
              )}
            </div>

            {/* Conciliación (Admin / Personal) */}
            {isStaffOrAdmin && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="text-xs font-semibold text-slate-700">Conciliación de pago</div>
                {canMutate ? (
                  <>
                    {p.status === 'in_review' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApprovePayment(p)}
                          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>{isBusy ? 'Procesando...' : 'Marcar como pagado'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (isRejecting) {
                              setRejectingPaymentId(null);
                              setRejectReason('');
                            } else {
                              setRejectingPaymentId(p.id);
                              setRejectReason('');
                            }
                          }}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle className="h-4 w-4 text-slate-500" />
                          <span>Devolver</span>
                        </button>
                      </div>
                    )}

                    {isRejecting && (
                      <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 space-y-2.5">
                        <label className="block text-xs font-medium text-amber-900">
                          Motivo de devolución (opcional)
                        </label>
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.PAYMENT_NOTE_MAX}
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Ej. Comprobante ilegible o monto incompleto"
                          className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg text-slate-900"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingPaymentId(null);
                              setRejectReason('');
                            }}
                            className="px-3 py-2 text-xs text-slate-600 hover:bg-white rounded-md cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRejectPayment(p)}
                            className="px-3 py-2 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? 'Devolviendo...' : 'Confirmar devolución'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Cambiar estado manualmente
                      </label>
                      <select
                        aria-label={`Estado de pago de la unidad ${p.unitNumber}`}
                        value={p.status}
                        onChange={(e) =>
                          handleDropdownStatusChange(p, e.target.value as PaymentStatus)
                        }
                        className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-800"
                      >
                        <option value="paid">Pagado</option>
                        {p.status === 'in_review' && (
                          <option value="in_review">En revisión</option>
                        )}
                        <option value="pending">Pendiente</option>
                        <option value="overdue">Vencido</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    Cuota liquidada. Solo un administrador puede modificarla.
                  </p>
                )}
              </div>
            )}
          </DetailPanelShell>
        );
      })()}

      {/* Modal: Subir comprobante SPEI (Residente) */}
      {uploadTargetPayment && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={closeSpeiUploadModal}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Subir comprobante de pago SPEI
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Adjunta tu comprobante bancario para que la administración valide tu pago.
                </p>
              </div>
              <button
                type="button"
                onClick={closeSpeiUploadModal}
                disabled={submittingSpei}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSpeiReceipt} className="p-6 space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">Unidad</div>
                  <div className="font-semibold text-slate-900 font-mono mt-0.5">
                    {uploadTargetPayment.unitNumber}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Fecha de cobro</div>
                  <div className="font-semibold text-slate-900 font-mono mt-0.5">
                    {uploadTargetPayment.dueDate}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500">Monto</div>
                  <div className="font-bold text-slate-900 font-mono mt-0.5">
                    ${uploadTargetPayment.amount.toLocaleString()}
                  </div>
                </div>
              </div>

              {uploadTargetPayment.reviewNote && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  <span className="font-semibold">Nota de la revisión anterior:</span>{' '}
                  {uploadTargetPayment.reviewNote}
                </div>
              )}

              {speiError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700">
                  {speiError}
                </div>
              )}

              <AttachmentInput
                id="spei-receipt-upload"
                label="Comprobante SPEI (PDF, JPG, PNG o WebP)"
                value={speiFile}
                onChange={(next) => {
                  setSpeiError(null);
                  setSpeiFile(next);
                }}
                onError={(msg) => setSpeiError(msg)}
              />

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Clave de rastreo o referencia SPEI (opcional)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.PAYMENT_NOTE_MAX}
                  value={speiNote}
                  onChange={(e) => setSpeiNote(e.target.value)}
                  placeholder="Ej. Clave de rastreo SPEI, banco emisor o folio"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={submittingSpei}
                  onClick={closeSpeiUploadModal}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingSpei || !speiFile}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: property?.accentColor || '#1e293b' }}
                >
                  <Upload className="h-4 w-4" />
                  <span>{submittingSpei ? 'Subiendo...' : 'Enviar a revisión'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Ver y revisar comprobante SPEI */}
      {inspectPayment && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setInspectPayment(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Comprobante SPEI · Unidad {inspectPayment.unitNumber}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cobro {inspectPayment.dueDate} · ${inspectPayment.amount.toLocaleString()} ·{' '}
                  <span className={statusColor[inspectPayment.status]}>
                    {PAYMENT_STATUS_LABEL[inspectPayment.status]}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectPayment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {inspectPayment.receiptSubmittedByName && (
                <div className="text-xs text-slate-500">
                  Enviado por{' '}
                  <span className="font-medium text-slate-800">
                    {inspectPayment.receiptSubmittedByName}
                  </span>
                  {inspectPayment.receiptSubmittedAt && (
                    <span> · {formatDateTime(inspectPayment.receiptSubmittedAt)}</span>
                  )}
                </div>
              )}

              {inspectPayment.receiptNote && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">Referencia / nota SPEI:</span>{' '}
                  {inspectPayment.receiptNote}
                </div>
              )}

              {inspectPayment.reviewNote && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                  <span className="font-semibold">Nota de revisión:</span>{' '}
                  {inspectPayment.reviewNote}
                </div>
              )}

              {inspectPayment.receipt ? (
                <AttachmentDisplay attachment={inspectPayment.receipt} />
              ) : (
                <p className="text-xs text-slate-500">No hay comprobante adjunto.</p>
              )}

              {inspectPayment.status === 'paid' && inspectPayment.reviewedByName && (
                <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2">
                  Pago validado y marcado como completado por {inspectPayment.reviewedByName}
                  {inspectPayment.reviewedAt
                    ? ` · ${formatDateTime(inspectPayment.reviewedAt)}`
                    : ''}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                {isStaffOrAdmin && inspectPayment.status !== 'paid' && (
                  <button
                    type="button"
                    disabled={reviewingPaymentId === inspectPayment.id}
                    onClick={async () => {
                      await handleApprovePayment(inspectPayment);
                      setInspectPayment(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {reviewingPaymentId === inspectPayment.id
                        ? 'Procesando...'
                        : 'Marcar como pagado'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectPayment(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
