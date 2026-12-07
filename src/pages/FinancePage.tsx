import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  FileSpreadsheet,
  Globe,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { trackEvent } from '../lib/analytics';
import { toFriendlyAppError } from '../lib/friendlyErrors';
import { useProperty } from '../contexts/PropertyContext';
import {
  createFinancialReport,
  deleteFinancialReport,
  publishFinancialReport,
  unpublishFinancialReport,
  updateFinancialReport,
} from '../services/propertyService';
import {
  EXPENSE_CATEGORIES,
  ExpenseDoc,
  FIELD_LIMITS,
  FinancialEgressItem,
  FinancialIngressItem,
  FinancialReportDoc,
  FinancialReportStatus,
  INGRESS_CATEGORIES,
  PaymentDoc,
  PendingAttachment,
} from '../types/models';
import { AttachmentDisplay, AttachmentInput } from '../components/AttachmentViewer';
import { DetailPanelShell } from '../components/DetailPanelShell';
import { EgressCategoryPieChart } from '../components/EgressCategoryPieChart';
import {
  FINANCIAL_REPORT_STATUS_LABEL,
  formatExpenseCategory,
  formatIngressCategory,
  formatMonthLabel,
} from '../lib/esLabels';

function makeItemId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${Math.abs(safe).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatSignedCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (safe < 0) return `-${formatCurrency(safe)}`;
  return formatCurrency(safe);
}

function formatDateTime(ts: FinancialReportDoc['publishedAt']): string {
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

function getReportBalances(report: FinancialReportDoc): {
  openingBalance: number;
  monthlyNet: number;
  closingBalance: number;
} {
  const openingBalance =
    typeof report.openingBalance === 'number' && Number.isFinite(report.openingBalance)
      ? report.openingBalance
      : 0;
  const totalIngress = Number.isFinite(report.totalIngress) ? report.totalIngress : 0;
  const totalEgress = Number.isFinite(report.totalEgress) ? report.totalEgress : 0;
  const monthlyNet = Math.round((totalIngress - totalEgress) * 100) / 100;
  const closingBalance =
    typeof report.closingBalance === 'number' && Number.isFinite(report.closingBalance)
      ? report.closingBalance
      : Math.round((openingBalance + monthlyNet) * 100) / 100;
  return { openingBalance, monthlyNet, closingBalance };
}

function findPreviousReport(
  allReports: FinancialReportDoc[],
  targetMonth: string,
  excludeId?: string
): FinancialReportDoc | null {
  if (!targetMonth) return null;
  const candidates = allReports.filter(
    (r) => r.id !== excludeId && Boolean(r.month) && r.month < targetMonth
  );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const monthDiff = (b.month || '').localeCompare(a.month || '');
    if (monthDiff !== 0) return monthDiff;
    if (a.status !== b.status) return a.status === 'published' ? -1 : 1;
    return (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0);
  });

  return candidates[0];
}

