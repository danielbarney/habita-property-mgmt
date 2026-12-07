import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowUpRight, BarChart3, Paperclip, Pin } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatMonthLabel,
  formatTicketCategory,
  PRIORITY_LABEL,
  TICKET_STATUS_LABEL,
  TICKET_TYPE_LABEL,
} from '../lib/esLabels';
import { useProperty } from '../contexts/PropertyContext';
import { subscribeToPropertyPayments } from '../services/propertyService';
import { EgressCategoryPieChart } from '../components/EgressCategoryPieChart';
import {
  ComplianceSliceInput,
  HoaCompliancePieChart,
} from '../components/HoaCompliancePieChart';
import {
  AnnouncementDoc,
  CommunityRequestDoc,
  FinancialReportDoc,
  PaymentDoc,
  TicketDoc,
  TicketType,
  UnitDoc,
} from '../types/models';

const priorityTextColor: Record<TicketDoc['priority'], string> = {
  high: 'text-red-700 font-semibold',
  medium: 'text-amber-700 font-medium',
  low: 'text-slate-600',
};

export const DashboardPage: React.FC = () => {
  const { propertyId, property, member, role, isStaffOrAdmin } = useProperty();
  const [tickets, setTickets] = useState<TicketDoc[]>([]);
  const [communityRequests, setCommunityRequests] = useState<CommunityRequestDoc[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [units, setUnits] = useState<UnitDoc[]>([]);
  const [reports, setReports] = useState<FinancialReportDoc[]>([]);

  const memberUid = member?.uid ?? '';
  const memberUnit = member?.unitNumber ?? '';

  useEffect(() => {
    if (!propertyId || !memberUid) return;

    const ticketsPath = `properties/${propertyId}/tickets`;
    const ticketsQuery = isStaffOrAdmin
      ? query(collection(db, 'properties', propertyId, 'tickets'), limit(100))
      : query(
          collection(db, 'properties', propertyId, 'tickets'),
          where('createdBy', '==', memberUid),
          limit(50)
        );
    const unsubTickets = onSnapshot(
      ticketsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as TicketDoc));
        list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setTickets(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, ticketsPath)
    );

    const requestsPath = `properties/${propertyId}/requests`;
    const unsubRequests = onSnapshot(
      query(collection(db, 'properties', propertyId, 'requests'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityRequestDoc));
        list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setCommunityRequests(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, requestsPath)
    );

    const announcementsPath = `properties/${propertyId}/announcements`;
    const unsubAnnouncements = onSnapshot(
      query(collection(db, 'properties', propertyId, 'announcements'), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AnnouncementDoc));
        list.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0);
        });
        setAnnouncements(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, announcementsPath)
    );

    const unsubPayments = subscribeToPropertyPayments(
      propertyId,
      {
        isStaffOrAdmin,
        memberUid,
        memberUnit,
        role,
        staffLimit: 300,
      },
      (list) => {
        setPayments(list);
      }
    );

    let unsubUnits: (() => void) | null = null;
    if (isStaffOrAdmin) {
      const unitsPath = `properties/${propertyId}/units`;
      unsubUnits = onSnapshot(
        query(collection(db, 'properties', propertyId, 'units'), limit(200)),
        (snap) => {
          setUnits(snap.docs.map((d) => ({ id: d.id, ...d.data() } as UnitDoc)));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, unitsPath)
      );
    } else {
      setUnits([]);
    }

    const reportsPath = `properties/${propertyId}/financialReports`;
    const reportsQuery = isStaffOrAdmin
      ? query(collection(db, 'properties', propertyId, 'financialReports'), limit(60))
      : query(
          collection(db, 'properties', propertyId, 'financialReports'),
          where('status', '==', 'published'),
          limit(60)
        );
    const unsubReports = onSnapshot(
      reportsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as FinancialReportDoc));
        list.sort((a, b) => (b.month || '').localeCompare(a.month || ''));
        setReports(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, reportsPath)
    );

    return () => {
      unsubTickets();
      unsubRequests();
      unsubAnnouncements();
      unsubPayments();
      unsubUnits?.();
      unsubReports();
    };
  }, [propertyId, memberUid, memberUnit, role, isStaffOrAdmin]);

  const openTickets = tickets.filter((t) => t.status !== 'resolved');
  const openComplaints = openTickets.filter((t) => t.requestType === 'complaint').length;
  const openMaintenance = openTickets.filter(
    (t) => (t.requestType || 'maintenance') === 'maintenance'
  ).length;
  const openCommunityRequests = communityRequests.filter((r) => r.status !== 'resolved');
  const activePollsCount = openCommunityRequests.filter((r) => r.pollEnabled).length;

  const hoaIngress = payments
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + p.amount, 0);
  const hoaOutstanding = payments
    .filter((p) => p.status !== 'paid')
    .reduce((sum, p) => sum + p.amount, 0);
  const overdueCount = payments.filter((p) => p.status === 'overdue').length;
  const inReviewCount = payments.filter((p) => p.status === 'in_review').length;

  const publishedReports = reports.filter((r) => r.status === 'published');
  const draftReportsCount = reports.filter((r) => r.status === 'draft').length;
  const latestPublishedReport = publishedReports[0] || null;

  const hoaCompliance = useMemo(() => {
    if (isStaffOrAdmin) {
      const paymentsByUnit = new Map<string, PaymentDoc[]>();
      units.forEach((u) => {
        const key = (u.unitNumber || '').trim();
        if (key && !paymentsByUnit.has(key)) {
          paymentsByUnit.set(key, []);
        }
      });
      payments.forEach((p) => {
        const key = (p.unitNumber || '').trim();
        if (!key) return;
        const list = paymentsByUnit.get(key) || [];
        list.push(p);
        paymentsByUnit.set(key, list);
      });

      let upToDate = 0;
      let inReviewOnly = 0;
      let pendingOnly = 0;
      let overdue = 0;

      paymentsByUnit.forEach((unitPayments) => {
        if (unitPayments.some((p) => p.status === 'overdue')) {
          overdue += 1;
        } else if (unitPayments.some((p) => p.status === 'pending')) {
          pendingOnly += 1;
        } else if (unitPayments.some((p) => p.status === 'in_review')) {
          inReviewOnly += 1;
        } else {
          upToDate += 1;
        }
      });

      const total = paymentsByUnit.size;
      const slices: ComplianceSliceInput[] = [
        { id: 'up_to_date', label: 'Al corriente', count: upToDate, color: '#059669' },
      ];
      if (inReviewOnly > 0) {
        slices.push({
          id: 'in_review',
          label: 'SPEI en revisión',
          count: inReviewOnly,
          color: '#0284c7',
        });
      }
      if (pendingOnly > 0) {
        slices.push({
          id: 'pending',
          label: 'Pago pendiente',
          count: pendingOnly,
          color: '#d97706',
        });
      }
      if (overdue > 0) {
        slices.push({
          id: 'overdue',
          label: 'Con adeudo vencido',
          count: overdue,
          color: '#dc2626',
        });
      }
      if (inReviewOnly === 0 && pendingOnly === 0 && overdue === 0 && total > 0) {
        slices.push({
          id: 'delinquent_zero',
          label: 'Con saldo pendiente',
          count: 0,
          color: '#cbd5e1',
        });
      }

      return {
        slices,
        totalCount: total,
        upToDateCount: upToDate,
        itemLabelSingular: 'unidad',
        itemLabelPlural: 'unidades',
      };
    }

    const paid = payments.filter((p) => p.status === 'paid').length;
    const inReview = payments.filter((p) => p.status === 'in_review').length;
    const pending = payments.filter((p) => p.status === 'pending').length;
    const overdue = payments.filter((p) => p.status === 'overdue').length;
    const total = payments.length;

    const slices: ComplianceSliceInput[] = [
      { id: 'paid', label: 'Al corriente', count: paid, color: '#059669' },
    ];
    if (inReview > 0) {
      slices.push({ id: 'in_review', label: 'SPEI en revisión', count: inReview, color: '#0284c7' });
    }
    if (pending > 0) {
      slices.push({ id: 'pending', label: 'Pendiente', count: pending, color: '#d97706' });
    }
    if (overdue > 0) {
      slices.push({ id: 'overdue', label: 'Vencida', count: overdue, color: '#dc2626' });
    }
    if (inReview === 0 && pending === 0 && overdue === 0 && total > 0) {
      slices.push({ id: 'pending_zero', label: 'Pendiente', count: 0, color: '#cbd5e1' });
    }

    return {
      slices,
      totalCount: total,
      upToDateCount: paid,
      itemLabelSingular: 'cuota',
      itemLabelPlural: 'cuotas',
    };
  }, [isStaffOrAdmin, units, payments]);

  const latestEgressCategories = useMemo(() => {
    if (!latestPublishedReport) return [] as [string, number][];
    const map = new Map<string, number>();
    (latestPublishedReport.egressItems || []).forEach((item) => {
      const key = item.category || 'Administration';
      map.set(key, (map.get(key) || 0) + (Number.isFinite(item.amount) ? item.amount : 0));
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [latestPublishedReport]);

  const formatCompactCurrency = (amount: number) =>
    `$${amount.toLocaleString('es-MX', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })}`;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isStaffOrAdmin ? property?.name : `Bienvenido, ${member?.name}`}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isStaffOrAdmin
              ? `${property?.address} · Resumen operativo y mantenimiento del condominio`
              : `${property?.name} · ${
                  member?.unitNumber ? `Unidad ${member.unitNumber}` : 'Portal de residente'
                }`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start">
          <Link
            to={`/p/${propertyId}/requests`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <BarChart3 className="h-4 w-4 text-slate-500" />
            <span>
              Solicitudes
              {activePollsCount > 0
                ? ` (${activePollsCount} ${
                    activePollsCount === 1 ? 'encuesta activa' : 'encuestas activas'
                  })`
                : ''}
            </span>
          </Link>
          <Link
            to={`/p/${propertyId}/tickets`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium text-white transition-opacity hover:opacity-90 whitespace-nowrap"
            style={{ backgroundColor: property?.accentColor }}
          >
            <span>{isStaffOrAdmin ? 'Revisar mantenimiento' : 'Reportar mantenimiento o queja'}</span>
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="bg-white rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {isStaffOrAdmin ? 'Mantenimiento y Quejas Abiertos' : 'Mis Reportes Activos'}
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
            {openTickets.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {openMaintenance} mantenimiento · {openComplaints}{' '}
            {openComplaints === 1 ? 'queja' : 'quejas'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {isStaffOrAdmin ? 'Cuotas Cobradas' : 'Mis Cuotas Pagadas'}
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2 font-mono tabular-nums">
            ${hoaIngress.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {payments.filter((p) => p.status === 'paid').length} cuotas liquidadas ·{' '}
            <Link to={`/p/${propertyId}/payments`} className="text-slate-700 hover:underline">
              Ver cuotas
            </Link>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">
            {isStaffOrAdmin ? 'Cuotas Pendientes' : 'Mi Saldo Pendiente'}
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
            ${hoaOutstanding.toLocaleString()}
          </div>
          <div
            className={`text-xs mt-1 tabular-nums ${
              overdueCount > 0
                ? 'text-red-700 font-medium'
                : inReviewCount > 0
                ? 'text-sky-700 font-medium'
                : 'text-slate-500'
            }`}
          >
            {inReviewCount > 0 ? (
              <Link
                to={`/p/${propertyId}/payments`}
                className="text-sky-700 font-medium hover:underline"
              >
                {inReviewCount}{' '}
                {isStaffOrAdmin
                  ? 'SPEI por revisar'
                  : inReviewCount === 1
                  ? 'comprobante SPEI en revisión'
                  : 'comprobantes SPEI en revisión'}
              </Link>
            ) : overdueCount > 0 ? (
              `${overdueCount} ${overdueCount === 1 ? 'cuota vencida' : 'cuotas vencidas'}`
            ) : (
              'Sin atrasos'
            )}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Último Reporte Financiero</div>
          {latestPublishedReport ? (
            <>
              {(() => {
                const opening =
                  typeof latestPublishedReport.openingBalance === 'number' &&
                  Number.isFinite(latestPublishedReport.openingBalance)
                    ? latestPublishedReport.openingBalance
                    : 0;
                const monthlyNet =
                  latestPublishedReport.totalIngress - latestPublishedReport.totalEgress;
                const closing =
                  typeof latestPublishedReport.closingBalance === 'number' &&
                  Number.isFinite(latestPublishedReport.closingBalance)
                    ? latestPublishedReport.closingBalance
                    : opening + monthlyNet;
                return (
                  <div
                    className={`text-2xl font-bold mt-2 font-mono tabular-nums ${
                      closing >= 0 ? 'text-slate-900' : 'text-red-700'
                    }`}
                  >
                    {closing < 0 ? '-' : ''}${Math.abs(closing).toLocaleString()}
                  </div>
                );
              })()}
              <div className="text-xs text-slate-500 mt-1">
                <Link to={`/p/${propertyId}/finance`} className="hover:underline text-slate-700">
                  {formatMonthLabel(latestPublishedReport.month)} (Publicado)
                </Link>
                {isStaffOrAdmin && draftReportsCount > 0 && (
                  <span className="text-amber-700 font-medium">
                    {' '}
                    · {draftReportsCount} {draftReportsCount === 1 ? 'borrador' : 'borradores'}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="text-2xl font-bold text-slate-400 mt-2 font-mono">—</div>
              <div className="text-xs text-slate-500 mt-1">
                {isStaffOrAdmin && draftReportsCount > 0 ? (
                  <Link
                    to={`/p/${propertyId}/finance`}
                    className="text-amber-700 font-medium hover:underline"
                  >
                    {draftReportsCount}{' '}
                    {draftReportsCount === 1 ? 'borrador sin publicar' : 'borradores sin publicar'}
                  </Link>
                ) : (
                  <Link to={`/p/${propertyId}/finance`} className="hover:underline">
                    Sin reportes publicados
                  </Link>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Gráficas de pastel: Cumplimiento de cuotas de mantenimiento y Egresos del último mes */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* 1. Porcentaje de unidades al corriente en cuotas de mantenimiento */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">
                {isStaffOrAdmin
                  ? 'Unidades al corriente en cuotas'
                  : 'Estado de cuotas de mi unidad'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {isStaffOrAdmin
                  ? `Cuotas de mantenimiento · ${hoaCompliance.totalCount} ${
                      hoaCompliance.totalCount === 1 ? 'unidad' : 'unidades'
                    }`
                  : `${memberUnit ? `Unidad ${memberUnit} · ` : ''}Cuotas de mantenimiento`}
              </p>
            </div>
            <Link
              to={`/p/${propertyId}/payments`}
              className="text-xs font-medium hover:underline whitespace-nowrap shrink-0 mt-0.5"
              style={{ color: property?.accentColor }}
            >
              Ver cuotas
            </Link>
          </div>
          <div className="p-6 flex-1 flex flex-col justify-center">
            {hoaCompliance.totalCount === 0 ? (
              <div className="py-8 text-sm text-slate-500 text-center">
                {isStaffOrAdmin
                  ? 'Aún no hay unidades ni cuotas de mantenimiento registradas.'
                  : 'Aún no hay cuotas de mantenimiento registradas para tu unidad.'}
              </div>
            ) : (
              <HoaCompliancePieChart
                slices={hoaCompliance.slices}
                totalCount={hoaCompliance.totalCount}
                upToDateCount={hoaCompliance.upToDateCount}
                itemLabelSingular={hoaCompliance.itemLabelSingular}
                itemLabelPlural={hoaCompliance.itemLabelPlural}
                ariaLabel={
                  isStaffOrAdmin
                    ? 'Gráfica de pastel de porcentaje de unidades al corriente en cuotas de mantenimiento'
                    : 'Gráfica de pastel del estado de cuotas de mantenimiento de mi unidad'
                }
              />
            )}
          </div>
        </div>

        {/* 2. Distribución de egresos del último mes publicado */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">Distribución de egresos</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {latestPublishedReport ? (
                  <>
                    <span className="font-semibold text-slate-800">
                      {formatMonthLabel(latestPublishedReport.month)}
                    </span>{' '}
                    · Último mes publicado
                  </>
                ) : (
                  'Sin reportes financieros publicados'
                )}
              </p>
            </div>
            <Link
              to={
                latestPublishedReport
                  ? `/p/${propertyId}/finance?id=${latestPublishedReport.id}`
                  : `/p/${propertyId}/finance`
              }
              className="text-xs font-medium hover:underline whitespace-nowrap shrink-0 mt-0.5"
              style={{ color: property?.accentColor }}
            >
              {latestPublishedReport ? 'Ver reporte' : 'Ver finanzas'}
            </Link>
          </div>
          <div className="p-6 flex-1 flex flex-col justify-center">
            {!latestPublishedReport ? (
              <div className="py-8 text-sm text-slate-500 text-center">
                Aún no hay un reporte financiero publicado para mostrar los egresos del mes.
              </div>
            ) : latestEgressCategories.length === 0 ? (
              <div className="py-8 text-sm text-slate-500 text-center">
                El reporte de {formatMonthLabel(latestPublishedReport.month)} no registra egresos
                por categoría.
              </div>
            ) : (
              <EgressCategoryPieChart
                categories={latestEgressCategories}
                totalEgress={latestPublishedReport.totalEgress}
                accentColor={property?.accentColor}
                formatCurrency={formatCompactCurrency}
                hideHeader
                compact
              />
            )}
          </div>
        </div>
      </section>

      {/* Two-Column Operational Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Active Private Maintenance & Complaints */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {isStaffOrAdmin
                ? 'Mantenimiento y Quejas Activos'
                : 'Mis Reportes de Mantenimiento y Quejas'}
            </h2>
            <Link
              to={`/p/${propertyId}/tickets`}
              className="text-xs font-medium hover:underline"
              style={{ color: property?.accentColor }}
            >
              {isStaffOrAdmin ? 'Gestionar' : 'Ver todos'}
            </Link>
          </div>
          {openTickets.length === 0 ? (
            <div className="px-6 py-10 text-sm text-slate-500">
              No hay reportes de mantenimiento ni quejas abiertas en este momento.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {openTickets.slice(0, 5).map((t) => {
                const tType: TicketType = t.requestType || 'maintenance';
                return (
                  <div
                    key={t.id}
                    className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {t.title}
                        </span>
                        {t.attachment && (
                          <Paperclip className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        {TICKET_TYPE_LABEL[tType]} · Unidad {t.unitNumber} ·{' '}
                        {formatTicketCategory(t.category)} · {t.createdByName}
                      </div>
                      {t.latestComment && (
                        <div className="text-xs text-slate-600 mt-1.5 line-clamp-1">
                          <span className="font-medium text-slate-700">Última actualización:</span>{' '}
                          {t.latestComment}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0 text-xs whitespace-nowrap">
                      <div className={priorityTextColor[t.priority]}>
                        Prioridad {PRIORITY_LABEL[t.priority].toLowerCase()}
                      </div>
                      <div className="text-slate-500 mt-0.5">{TICKET_STATUS_LABEL[t.status]}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Announcements */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Avisos de la Comunidad</h2>
            <Link
              to={`/p/${propertyId}/announcements`}
              className="text-xs font-medium hover:underline"
              style={{ color: property?.accentColor }}
            >
              Ver todos
            </Link>
          </div>
          {announcements.length === 0 ? (
            <div className="px-6 py-10 text-sm text-slate-500">
              Aún no hay avisos publicados para esta propiedad.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {announcements.slice(0, 4).map((a) => (
                <Link
                  key={a.id}
                  to={`/p/${propertyId}/announcements?id=${a.id}`}
                  className="block px-6 py-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {a.pinned && (
                      <Pin
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: property?.accentColor }}
                      />
                    )}
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{a.title}</h3>
                    {a.attachment && (
                      <Paperclip className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                    {a.body}
                  </p>
                  <div className="text-xs text-slate-500 mt-2">
                    {a.pinned ? 'Fijado · ' : ''}Publicado por {a.authorName}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
