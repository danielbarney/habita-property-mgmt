import {
  getAnalytics,
  isSupported,
  logEvent,
  setUserProperties,
  type Analytics,
} from 'firebase/analytics';
import { app, isUsingFirebaseEmulators } from './firebase';
import type {
  CommunityRequestCategory,
  FinancialReportStatus,
  PaymentStatus,
  Role,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  TicketType,
} from '../types/models';

export type AnalyticsFileType = 'image' | 'pdf' | 'document' | 'other';

export type AnalyticsAttachmentSection =
  | 'tickets'
  | 'ticket_evidence'
  | 'finance'
  | 'payments'
  | 'announcements'
  | 'requests'
  | 'expenses'
  | 'cover'
  | 'other';

export interface AnalyticsEventMap {
  login: {
    method: 'google' | 'password';
  };
  invite_accepted: {
    role: Role;
  };
  property_selected: {
    role: Role;
  };
  payment_created: {
    initial_status: PaymentStatus;
  };
  payment_receipt_submitted: {
    has_note: boolean;
    file_type: AnalyticsFileType;
  };
  payment_receipt_reviewed: {
    decision: 'approve' | 'reject';
  };
  payment_status_updated: {
    new_status: PaymentStatus;
  };
  financial_report_created: {
    status: FinancialReportStatus;
    ingress_count: number;
    egress_count: number;
    has_attachment: boolean;
  };
  financial_report_published: {
    has_attachment: boolean;
  };
  financial_report_viewed: {
    user_role: Role;
    report_month: string;
  };
  ticket_created: {
    request_type: TicketType;
    category: TicketCategory;
    priority: TicketPriority;
    has_attachment: boolean;
  };
  ticket_updated: {
    new_status: TicketStatus;
    has_comment: boolean;
    has_before_photo: boolean;
    has_after_photo: boolean;
  };
  community_request_created: {
    category: CommunityRequestCategory;
    poll_enabled: boolean;
    has_attachment: boolean;
  };
  poll_vote_cast: {
    is_vote_change: boolean;
  };
  community_comment_added: {
    user_role: Role;
  };
  announcement_created: {
    pinned: boolean;
    has_attachment: boolean;
  };
  announcement_viewed: {
    pinned: boolean;
    user_role: Role;
  };
  member_invited: {
    invited_role: Role;
  };
  unit_created: {
    has_tenant: boolean;
  };
  attachment_opened: {
    section: AnalyticsAttachmentSection;
    file_type: AnalyticsFileType;
    action: 'preview' | 'download';
  };
}

let analyticsPromise: Promise<Analytics | null> | null = null;

let activeAnalyticsContext: {
  role: Role | null;
  propertyId: string | null;
} = {
  role: null,
  propertyId: null,
};

function extractPropertyIdFromPath(pathname: string): string | null {
  const match = pathname.trim().match(/^\/p\/([^/]+)(?:\/|$)/);
  return match?.[1] ?? null;
}

function getContextEventParams(): Record<string, string> {
  const params: Record<string, string> = {};
  if (activeAnalyticsContext.role) {
    params.user_role = activeAnalyticsContext.role;
  }
  if (activeAnalyticsContext.propertyId) {
    params.property_id = activeAnalyticsContext.propertyId;
  }
  return params;
}

function resolveAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined' || isUsingFirebaseEmulators) {
    return Promise.resolve(null);
  }
  if (!analyticsPromise) {
    analyticsPromise = isSupported()
      .then((supported) => (supported ? getAnalytics(app) : null))
      .catch(() => null);
  }
  return analyticsPromise;
}

/**
 * Classifies MIME types into low-cardinality GA4 buckets without leaking filenames.
 */
export function classifyAttachmentMime(mimeType?: string): AnalyticsFileType {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (
    mime.includes('word') ||
    mime.includes('excel') ||
    mime.includes('spreadsheet') ||
    mime === 'text/csv' ||
    mime === 'text/plain'
  ) {
    return 'document';
  }
  return 'other';
}

/**
 * Extracts the module section from a Firebase Storage path (`properties/{id}/{section}/...`)
 * without exposing the property ID or filename.
 */
