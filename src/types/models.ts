import { Timestamp } from 'firebase/firestore';

export type Role = 'admin' | 'staff' | 'owner' | 'tenant';
export type TicketType = 'maintenance' | 'request' | 'complaint';
export type TicketPriority = 'low' | 'medium' | 'high';
export type TicketStatus = 'open' | 'in_progress' | 'resolved';
export type PaymentStatus = 'paid' | 'pending' | 'overdue' | 'in_review';
export type FinancialReportStatus = 'draft' | 'published';
export type MemberStatus = 'active' | 'invited';
export type InviteStatus = 'pending' | 'accepted';

export const TICKET_TYPES: { value: TicketType; label: string }[] = [
  { value: 'maintenance', label: 'Mantenimiento' },
  { value: 'complaint', label: 'Queja' },
];

export const COMMUNITY_REQUEST_CATEGORIES = [
  'Amenities',
  'Common Areas',
  'Rules & Policy',
  'Parking & Traffic',
  'Security',
  'Landscaping',
  'Events & Community',
  'General',
] as const;

export type CommunityRequestCategory = (typeof COMMUNITY_REQUEST_CATEGORIES)[number];

export const TICKET_CATEGORIES = [
  'Plumbing',
  'Electrical',
  'HVAC',
  'Common Areas',
  'Noise & Conduct',
  'Security',
  'Amenities',
  'General',
] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const EXPENSE_CATEGORIES = [
  'Maintenance & Repairs',
  'Landscaping & Grounds',
  'Utilities & Water',
  'Building Insurance',
  'Security & Access',
  'Cleaning & Janitorial',
  'Reserve Fund',
  'Administration',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const INGRESS_CATEGORIES = [
  'HOA Dues',
  'Late Fees',
  'Amenity Rentals',
  'Special Assessment',
  'Interest & Returns',
  'Other Income',
] as const;

export type IngressCategory = (typeof INGRESS_CATEGORIES)[number];

// Verbatim validation bounds synchronized with firebase-blueprint.json and firestore.rules
export const FIELD_LIMITS = {
  NAME_MAX: 120,
  EMAIL_MAX: 200,
  PHONE_MAX: 30,
  ADDRESS_MAX: 240,
  COVER_IMAGE_MAX: 2048,
  UNIT_NUMBER_MAX: 32,
  TICKET_TITLE_MAX: 160,
  TICKET_DESC_MAX: 2000,
  TICKET_COMMENT_MAX: 1000,
  POLL_QUESTION_MAX: 200,
  POLL_OPTION_MAX: 100,
  POLL_OPTIONS_MAX: 6,
  ANNOUNCEMENT_TITLE_MAX: 160,
  ANNOUNCEMENT_BODY_MAX: 4000,
  EXPENSE_TITLE_MAX: 160,
  EXPENSE_VENDOR_MAX: 120,
  EXPENSE_NOTES_MAX: 1000,
  PAYMENT_NOTE_MAX: 300,
  REPORT_TITLE_MAX: 160,
  REPORT_SUMMARY_MAX: 2000,
  REPORT_ITEMS_MAX: 50,
  ATTACHMENT_NAME_MAX: 180,
  ATTACHMENT_MIME_MAX: 100,
  ATTACHMENT_URL_MAX: 2048,
  ATTACHMENT_PATH_MAX: 500,
  ATTACHMENT_SIZE_MAX: 10 * 1024 * 1024, // 10 MB in Firebase Storage
  PROPERTY_IDS_MAX: 50,
  HEX_COLOR_PATTERN: /^#[0-9a-fA-F]{6}$/,
  ISO_DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  ISO_MONTH_PATTERN: /^[0-9]{4}-[0-9]{2}$/,
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
} as const;

export interface AttachmentMeta {
  name: string;
  mimeType: string;
  size: number;
  url?: string;
  storagePath?: string;
  /** @deprecated legacy inline fallback for items created before Firebase Storage migration */
  dataUrl?: string;
}

export interface PendingAttachment {
  file: File;
  name: string;
  mimeType: string;
  size: number;
  previewUrl: string | null;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  propertyIds: string[];
  phone?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  photoUrl?: string;
  photoPath?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PropertyDoc {
  id: string;
  name: string;
  address: string;
  accentColor: string;
  coverImage?: string;
  coverImagePath?: string;
  createdAt: Timestamp | null;
  createdBy: string;
}

export interface MemberDoc {
  uid: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  unitNumber: string;
  status: MemberStatus;
  inviteId?: string;
  joinedAt: Timestamp | null;
}

export interface UnitDoc {
  id: string;
  unitNumber: string;
  floor: number;
  ownerUid?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  residentUid: string;
  residentName: string;
  residentEmail: string;
  residentPhone?: string;
  monthlyHoaDues: number;
  /** @deprecated legacy fallback for previously seeded documents */
  monthlyRent?: number;
}

export interface TicketDoc {
  id: string;
  requestType: TicketType;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  unitNumber: string;
  createdBy: string;
  createdByName: string;
  attachment?: AttachmentMeta | null;
  beforePhoto?: AttachmentMeta | null;
  afterPhoto?: AttachmentMeta | null;
  latestComment?: string;
  latestCommentBy?: string;
  latestCommentAt?: Timestamp | null;
  commentCount?: number;
  createdAt: Timestamp | null;
}

export interface TicketCommentDoc {
  id: string;
  body: string;
  status: TicketStatus;
  authorUid: string;
  authorName: string;
  authorRole: 'admin' | 'staff';
  beforePhoto?: AttachmentMeta | null;
  afterPhoto?: AttachmentMeta | null;
  createdAt: Timestamp | null;
}

export interface CommunityRequestDoc {
  id: string;
  title: string;
  description: string;
  category: CommunityRequestCategory;
  status: TicketStatus;
  unitNumber: string;
  createdBy: string;
  createdByName: string;
  attachment?: AttachmentMeta | null;
  pollEnabled: boolean;
  pollQuestion: string;
  pollOptions: string[];
  commentCount?: number;
  createdAt: Timestamp | null;
}

export interface CommunityCommentDoc {
  id: string;
  body: string;
  authorUid: string;
  authorName: string;
  authorRole: Role;
  authorUnit: string;
  createdAt: Timestamp | null;
}

export interface PollVoteDoc {
  id: string;
  voterUid: string;
  voterName: string;
  optionIndex: number;
  votedAt: Timestamp | null;
}

export interface AnnouncementDoc {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  authorName: string;
  attachment?: AttachmentMeta | null;
  createdAt: Timestamp | null;
}

export interface PaymentDoc {
  id: string;
  unitNumber: string;
  residentUid: string;
  ownerUid?: string;
  tenantUid?: string;
  amount: number;
  dueDate: string;
  status: PaymentStatus;
  paidAt: Timestamp | null;
  receipt?: AttachmentMeta | null;
  receiptNote?: string;
  receiptSubmittedAt?: Timestamp | null;
  receiptSubmittedByName?: string;
  reviewNote?: string;
  reviewedByName?: string;
  reviewedAt?: Timestamp | null;
}

export interface ExpenseDoc {
  id: string;
  title: string;
  vendor: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  notes: string;
  recordedBy: string;
  recordedByName: string;
  attachment?: AttachmentMeta | null;
  createdAt: Timestamp | null;
}

export interface FinancialIngressItem {
  id: string;
  description: string;
  category: string;
  amount: number;
}

export interface FinancialEgressItem {
  id: string;
  description: string;
  category: string;
  vendor: string;
  amount: number;
}

export interface FinancialReportDoc {
  id: string;
  month: string; // YYYY-MM
  title: string;
  summary: string;
  status: FinancialReportStatus;
  ingressItems: FinancialIngressItem[];
  egressItems: FinancialEgressItem[];
  openingBalance?: number;
  totalIngress: number;
  totalEgress: number;
  closingBalance?: number;
  attachment?: AttachmentMeta | null;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  publishedAt: Timestamp | null;
  publishedByName: string;
}

export interface PropertyInviteDoc {
  id: string;
  propertyId: string;
  propertyName: string;
  email: string;
  role: Role;
  unitNumber: string;
  invitedBy: string;
  invitedByName: string;
  status: InviteStatus;
  createdAt: Timestamp | null;
}

export interface PropertySummary {
  property: PropertyDoc;
  member: MemberDoc;
}
