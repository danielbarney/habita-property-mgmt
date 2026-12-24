# Habita Property — Features

## Multi-Tenant Workspaces & Access Control
- Multi-property hub (`PropertyHub`) with isolated workspaces per building/community
- Per-property role-based access control (RBAC): `admin`, `staff`, `owner`, and `tenant`
- Email/password and Google sign-in with email verification
- Property invitation workflow and member management (`MembersPage`)
- Custom property branding: accent color and cover image (`SettingsPage`)
- User profile management with avatar uploads (`ProfilePage`)

## Operations & Resident Services
- Role-aware dashboard with live summary cards (`DashboardPage`)
- Unit directory for staff/admins and "Mi Unidad" view for residents (`UnitsPage`)
- Maintenance & complaint tickets with categories, priorities, status workflow, comments, and before/after photo evidence (`TicketsPage`)
- Community requests with discussions, attachments, and resident polls/voting (`CommunityRequestsPage`)
- Community announcements with pinned notices and file attachments (`AnnouncementsPage`)

## Payments & Condominium Finances
- HOA dues & fee tracking per unit (`PaymentsPage`)
- Resident payment receipt uploads with staff/admin approve & reject review workflow
- Monthly financial reports with draft/published states, income & expense items, and file attachments (`FinancePage`)
- Expense tracking and auto-import of payments/expenses into financial reports
- Unified attachment preview and download viewer (images, PDFs, Office/CSV documents)

## Security, Analytics & Infrastructure
- Strict Firestore and Cloud Storage security rules enforcing tenant and role isolation
- Firebase App Check with reCAPTCHA Enterprise across Web, Firestore, Storage, and Cloud Functions v2
- Cloud Functions v2 backend with App Check verification and replay-protected audit logging
- Firebase Analytics (GA4) with per-route page titles, workspace (`property_id`), and `user_role` tracking
- Full Firebase Local Emulator Suite support for offline development and testing

## Planned Features & Optimizations
*(See [FUTURE_FEATURES_GUIDE.md](./FUTURE_FEATURES_GUIDE.md) for implementation details.)*
- Firestore query scoping by month/status, `orderBy` + `startAfter` cursor pagination, and lighter dashboard KPI reads
- Client-side image compression (WebP/JPEG resize + EXIF stripping) and tighter 2–5 MB image upload caps
- App Check token TTL tuning, orphaned Storage cleanup, and GCP billing budget alerts
