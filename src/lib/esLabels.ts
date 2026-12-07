import {
  CommunityRequestCategory,
  ExpenseCategory,
  FinancialReportStatus,
  IngressCategory,
  MemberStatus,
  PaymentStatus,
  Role,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  TicketType,
} from '../types/models';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrador',
  staff: 'Personal',
  owner: 'Dueño',
  tenant: 'Inquilino',
};

export const MEMBER_STATUS_LABEL: Record<MemberStatus, string> = {
  active: 'Activo',
  invited: 'Invitado',
};

export const TICKET_TYPE_LABEL: Record<TicketType, string> = {
  maintenance: 'Mantenimiento',
  request: 'Solicitud',
  complaint: 'Queja',
};

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Abierto',
  in_progress: 'En proceso',
  resolved: 'Resuelto',
};

export const REQUEST_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Abierta',
  in_progress: 'En revisión',
  resolved: 'Resuelta',
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  paid: 'Pagado',
  pending: 'Pendiente',
  overdue: 'Vencido',
  in_review: 'En revisión',
};

export const FINANCIAL_REPORT_STATUS_LABEL: Record<FinancialReportStatus, string> = {
  draft: 'Borrador',
  published: 'Publicado',
};

export const TICKET_CATEGORY_LABEL: Record<TicketCategory | string, string> = {
  Plumbing: 'Plomería',
  Electrical: 'Electricidad',
  HVAC: 'Climatización',
  'Common Areas': 'Áreas comunes',
  'Noise & Conduct': 'Ruido y convivencia',
  Security: 'Seguridad',
  Amenities: 'Amenidades',
  General: 'General',
  Appliances: 'Electrodomésticos',
};

export const COMMUNITY_CATEGORY_LABEL: Record<CommunityRequestCategory | string, string> = {
  Amenities: 'Amenidades',
  'Common Areas': 'Áreas comunes',
  'Rules & Policy': 'Reglamento y normas',
  'Parking & Traffic': 'Estacionamiento y tránsito',
  Security: 'Seguridad',
  Landscaping: 'Jardinería',
  'Events & Community': 'Eventos y comunidad',
  General: 'General',
};

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory | string, string> = {
  'Maintenance & Repairs': 'Mantenimiento y reparaciones',
  'Landscaping & Grounds': 'Jardinería y áreas verdes',
  'Utilities & Water': 'Servicios y agua',
  'Building Insurance': 'Seguro del edificio',
  'Security & Access': 'Seguridad y accesos',
  'Cleaning & Janitorial': 'Limpieza y conserjería',
  'Reserve Fund': 'Fondo de reserva',
  Administration: 'Administración',
};

export const INGRESS_CATEGORY_LABEL: Record<IngressCategory | string, string> = {
  'HOA Dues': 'Cuotas de mantenimiento',
  'Late Fees': 'Recargos por mora',
  'Amenity Rentals': 'Renta de amenidades',
  'Special Assessment': 'Cuota extraordinaria',
  'Interest & Returns': 'Intereses y rendimientos',
  'Other Income': 'Otros ingresos',
};

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMonthLabel(yyyyMm: string): string {
  const match = /^([0-9]{4})-([0-9]{2})$/.exec(yyyyMm);
  if (!match) return yyyyMm;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return yyyyMm;
  return `${SPANISH_MONTHS[monthIdx]} ${year}`;
}

export function formatRole(role?: Role | null): string {
  if (!role) return '';
  return ROLE_LABEL[role] || role;
}

export function formatTicketCategory(category: string): string {
  return TICKET_CATEGORY_LABEL[category] || category;
}

export function formatCommunityCategory(category: string): string {
  return COMMUNITY_CATEGORY_LABEL[category] || category;
}

export function formatExpenseCategory(category: string): string {
  return EXPENSE_CATEGORY_LABEL[category] || category;
}

export function formatIngressCategory(category: string): string {
  return INGRESS_CATEGORY_LABEL[category] || category;
}