export function inferAttachmentSection(storagePath?: string): AnalyticsAttachmentSection {
  const match = (storagePath || '').match(/^properties\/[^/]+\/([^/]+)\//);
  const raw = match?.[1] || '';
  switch (raw) {
    case 'tickets':
      return 'tickets';
    case 'ticketEvidence':
      return 'ticket_evidence';
    case 'financialReports':
      return 'finance';
    case 'paymentReceipts':
      return 'payments';
    case 'announcements':
      return 'announcements';
    case 'requests':
      return 'requests';
    case 'expenses':
      return 'expenses';
    case 'cover':
      return 'cover';
    default:
      return 'other';
  }
}

const DEFAULT_PAGE_TITLE = 'Habita Property';

const ROUTE_PAGE_TITLES: Record<string, string> = {
  '/': 'Mis Propiedades — Habita Property',
  '/profile': 'Perfil — Habita Property',
  '/p/:propertyId': 'Resumen — Habita Property',
  '/p/:propertyId/dashboard': 'Resumen — Habita Property',
  '/p/:propertyId/units': 'Unidades — Habita Property',
  '/p/:propertyId/tickets': 'Mantenimiento y Quejas — Habita Property',
  '/p/:propertyId/requests': 'Solicitudes — Habita Property',
  '/p/:propertyId/announcements': 'Avisos — Habita Property',
  '/p/:propertyId/payments': 'Cuotas — Habita Property',
  '/p/:propertyId/finance': 'Finanzas — Habita Property',
  '/p/:propertyId/members': 'Miembros — Habita Property',
  '/p/:propertyId/settings': 'Configuración de Propiedad — Habita Property',
  '/p/:propertyId/profile': 'Configuración de Perfil — Habita Property',
};

/**
 * Normalizes dynamic property routes (`/p/<id>/finance` -> `/p/:propertyId/finance`)
 * so GA4 aggregates page metrics across all communities.
 */
export function normalizeAnalyticsPath(pathname: string): string {
  const trimmed = pathname.trim() || '/';
  const withoutTrailingSlash =
    trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
  return withoutTrailingSlash.replace(/^\/p\/[^/]+(\/|$)/, '/p/:propertyId$1');
}

export function getAnalyticsPageTitle(normalizedPath: string): string {
  return ROUTE_PAGE_TITLES[normalizedPath] ?? DEFAULT_PAGE_TITLE;
}

export function setAnalyticsUserContext(context: {
  role?: Role | null;
  propertyId?: string | null;
}): void {
  const nextRole = context.role ?? null;
  const nextPropertyId = context.propertyId ?? null;
  activeAnalyticsContext = {
    role: nextRole,
    propertyId: nextPropertyId,
  };

  void resolveAnalytics().then((analytics) => {
    if (!analytics) return;
    try {
      setUserProperties(analytics, {
        user_role: nextRole,
        property_id: nextPropertyId,
      });
    } catch {
      // Never block UI on analytics failures
    }
  });
}

export function trackPageView(pathname: string): void {
  const normalizedPath = normalizeAnalyticsPath(pathname);
  const pageTitle = getAnalyticsPageTitle(normalizedPath);
  const routePropertyId = extractPropertyIdFromPath(pathname);

  if (typeof document !== 'undefined') {
    document.title = pageTitle;
  }

  const eventParams: Record<string, string> = {
    page_path: normalizedPath,
    page_title: pageTitle,
  };
  if (routePropertyId) {
    eventParams.property_id = routePropertyId;
    if (activeAnalyticsContext.propertyId === routePropertyId && activeAnalyticsContext.role) {
      eventParams.user_role = activeAnalyticsContext.role;
    }
  }

  void resolveAnalytics().then((analytics) => {
    if (!analytics) return;
    try {
      logEvent(analytics, 'page_view', eventParams);
    } catch {
      // Never block UI on analytics failures
    }
  });
}

export function trackEvent<K extends keyof AnalyticsEventMap>(
  eventName: K,
  params: AnalyticsEventMap[K]
): void {
  const eventParams: Record<string, unknown> = {
    ...getContextEventParams(),
    ...(params as Record<string, unknown>),
  };

  void resolveAnalytics().then((analytics) => {
    if (!analytics) return;
    try {
      logEvent(analytics, eventName as string, eventParams);
    } catch {
      // Never block UI on analytics failures
    }
  });
}