export const FinancePage: React.FC = () => {
  const { propertyId, property, member, role, isAdmin, isStaffOrAdmin } = useProperty();
  const lastTrackedReportIdRef = useRef<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [reports, setReports] = useState<FinancialReportDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('id'));
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | FinancialReportStatus>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Estado del editor (crear / editar reporte mensual)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<FinancialReportDoc | null>(null);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [title, setTitle] = useState('');
  const [openingBalance, setOpeningBalance] = useState<number>(0);
  const [openingBalanceTouched, setOpeningBalanceTouched] = useState(false);
  const [summary, setSummary] = useState('');
  const [ingressItems, setIngressItems] = useState<FinancialIngressItem[]>([]);
  const [egressItems, setEgressItems] = useState<FinancialEgressItem[]>([]);
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [removeExistingAttachment, setRemoveExistingAttachment] = useState(false);
  const [importingMonthData, setImportingMonthData] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const memberUid = member?.uid ?? '';

  useEffect(() => {
    const paramId = searchParams.get('id');
    if (paramId) {
      setSelectedId(paramId);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!propertyId || !memberUid) return;
    setLoading(true);

    const path = `properties/${propertyId}/financialReports`;
    const q = isStaffOrAdmin
      ? query(collection(db, 'properties', propertyId, 'financialReports'), limit(60))
      : query(
          collection(db, 'properties', propertyId, 'financialReports'),
          where('status', '==', 'published'),
          limit(60)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as FinancialReportDoc));
        list.sort((a, b) => {
          const monthDiff = (b.month || '').localeCompare(a.month || '');
          if (monthDiff !== 0) return monthDiff;
          return (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0);
        });
        setReports(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );

    return () => unsub();
  }, [propertyId, memberUid, isStaffOrAdmin]);

  const filteredReports = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (isStaffOrAdmin && statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }
      if (!term) return true;
      const monthLabel = formatMonthLabel(r.month || '').toLowerCase();
      const ingressMatch = (r.ingressItems || []).some(
        (i) =>
          (i.description || '').toLowerCase().includes(term) ||
          formatIngressCategory(i.category || '').toLowerCase().includes(term)
      );
      const egressMatch = (r.egressItems || []).some(
        (e) =>
          (e.description || '').toLowerCase().includes(term) ||
          (e.vendor || '').toLowerCase().includes(term) ||
          formatExpenseCategory(e.category || '').toLowerCase().includes(term)
      );
      return (
        (r.title || '').toLowerCase().includes(term) ||
        (r.month || '').toLowerCase().includes(term) ||
        monthLabel.includes(term) ||
        (r.summary || '').toLowerCase().includes(term) ||
        ingressMatch ||
        egressMatch
      );
    });
  }, [reports, isStaffOrAdmin, statusFilter, searchQuery]);

  const selectedReport = useMemo(
    () => filteredReports.find((r) => r.id === selectedId) ?? null,
    [filteredReports, selectedId]
  );

  useEffect(() => {
    if (!selectedReport || !role) {
      if (!selectedId) lastTrackedReportIdRef.current = null;
      return;
    }
    if (lastTrackedReportIdRef.current === selectedReport.id) return;
    lastTrackedReportIdRef.current = selectedReport.id;
    trackEvent('financial_report_viewed', {
      user_role: role,
      report_month: selectedReport.month || '',
    });
  }, [selectedReport, selectedId, role]);

  const openNewReportEditor = () => {
    const defaultMonth = new Date().toISOString().slice(0, 7);
    const prevReport = findPreviousReport(reports, defaultMonth);
    const carriedOpening = prevReport ? getReportBalances(prevReport).closingBalance : 0;

    setEditingReport(null);
    setMonth(defaultMonth);
    setTitle(`Reporte Financiero — ${formatMonthLabel(defaultMonth)}`);
    setOpeningBalance(carriedOpening);
    setOpeningBalanceTouched(false);
    setSummary('');
    setIngressItems([
      {
        id: makeItemId('in'),
        description: `Cuotas de mantenimiento cobradas (${formatMonthLabel(defaultMonth)})`,
        category: 'HOA Dues',
        amount: 0,
      },
    ]);
    setEgressItems([
      {
        id: makeItemId('out'),
        description: '',
        category: 'Maintenance & Repairs',
        vendor: '',
        amount: 0,
      },
    ]);
    setAttachment(null);
    setRemoveExistingAttachment(false);
    setImportFeedback(null);
    setEditorError(null);
    setEditorOpen(true);
  };

  const openEditReportEditor = (report: FinancialReportDoc) => {
    setEditingReport(report);
    setMonth(report.month);
    setTitle(report.title);
    setOpeningBalance(getReportBalances(report).openingBalance);
    setOpeningBalanceTouched(true);
    setSummary(report.summary || '');
    setIngressItems(
      report.ingressItems.length > 0
        ? report.ingressItems.map((i) => ({ ...i }))
        : [{ id: makeItemId('in'), description: '', category: 'HOA Dues', amount: 0 }]
    );
    setEgressItems(
      report.egressItems.length > 0
        ? report.egressItems.map((e) => ({ ...e }))
        : [
            {
              id: makeItemId('out'),
              description: '',
              category: 'Maintenance & Repairs',
              vendor: '',
              amount: 0,
            },
          ]
    );
    setAttachment(null);
    setRemoveExistingAttachment(false);
    setImportFeedback(null);
    setEditorError(null);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
    setAttachment(null);
    setEditorOpen(false);
  };

  const handleImportMonthData = async () => {
    if (!propertyId || !month) return;
    setImportingMonthData(true);
    setImportFeedback(null);
    setEditorError(null);

    try {
      const [paymentsSnap, expensesSnap] = await Promise.all([
        getDocs(query(collection(db, 'properties', propertyId, 'payments'), limit(200))),
        getDocs(query(collection(db, 'properties', propertyId, 'expenses'), limit(200))),
      ]);

      const monthPaidPayments = paymentsSnap.docs
        .map((d) => ({ id: d.id, ...d.data() } as PaymentDoc))
        .filter((p) => p.status === 'paid' && (p.dueDate || '').startsWith(month));

      const monthExpenses = expensesSnap.docs
        .map((d) => ({ id: d.id, ...d.data() } as ExpenseDoc))
        .filter((e) => (e.date || '').startsWith(month));

      const totalPaidDues = monthPaidPayments.reduce((sum, p) => sum + p.amount, 0);

      if (monthPaidPayments.length > 0) {
        const duesRow: FinancialIngressItem = {
          id: makeItemId('in'),
          description: `Cuotas de mantenimiento pagadas (${monthPaidPayments.length} ${
            monthPaidPayments.length === 1 ? 'unidad' : 'unidades'
          })`,
          category: 'HOA Dues',
          amount: totalPaidDues,
        };
        setIngressItems((prev) => {
          const nonEmptyOthers = prev.filter(
            (i) => i.description.trim().length > 0 && i.category !== 'HOA Dues'
          );
          return [duesRow, ...nonEmptyOthers];
        });
      }

      if (monthExpenses.length > 0) {
        const importedEgress: FinancialEgressItem[] = monthExpenses.map((e) => ({
          id: makeItemId('out'),
          description: e.title,
          category: e.category,
          vendor: e.vendor,
          amount: e.amount,
        }));
        setEgressItems(importedEgress);
      }

      if (monthPaidPayments.length === 0 && monthExpenses.length === 0) {
        setImportFeedback(
          `No se encontraron cuotas pagadas ni gastos registrados en ${formatMonthLabel(month)}. Puedes ingresar los conceptos manualmente.`
        );
      } else {
        setImportFeedback(
          `Se cargaron ${monthPaidPayments.length} cuotas pagadas (${formatCurrency(totalPaidDues)}) y ${monthExpenses.length} gastos de ${formatMonthLabel(month)}.`
        );
      }
    } catch (err: unknown) {
      setEditorError(
        toFriendlyAppError(err, 'No pudimos cargar los datos del mes seleccionado.')
      );
    } finally {
      setImportingMonthData(false);
    }
  };

  const handleSaveReport = async (targetStatus: FinancialReportStatus) => {
    if (!member) return;
    setEditorError(null);

    const validIngress = ingressItems.filter(
      (i) => i.description.trim().length > 0 && Number(i.amount) >= 0
    );
    const validEgress = egressItems.filter(
      (e) => e.description.trim().length > 0 && Number(e.amount) >= 0
    );

    if (validIngress.length === 0 && validEgress.length === 0) {
      setEditorError('Agrega al menos un concepto de ingreso o egreso antes de guardar el reporte.');
      return;
    }

    setSaving(true);
    try {
      if (editingReport) {
        await updateFinancialReport(propertyId, editingReport.id, {
          month,
          title,
          summary,
          status: targetStatus,
          openingBalance,
          ingressItems: validIngress,
          egressItems: validEgress,
          attachment,
          removeAttachment: removeExistingAttachment,
          existingAttachment: editingReport.attachment,
          wasAlreadyPublished: editingReport.status === 'published',
          existingPublishedAt: editingReport.publishedAt,
          existingPublishedByName: editingReport.publishedByName,
          editorName: member.name,
        });
        setSelectedId(editingReport.id);
      } else {
        const newId = await createFinancialReport(propertyId, {
          month,
          title,
          summary,
          status: targetStatus,
          openingBalance,
          ingressItems: validIngress,
          egressItems: validEgress,
          attachment,
          createdBy: member.uid,
          createdByName: member.name,
        });
        setSelectedId(newId);
      }
      if (attachment?.previewUrl) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
      setAttachment(null);
      setEditorOpen(false);
    } catch (err: unknown) {
      setEditorError(
        toFriendlyAppError(err, 'No pudimos guardar el reporte financiero. Intenta de nuevo.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSyncOpeningBalance = async (
    report: FinancialReportDoc,
    nextOpeningBalance: number
  ) => {
    if (!member) return;
    setActionError(null);
    setBusyId(report.id);
    try {
      await updateFinancialReport(propertyId, report.id, {
        month: report.month,
        title: report.title,
        summary: report.summary || '',
        status: report.status,
        openingBalance: nextOpeningBalance,
        ingressItems: report.ingressItems,
        egressItems: report.egressItems,
        existingAttachment: report.attachment,
        wasAlreadyPublished: report.status === 'published',
        existingPublishedAt: report.publishedAt,
        existingPublishedByName: report.publishedByName,
        editorName: member.name,
      });
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No pudimos sincronizar el saldo inicial. Intenta de nuevo.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async (report: FinancialReportDoc) => {
    if (!member) return;
    setActionError(null);
    setBusyId(report.id);
    try {
      await publishFinancialReport(
        propertyId,
        report.id,
        member.name,
        Boolean(report.attachment)
      );
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No pudimos publicar el reporte a la comunidad. Intenta de nuevo.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleUnpublish = async (report: FinancialReportDoc) => {
    setActionError(null);
    setBusyId(report.id);
    try {
      await unpublishFinancialReport(propertyId, report.id);
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No pudimos pasar el reporte a borrador. Intenta de nuevo.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (report: FinancialReportDoc) => {
    setActionError(null);
    setBusyId(report.id);
    try {
      await deleteFinancialReport(propertyId, report.id, report.attachment);
      if (selectedId === report.id) {
        setSelectedId(null);
      }
    } catch (err: unknown) {
      setActionError(
        toFriendlyAppError(err, 'No pudimos eliminar el reporte financiero. Intenta de nuevo.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const editorPreviousReport = useMemo(
    () => findPreviousReport(reports, month, editingReport?.id),
    [reports, month, editingReport?.id]
  );
  const editorPreviousClosing = editorPreviousReport
    ? getReportBalances(editorPreviousReport).closingBalance
    : null;

  const editorTotalIngress = ingressItems.reduce((sum, i) => sum + (Number(i.amount) || 0), 0);
  const editorTotalEgress = egressItems.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const editorNet = Math.round((editorTotalIngress - editorTotalEgress) * 100) / 100;
  const editorClosing =
    Math.round(((Number.isFinite(openingBalance) ? openingBalance : 0) + editorNet) * 100) / 100;

  const selectedPreviousReport = useMemo(
    () => (selectedReport ? findPreviousReport(reports, selectedReport.month, selectedReport.id) : null),
    [reports, selectedReport]
  );

  const selectedEgressByCategory = useMemo(() => {
    if (!selectedReport) return [];
    const totals = selectedReport.egressItems.reduce<Record<string, number>>((acc, item) => {
      acc[item.category] = (acc[item.category] || 0) + item.amount;
      return acc;
    }, {});
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [selectedReport]);

  const draftCount = reports.filter((r) => r.status === 'draft').length;
  const publishedCount = reports.filter((r) => r.status === 'published').length;

  return (
    <div className="space-y-6">
      {/* Encabezado (misma estructura que Mantenimiento y Quejas) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Finanzas — Reportes Mensuales
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isStaffOrAdmin
              ? 'Elabora el reporte mensual de ingresos y egresos del condominio y publícalo cuando esté listo para la comunidad.'
              : 'Consulta los reportes mensuales de ingresos y egresos publicados por la administración.'}
          </p>
        </div>

        {isStaffOrAdmin && (
          <button
            type="button"
            onClick={openNewReportEditor}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 self-start cursor-pointer"
            style={{ backgroundColor: property?.accentColor }}
          >
            <Plus className="h-4 w-4" />
            <span>Nuevo reporte mensual</span>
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
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Barra unificada de búsqueda y filtros (misma estructura que Mantenimiento y Quejas) */}
      {reports.length > 0 && (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative w-full lg:max-w-xs">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar mes, título, concepto o proveedor..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-400"
            />
          </div>

          {isStaffOrAdmin && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
              {(
                [
                  { value: 'all', label: `Todos (${reports.length})` },
                  { value: 'published', label: `Publicados (${publishedCount})` },
                  { value: 'draft', label: `Borradores (${draftCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setStatusFilter(tab.value)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tabla maestra de ancho completo (misma vista que Mantenimiento y Quejas) */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 px-5 animate-pulse bg-slate-50/40" />
          ))}
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 px-6 py-14 text-center">
          <FileSpreadsheet className="h-9 w-9 text-slate-300 mx-auto mb-3" />
          <div className="text-sm font-semibold text-slate-900">
            {reports.length > 0
              ? 'No hay reportes que coincidan con tu búsqueda'
              : isStaffOrAdmin
                ? 'Aún no hay reportes financieros mensuales'
                : 'Aún no hay reportes financieros publicados'}
          </div>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
            {reports.length > 0
              ? 'Ajusta el texto de búsqueda o cambia el filtro de estado para ver otros reportes mensuales.'
              : isStaffOrAdmin
                ? 'Crea el reporte de ingresos y egresos del mes como borrador y publícalo para compartirlo con toda la comunidad.'
                : 'Cuando el administrador o personal publique el reporte mensual de ingresos y egresos, podrás consultarlo aquí.'}
          </p>
          {isStaffOrAdmin && reports.length === 0 && (
            <button
              type="button"
              onClick={openNewReportEditor}
              className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-medium transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
              style={{ backgroundColor: property?.accentColor }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Crear primer reporte mensual</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full table-fixed md:table-auto text-sm text-left">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-3.5 sm:px-5 py-3.5">Reporte mensual</th>
                  <th className="hidden xl:table-cell px-4 lg:px-5 py-3.5 text-right">
                    Saldo inicial
                  </th>
                  <th className="hidden lg:table-cell px-4 lg:px-5 py-3.5 text-right">Ingresos</th>
                  <th className="hidden lg:table-cell px-4 lg:px-5 py-3.5 text-right">Egresos</th>
                  <th className="px-2.5 sm:px-5 py-3.5 w-28 sm:w-32 md:w-auto text-right">
                    <span className="md:hidden">Saldo</span>
                    <span className="hidden md:inline">Saldo acumulado</span>
                  </th>
                  {isStaffOrAdmin && (
                    <th className="hidden md:table-cell px-4 lg:px-5 py-3.5">Estado</th>
                  )}
                  <th className="pl-1 pr-3 sm:px-4 py-3.5 w-8 sm:w-10" aria-label="Seleccionar" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredReports.map((rep) => {
                  const isSelected = selectedReport?.id === rep.id;
                  const {
                    openingBalance: repOpening,
                    monthlyNet: repNet,
                    closingBalance: repClosing,
                  } = getReportBalances(rep);
                  return (
                    <tr
                      key={rep.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => setSelectedId(isSelected ? null : rep.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(isSelected ? null : rep.id);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-slate-100 ${
                        isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3.5 sm:px-5 py-3.5 md:py-4 md:max-w-md">
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <span
                            className={`truncate ${
                              isSelected
                                ? 'font-semibold text-slate-950'
                                : 'font-medium text-slate-900'
                            }`}
                          >
                            {rep.title}
                          </span>
                          {rep.attachment && (
                            <Paperclip
                              className="h-3.5 w-3.5 text-slate-400 shrink-0"
                              aria-label="Tiene documento adjunto"
                            />
                          )}
                        </div>
                        <div className="md:hidden text-xs text-slate-500 mt-0.5 truncate">
                          <span>{formatMonthLabel(rep.month)}</span>
                          {isStaffOrAdmin && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span
                                className={
                                  rep.status === 'published'
                                    ? 'text-emerald-700 font-medium'
                                    : 'text-amber-700 font-medium'
                                }
                              >
                                {FINANCIAL_REPORT_STATUS_LABEL[rep.status]}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="hidden md:block text-xs text-slate-500 mt-1 truncate">
                          <span>{formatMonthLabel(rep.month)}</span>
                          <span aria-hidden="true"> · </span>
                          <span>
                            {rep.ingressItems.length}{' '}
                            {rep.ingressItems.length === 1 ? 'ingreso' : 'ingresos'}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>
                            {rep.egressItems.length}{' '}
                            {rep.egressItems.length === 1 ? 'egreso' : 'egresos'}
                          </span>
                        </div>
                      </td>
                      <td className="hidden xl:table-cell px-4 lg:px-5 py-4 whitespace-nowrap text-right font-mono tabular-nums text-sm text-slate-600">
                        <span className={repOpening < 0 ? 'text-red-700' : undefined}>
                          {formatSignedCurrency(repOpening)}
                        </span>
                      </td>
                      <td className="hidden lg:table-cell px-4 lg:px-5 py-4 whitespace-nowrap text-right font-mono tabular-nums text-sm font-medium text-emerald-700">
                        +{formatCurrency(rep.totalIngress)}
                      </td>
                      <td className="hidden lg:table-cell px-4 lg:px-5 py-4 whitespace-nowrap text-right font-mono tabular-nums text-sm text-slate-700">
                        -{formatCurrency(rep.totalEgress)}
                      </td>
                      <td className="px-2.5 sm:px-5 py-3.5 md:py-4 whitespace-nowrap text-right font-mono tabular-nums">
                        <div
                          className={`text-xs sm:text-sm font-semibold ${
                            repClosing >= 0 ? 'text-slate-900' : 'text-red-700'
                          }`}
                        >
                          {formatSignedCurrency(repClosing)}
                        </div>
                        {repOpening !== 0 && (
                          <div
                            className={`hidden md:block text-[11px] mt-0.5 ${
                              repNet > 0
                                ? 'text-emerald-700'
                                : repNet < 0
                                  ? 'text-red-600'
                                  : 'text-slate-400'
                            }`}
                          >
                            Mes: {repNet > 0 ? '+' : ''}
                            {formatSignedCurrency(repNet)}
                          </div>
                        )}
                      </td>
                      {isStaffOrAdmin && (
                        <td className="hidden md:table-cell px-4 lg:px-5 py-4 whitespace-nowrap text-xs">
                          <span
                            className={
                              rep.status === 'published'
                                ? 'text-emerald-700 font-semibold'
                                : 'text-amber-700 font-semibold'
                            }
                          >
                            {FINANCIAL_REPORT_STATUS_LABEL[rep.status]}
                          </span>
                        </td>
                      )}
                      <td className="pl-1 pr-3 sm:px-4 py-3.5 md:py-4 text-right text-slate-400">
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
          {!selectedReport && (
            <p className="text-xs text-slate-500 px-1">
              Toca cualquier fila de la tabla para abrir el desglose completo de ingresos, egresos y
              notas del mes.
            </p>
          )}
        </div>
      )}

      {/* Panel inferior de detalle completo (DetailPanelShell, ancho completo y lectura holgada) */}
      {selectedReport && (
        <DetailPanelShell
          selectedKey={selectedReport.id}
          ariaLabel="Detalle del reporte financiero mensual"
          title={selectedReport.title}
          accentColor={property?.accentColor}
          canEditStatus={isStaffOrAdmin}
          isEditingStatus={false}
          onToggleEditStatus={() => openEditReportEditor(selectedReport)}
          editButtonLabel="Editar reporte"
          editButtonIcon={<Pencil className="h-3.5 w-3.5" />}
          extraActions={
            isStaffOrAdmin ? (
              selectedReport.status === 'draft' ? (
                <button
                  type="button"
                  disabled={busyId === selectedReport.id}
                  onClick={() => handlePublish(selectedReport)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>
                    {busyId === selectedReport.id ? 'Publicando...' : 'Publicar a la comunidad'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyId === selectedReport.id}
                  onClick={() => handleUnpublish(selectedReport)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                  <span>Pasar a borrador</span>
                </button>
              )
            ) : undefined
          }
          canDelete={isStaffOrAdmin && (isAdmin || selectedReport.status === 'draft')}
          onDelete={() => handleDelete(selectedReport)}
          deleteLabel="Eliminar"
          onClose={() => setSelectedId(null)}
          metadata={
            <>
              <span className="font-semibold text-slate-700">
                {formatMonthLabel(selectedReport.month)}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  selectedReport.status === 'published'
                    ? 'text-emerald-700 font-semibold'
                    : 'text-amber-700 font-semibold'
                }
              >
                {selectedReport.status === 'published'
                  ? 'Publicado a la comunidad'
                  : 'Borrador interno'}
              </span>
              <span aria-hidden="true">·</span>
              {selectedReport.status === 'published' && selectedReport.publishedByName ? (
                <span>
                  Publicado por{' '}
                  <strong className="font-medium text-slate-700">
                    {selectedReport.publishedByName}
                  </strong>
                  {selectedReport.publishedAt && (
                    <span className="tabular-nums">
                      {' '}
                      · {formatDateTime(selectedReport.publishedAt)}
                    </span>
                  )}
                </span>
              ) : (
                <span>
                  Creado por{' '}
                  <strong className="font-medium text-slate-700">
                    {selectedReport.createdByName}
                  </strong>
                </span>
              )}
            </>
          }
        >
          <div className="space-y-8">
            {/* Franja de resumen financiero (Saldo inicial + Ingresos - Egresos = Saldo acumulado) */}
            {(() => {
              const {
                openingBalance: selOpening,
                monthlyNet: selNet,
                closingBalance: selClosing,
              } = getReportBalances(selectedReport);
              const prevClosing = selectedPreviousReport
                ? getReportBalances(selectedPreviousReport).closingBalance
                : null;
              const carryoverOutOfSync =
                isStaffOrAdmin &&
                prevClosing !== null &&
                Math.abs(selOpening - prevClosing) > 0.005;

              return (
                <div className="space-y-4">
                  {carryoverOutOfSync && selectedPreviousReport && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
                      <span>
                        El reporte anterior ({formatMonthLabel(selectedPreviousReport.month)}) cerró
                        con{' '}
                        <strong className="font-mono tabular-nums">
                          {formatSignedCurrency(prevClosing)}
                        </strong>
                        , distinto al saldo inicial guardado en este mes (
                        <span className="font-mono tabular-nums">
                          {formatSignedCurrency(selOpening)}
                        </span>
                        ).
                      </span>
                      <button
                        type="button"
                        disabled={busyId === selectedReport.id}
                        onClick={() => handleSyncOpeningBalance(selectedReport, prevClosing)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100/60 text-amber-950 font-medium whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Sincronizar saldo inicial</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200 pb-6 border-b border-slate-200">
                    <div className="lg:pr-6">
                      <div className="text-xs font-medium text-slate-500">Saldo inicial</div>
                      <div
                        className={`text-2xl font-bold font-mono tabular-nums tracking-tight mt-1.5 ${
                          selOpening < 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {formatSignedCurrency(selOpening)}
                      </div>
                      <div className="text-xs text-slate-500 mt-1.5">
                        {selectedPreviousReport
                          ? `Arrastre de ${formatMonthLabel(selectedPreviousReport.month)}`
                          : 'Inicio del periodo'}
                      </div>
                    </div>

                    <div className="lg:px-6">
                      <div className="text-xs font-medium text-slate-500">Ingresos del mes</div>
                      <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums tracking-tight mt-1.5">
                        +{formatCurrency(selectedReport.totalIngress)}
                      </div>
                      <div className="text-xs text-slate-500 mt-1.5">
                        {selectedReport.ingressItems.length}{' '}
                        {selectedReport.ingressItems.length === 1
                          ? 'concepto registrado'
                          : 'conceptos registrados'}
                      </div>
                    </div>

                    <div className="lg:px-6">
                      <div className="text-xs font-medium text-slate-500">Egresos del mes</div>
                      <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight mt-1.5">
                        -{formatCurrency(selectedReport.totalEgress)}
                      </div>
                      <div className="text-xs text-slate-500 mt-1.5">
                        {selectedReport.egressItems.length}{' '}
                        {selectedReport.egressItems.length === 1
                          ? 'gasto registrado'
                          : 'gastos registrados'}
                      </div>
                    </div>

                    <div className="lg:pl-6">
                      <div className="text-xs font-medium text-slate-500">Saldo acumulado</div>
                      <div
                        className={`text-2xl font-bold font-mono tabular-nums tracking-tight mt-1.5 ${
                          selClosing >= 0 ? 'text-slate-900' : 'text-red-700'
                        }`}
                      >
                        {formatSignedCurrency(selClosing)}
                      </div>
                      <div
                        className={`text-xs font-medium mt-1.5 font-mono tabular-nums ${
                          selNet > 0
                            ? 'text-emerald-700'
                            : selNet < 0
                              ? 'text-red-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {selNet > 0
                          ? `Superávit del mes: +${formatCurrency(selNet)}`
                          : selNet < 0
                            ? `Déficit del mes: -${formatCurrency(selNet)}`
                            : 'Resultado del mes: $0.00'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Notas ejecutivas de la administración */}
            {selectedReport.summary && (
              <div className="space-y-2 pb-6 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  Notas de la administración
                </h3>
                <p className="text-[15px] text-slate-700 leading-7 whitespace-pre-line max-w-3xl">
                  {selectedReport.summary}
                </p>
              </div>
            )}

            {/* Distribución de egresos por categoría (gráfica de pastel justo después de las notas) */}
            {selectedEgressByCategory.length > 0 && (
              <div className="pb-6 border-b border-slate-200">
                <EgressCategoryPieChart
                  categories={selectedEgressByCategory}
                  totalEgress={selectedReport.totalEgress}
                  accentColor={property?.accentColor}
                  formatCurrency={formatCurrency}
                />
              </div>
            )}

            {/* Desglose de Ingresos */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <h3 className="text-base font-semibold text-slate-900">Desglose de ingresos</h3>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {selectedReport.ingressItems.length}{' '}
                  {selectedReport.ingressItems.length === 1 ? 'concepto' : 'conceptos'} ·{' '}
                  <span className="font-semibold text-emerald-700">
                    +{formatCurrency(selectedReport.totalIngress)}
                  </span>
                </div>
              </div>

              {selectedReport.ingressItems.length === 0 ? (
                <p className="text-sm text-slate-500 py-2">
                  No se registraron ingresos en este reporte.
                </p>
              ) : (
                <div className="overflow-hidden border border-slate-200 rounded-xl">
                  <table className="w-full table-fixed sm:table-auto text-sm text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-3.5 sm:px-5 py-3">Concepto</th>
                        <th className="hidden sm:table-cell px-5 py-3">Categoría</th>
                        <th className="px-3.5 sm:px-5 py-3 w-28 sm:w-auto text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedReport.ingressItems.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/60">
                          <td className="px-3.5 sm:px-5 py-3.5 font-medium text-slate-900 leading-snug">
                            <div className="break-words">{item.description}</div>
                            <div className="sm:hidden text-xs font-normal text-slate-500 mt-0.5 truncate">
                              {formatIngressCategory(item.category)}
                            </div>
                          </td>
                          <td className="hidden sm:table-cell px-5 py-3.5 text-slate-600 whitespace-nowrap">
                            {formatIngressCategory(item.category)}
                          </td>
                          <td className="px-3.5 sm:px-5 py-3.5 text-right font-mono tabular-nums text-xs sm:text-sm font-medium text-emerald-700 whitespace-nowrap">
                            +{formatCurrency(item.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50/70 border-t border-slate-200">
                      <tr>
                        <td className="px-3.5 sm:px-5 py-3 text-xs font-semibold text-slate-700">
                          Total de ingresos
                        </td>
                        <td className="hidden sm:table-cell" />
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-bold text-emerald-700 whitespace-nowrap">
                          +{formatCurrency(selectedReport.totalIngress)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* Desglose de Egresos */}
            <div className="space-y-4 pt-2 border-t border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 pt-4">
                <h3 className="text-base font-semibold text-slate-900">Desglose de egresos</h3>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {selectedReport.egressItems.length}{' '}
                  {selectedReport.egressItems.length === 1 ? 'gasto' : 'gastos'} ·{' '}
                  <span className="font-semibold text-slate-900">
                    -{formatCurrency(selectedReport.totalEgress)}
                  </span>
                </div>
              </div>

              {selectedReport.egressItems.length === 0 ? (
                <p className="text-sm text-slate-500 py-2">
                  No se registraron egresos en este reporte.
                </p>
              ) : (
                <div className="overflow-hidden border border-slate-200 rounded-xl">
                  <table className="w-full table-fixed md:table-auto text-sm text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-3.5 sm:px-5 py-3">Concepto</th>
                        <th className="hidden sm:table-cell px-5 py-3">Categoría</th>
                        <th className="hidden md:table-cell px-5 py-3">Proveedor</th>
                        <th className="px-3.5 sm:px-5 py-3 w-28 sm:w-auto text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedReport.egressItems.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/60">
                          <td className="px-3.5 sm:px-5 py-3.5 font-medium text-slate-900 leading-snug">
                            <div className="break-words">{item.description}</div>
                            <div className="sm:hidden text-xs font-normal text-slate-500 mt-0.5 truncate">
                              {formatExpenseCategory(item.category)}
                              {item.vendor ? ` · ${item.vendor}` : ''}
                            </div>
                            {item.vendor && (
                              <div className="hidden sm:block md:hidden text-xs font-normal text-slate-500 mt-0.5 truncate">
                                {item.vendor}
                              </div>
                            )}
                          </td>
                          <td className="hidden sm:table-cell px-5 py-3.5 text-slate-600 whitespace-nowrap">
                            {formatExpenseCategory(item.category)}
                          </td>
                          <td className="hidden md:table-cell px-5 py-3.5 text-slate-600">
                            {item.vendor || '—'}
                          </td>
                          <td className="px-3.5 sm:px-5 py-3.5 text-right font-mono tabular-nums text-xs sm:text-sm font-medium text-slate-900 whitespace-nowrap">
                            -{formatCurrency(item.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50/70 border-t border-slate-200">
                      <tr>
                        <td className="px-3.5 sm:px-5 py-3 text-xs font-semibold text-slate-700">
                          Total de egresos
                        </td>
                        <td className="hidden sm:table-cell" />
                        <td className="hidden md:table-cell" />
                        <td className="px-3.5 sm:px-5 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                          -{formatCurrency(selectedReport.totalEgress)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* Documento de respaldo */}
            {selectedReport.attachment && (
              <div className="pt-6 border-t border-slate-200 space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">Documento de respaldo</h3>
                <AttachmentDisplay attachment={selectedReport.attachment} />
              </div>
            )}
          </div>
        </DetailPanelShell>
      )}

      {/* Modal: Crear / Editar Reporte Financiero Mensual (Staff & Admin) */}
      {isStaffOrAdmin && editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={closeEditor}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-editor-title"
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 id="report-editor-title" className="text-base font-semibold text-slate-900">
                  {editingReport
                    ? 'Editar reporte financiero mensual'
                    : 'Nuevo reporte financiero mensual'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Guárdalo como borrador interno o publícalo para que toda la comunidad pueda
                  consultarlo.
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                disabled={saving}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {editorError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                  {editorError}
                </div>
              )}

              {/* Mes, Título y Saldo inicial (arrastre automático) */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Mes del reporte
                  </label>
                  <input
                    type="month"
                    required
                    value={month}
                    onChange={(e) => {
                      const nextMonth = e.target.value;
                      setMonth(nextMonth);
                      if (!editingReport && nextMonth) {
                        setTitle(`Reporte Financiero — ${formatMonthLabel(nextMonth)}`);
                        if (!openingBalanceTouched) {
                          const prev = findPreviousReport(reports, nextMonth);
                          setOpeningBalance(prev ? getReportBalances(prev).closingBalance : 0);
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Título del reporte
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.REPORT_TITLE_MAX}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Reporte Financiero — Mayo 2026"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Saldo inicial ($)
                  </label>
                  <input
                    type="number"
                    min={-10000000}
                    max={10000000}
                    step="0.01"
                    value={openingBalance}
                    onChange={(e) => {
                      setOpeningBalance(Number(e.target.value) || 0);
                      setOpeningBalanceTouched(true);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums text-right"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 -mt-2">
                <span>
                  {editorPreviousReport && editorPreviousClosing !== null ? (
                    <>
                      Arrastre disponible de{' '}
                      <strong className="font-medium text-slate-700">
                        {formatMonthLabel(editorPreviousReport.month)}
                      </strong>
                      :{' '}
                      <span className="font-mono tabular-nums font-medium text-slate-800">
                        {formatSignedCurrency(editorPreviousClosing)}
                      </span>
                    </>
                  ) : (
                    'Primer reporte del periodo — puedes ingresar un fondo inicial si ya existe saldo en cuenta.'
                  )}
                </span>

                {editorPreviousReport &&
                  editorPreviousClosing !== null &&
                  Math.abs(openingBalance - editorPreviousClosing) > 0.005 && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpeningBalance(editorPreviousClosing);
                        setOpeningBalanceTouched(false);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-800 hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>
                        Usar saldo de {formatMonthLabel(editorPreviousReport.month)} (
                        {formatSignedCurrency(editorPreviousClosing)})
                      </span>
                    </button>
                  )}
              </div>

              {/* Botón de carga automática desde cuotas pagadas y gastos */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 leading-relaxed">
                  <span className="font-semibold text-slate-800">
                    Autocompletar con datos de {formatMonthLabel(month)}:
                  </span>{' '}
                  importa el total de cuotas pagadas del mes y los gastos registrados.
                </div>
                <button
                  type="button"
                  disabled={importingMonthData || saving}
                  onClick={handleImportMonthData}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-slate-500" />
                  <span>{importingMonthData ? 'Cargando...' : 'Cargar cuotas del mes'}</span>
                </button>
              </div>

              {importFeedback && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900">
                  {importFeedback}
                </div>
              )}

              {/* Totales en vivo */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-0 sm:divide-x sm:divide-slate-200 rounded-lg border border-slate-200 py-3.5 px-2 bg-slate-50/40 text-xs">
                <div className="px-3">
                  <div className="text-slate-500">Saldo inicial</div>
                  <div
                    className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                      openingBalance < 0 ? 'text-red-700' : 'text-slate-800'
                    }`}
                  >
                    {formatSignedCurrency(openingBalance)}
                  </div>
                </div>
                <div className="px-3">
                  <div className="text-slate-500">Ingresos</div>
                  <div className="text-base font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                    +{formatCurrency(editorTotalIngress)}
                  </div>
                </div>
                <div className="px-3">
                  <div className="text-slate-500">Egresos</div>
                  <div className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    -{formatCurrency(editorTotalEgress)}
                  </div>
                </div>
                <div className="px-3 sm:text-right">
                  <div className="text-slate-500">Saldo acumulado</div>
                  <div
                    className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                      editorClosing >= 0 ? 'text-slate-900' : 'text-red-700'
                    }`}
                  >
                    {formatSignedCurrency(editorClosing)}
                  </div>
                  <div
                    className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                      editorNet > 0
                        ? 'text-emerald-700'
                        : editorNet < 0
                          ? 'text-red-600'
                          : 'text-slate-400'
                    }`}
                  >
                    Mes: {editorNet > 0 ? '+' : ''}
                    {formatSignedCurrency(editorNet)}
                  </div>
                </div>
              </div>

              {/* Sección de Ingresos */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">Ingresos del mes</h3>
                  <button
                    type="button"
                    disabled={ingressItems.length >= FIELD_LIMITS.REPORT_ITEMS_MAX}
                    onClick={() =>
                      setIngressItems((prev) => [
                        ...prev,
                        { id: makeItemId('in'), description: '', category: 'HOA Dues', amount: 0 },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Agregar ingreso</span>
                  </button>
                </div>

                <div className="hidden sm:grid sm:grid-cols-12 gap-2.5 text-xs font-medium text-slate-500 px-0.5">
                  <span className="sm:col-span-5">Concepto</span>
                  <span className="sm:col-span-4">Categoría</span>
                  <span className="sm:col-span-3 text-right pr-8">Monto ($)</span>
                </div>

                <div className="space-y-2.5">
                  {ingressItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <input
                        type="text"
                        maxLength={160}
                        placeholder="Concepto de ingreso (ej. Cuotas de mantenimiento)"
                        value={item.description}
                        onChange={(e) =>
                          setIngressItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, description: e.target.value } : row
                            )
                          )
                        }
                        className="sm:col-span-5 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <select
                        value={item.category}
                        onChange={(e) =>
                          setIngressItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, category: e.target.value } : row
                            )
                          )
                        }
                        className="sm:col-span-4 px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {INGRESS_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {formatIngressCategory(cat)}
                          </option>
                        ))}
                      </select>
                      <div className="sm:col-span-3 flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={10000000}
                          step="0.01"
                          placeholder="0.00"
                          value={item.amount}
                          onChange={(e) =>
                            setIngressItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, amount: Number(e.target.value) } : row
                              )
                            )
                          }
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums text-right"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setIngressItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-2 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                          aria-label="Quitar ingreso"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sección de Egresos */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between gap-2 pt-2">
                  <h3 className="text-sm font-semibold text-slate-900">Egresos / Gastos del mes</h3>
                  <button
                    type="button"
                    disabled={egressItems.length >= FIELD_LIMITS.REPORT_ITEMS_MAX}
                    onClick={() =>
                      setEgressItems((prev) => [
                        ...prev,
                        {
                          id: makeItemId('out'),
                          description: '',
                          category: 'Maintenance & Repairs',
                          vendor: '',
                          amount: 0,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Agregar egreso</span>
                  </button>
                </div>

                <div className="hidden sm:grid sm:grid-cols-12 gap-2.5 text-xs font-medium text-slate-500 px-0.5">
                  <span className="sm:col-span-4">Concepto</span>
                  <span className="sm:col-span-3">Categoría</span>
                  <span className="sm:col-span-2">Proveedor</span>
                  <span className="sm:col-span-3 text-right pr-8">Monto ($)</span>
                </div>

                <div className="space-y-2.5">
                  {egressItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <input
                        type="text"
                        maxLength={160}
                        placeholder="Concepto de gasto (ej. Mantenimiento de elevador)"
                        value={item.description}
                        onChange={(e) =>
                          setEgressItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, description: e.target.value } : row
                            )
                          )
                        }
                        className="sm:col-span-4 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <select
                        value={item.category}
                        onChange={(e) =>
                          setEgressItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, category: e.target.value } : row
                            )
                          )
                        }
                        className="sm:col-span-3 px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {EXPENSE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {formatExpenseCategory(cat)}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        maxLength={120}
                        placeholder="Proveedor"
                        value={item.vendor}
                        onChange={(e) =>
                          setEgressItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, vendor: e.target.value } : row
                            )
                          )
                        }
                        className="sm:col-span-2 px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <div className="sm:col-span-3 flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={10000000}
                          step="0.01"
                          placeholder="0.00"
                          value={item.amount}
                          onChange={(e) =>
                            setEgressItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, amount: Number(e.target.value) } : row
                              )
                            )
                          }
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums text-right"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEgressItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-2 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                          aria-label="Quitar egreso"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Resumen / notas */}
              <div className="pt-2 border-t border-slate-200">
                <label className="block text-xs font-medium text-slate-700 mb-1.5 pt-2">
                  Resumen o notas para la comunidad (opcional)
                </label>
                <textarea
                  rows={3}
                  maxLength={FIELD_LIMITS.REPORT_SUMMARY_MAX}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Comparte observaciones relevantes sobre los gastos extraordinarios, fondo de reserva o estatus de cobranza..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {/* Adjunto opcional */}
              <div className="space-y-2">
                {editingReport?.attachment && !removeExistingAttachment && !attachment && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Download className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                      <span className="truncate text-slate-700 font-medium">
                        Adjunto actual: {editingReport.attachment.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemoveExistingAttachment(true)}
                      className="text-red-600 hover:underline shrink-0 cursor-pointer"
                    >
                      Quitar
                    </button>
                  </div>
                )}

                <AttachmentInput
                  id="financial-report-attachment"
                  label="Adjuntar estado de cuenta o documento de respaldo (opcional)"
                  value={attachment}
                  onChange={(next) => {
                    setEditorError(null);
                    setAttachment(next);
                  }}
                  onError={(msg) => setEditorError(msg)}
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={closeEditor}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-200/60 rounded-lg whitespace-nowrap cursor-pointer"
              >
                Cancelar
              </button>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveReport('draft')}
                  className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {saving ? 'Guardando...' : 'Guardar como borrador'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveReport('published')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white rounded-lg transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  style={{ backgroundColor: property?.accentColor || '#1e293b' }}
                >
                  <Globe className="h-4 w-4" />
                  <span>{saving ? 'Publicando...' : 'Publicar a la comunidad'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
