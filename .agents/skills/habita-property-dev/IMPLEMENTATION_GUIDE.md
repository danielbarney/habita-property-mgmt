# Habita Property — Full Application Implementation Guide

Complete architectural, security, data-model, and operational reference for **Habita Property**, a multi-tenant HOA and residential property management web application (Spanish UI) backed by Firebase.

---

## 1. Architecture & Tech Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| **Frontend** | React 19, TypeScript, React Router v7 | Code-split SPA (`React.lazy` per page) |
| **Bundler** | Vite 8 (Rolldown) | Dedicated vendor chunks (`react-vendor`, `firebase-vendor`, `icons-vendor`) |
| **Styling** | Tailwind CSS v4 (`@tailwindcss/vite`) | Clean enterprise SaaS styling, tabular numerals, Spanish copy |
| **Authentication** | Firebase Authentication | Google Sign-In + Email/Password with mandatory `email_verified` gate |
| **Database** | Cloud Firestore (`(default)`) | Multi-tenant isolation under `/properties/{propertyId}/...` |
| **File Storage** | Firebase Storage | 10 MB max per file, strict MIME allowlist, tenant-scoped paths |
| **Backend API** | Cloud Functions v2 (Node 22, TypeScript) | Callable (`onCall`) + HTTP (`onRequest`) functions in `/functions` |
| **Abuse Protection** | Firebase App Check (reCAPTCHA Enterprise) | Enforced across client SDK, Storage, Firestore, and Cloud Functions |
| **Hosting** | Firebase Hosting | SPA rewrite to `dist/index.html` (`firebase.json`) |

**Firebase Project:** `habita-property-mgmt` (`.firebaserc`).

---

## 2. Repository Structure

```text
/
├── index.html                      # SPA entry point & HTML metadata
├── vite.config.ts                  # Vite 8 + Tailwind v4 + manual chunking
├── firebase.json                   # Firestore, Storage, Functions, Hosting, Emulators config
├── .firebaserc                     # Default Firebase project alias
├── .env.example                    # Environment variable template (no secrets)
├── .env.emulators                  # Non-secret Vite mode config for local emulators
├── firestore.rules                 # Multi-tenant RBAC + field-validation Firestore rules
├── firestore.rules.test.ts         # Rules test suite
├── storage.rules                   # Tenant-scoped Firebase Storage rules
├── firebase-blueprint.json         # Synchronized schema & validation reference
├── APP_CHECK_SETUP.md              # Step-by-step App Check + Identity Platform rollout guide
├── scripts/
│   ├── setup_property.sh           # Admin CLI script to bootstrap a property & initial admin
│   └── link_member.sh              # Admin CLI script to link an existing user to a property
├── functions/                      # Cloud Functions v2 workspace (Node 22, ESM TypeScript)
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts                # verifyPropertySession, logSensitiveAuditAction, protectedHealth
│       └── middleware/appCheck.ts  # Strict CORS allowlist, Bearer Auth & App Check verification
└── src/
    ├── main.tsx                    # React root mount
    ├── App.tsx                     # Router, lazy page imports, auth/verification/offline gates
    ├── index.css                   # Tailwind v4 entry & typography defaults
    ├── types/models.ts             # Canonical TypeScript interfaces & FIELD_LIMITS bounds
    ├── contexts/
    │   ├── AuthContext.tsx         # Auth session, /users/{uid} sync, invites, profile updates
    │   └── PropertyContext.tsx     # Active property, canonical role, member state
    ├── lib/
    │   ├── firebase.ts             # Firebase init, App Check, Emulator mode & loopback guard
    │   ├── analytics.ts            # Privacy-safe GA4 / Firebase Analytics event & route tracker
    │   ├── attachments.ts          # Client validation, Storage upload/delete helpers
    │   ├── esLabels.ts             # Spanish labels & month/category formatters
    │   └── friendlyErrors.ts       # User-facing Spanish error translation (incl. App Check)
    ├── services/
    │   ├── propertyService.ts      # Firestore queries, payments subscription, report carryover helpers
    │   └── functionsService.ts     # Typed wrappers for callable & HTTP Cloud Functions
    ├── components/
    │   ├── AuthView.tsx            # Sign-in screen (Google + Email/Password)
    │   ├── VerifyEmailView.tsx     # Mandatory email-verification blocker with resend/recheck
    │   ├── PropertyHub.tsx         # Multi-property selector & pending invite acceptance
    │   ├── WorkspaceLayout.tsx     # Property shell (sidebar navigation + outlet)
    │   ├── Navbar.tsx              # Top navigation & workspace switcher
    │   ├── RoleGuard.tsx           # Client-side role gate (mirrors Firestore rules)
    │   ├── DetailPanelShell.tsx    # Shared full-width bottom detail panel container
    │   ├── AttachmentViewer.tsx    # Inline image/PDF preview & download helper
    │   ├── HoaCompliancePieChart.tsx    # Interactive SVG donut chart for HOA fee compliance
    │   ├── EgressCategoryPieChart.tsx   # Interactive SVG donut chart for monthly egress breakdown
    │   └── ErrorBoundary.tsx       # React crash boundary
    └── pages/
        ├── DashboardPage.tsx       # Operational KPIs, HOA & egress pie charts, active feed
        ├── UnitsPage.tsx           # Unit directory, owners, tenants & monthly HOA dues
        ├── TicketsPage.tsx         # Private maintenance & complaints + staff work evidence
        ├── CommunityRequestsPage.tsx # Community proposals, comments & live polls
        ├── AnnouncementsPage.tsx   # Pinned community notices with attachments
        ├── PaymentsPage.tsx        # Monthly HOA fees, SPEI receipt upload & staff review
        ├── FinancePage.tsx         # Monthly financial reports, automatic balance carryover & pie chart
        ├── MembersPage.tsx         # Member roster, role management & invite issuance
        ├── SettingsPage.tsx        # Property name, address, accent color & cover photo
        └── ProfilePage.tsx         # User profile, avatar upload & emergency contact
```

---

## 3. Firestore Database Schema & Document Mutation Map

All tenant data is isolated under `properties/{propertyId}`. Field constraints (`FIELD_LIMITS` in `src/types/models.ts`) are mirrored verbatim in `firestore.rules` and `firebase-blueprint.json`.

### 3.1 Shared Embedded Object Types

#### `AttachmentMeta` (used by `tickets`, `comments`, `requests`, `announcements`, `payments`, `expenses`, `financialReports`)
| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `name` | `string` | Yes | 1–180 chars |
| `mimeType` | `string` | Yes | 3–100 chars (JPEG/PNG/WEBP/GIF, PDF, TXT, CSV, DOC/DOCX, XLS/XLSX) |
| `size` | `number` | Yes | `1` to `10,485,760` bytes (10 MB max) |
| `url` | `string` | Yes | 10–2048 chars, `^https://` |
| `storagePath` | `string` | Yes | 10–500 chars, `^properties/` |

#### `FinancialIngressItem` (`financialReports.ingressItems[]`, max 50 items)
`{ id: string (<=64), description: string (1–160), category: string (<=80), amount: number (0–10,000,000) }`

#### `FinancialEgressItem` (`financialReports.egressItems[]`, max 50 items)
`{ id: string (<=64), description: string (1–160), category: string (<=80), vendor: string (<=120), amount: number (0–10,000,000) }`

---

### 3.2 Complete Collection Schemas

#### 1. `users/{userId}`
Private user profile storing identity and a bounded pointer list of joined properties (never stores roles).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `name` | `string` | Yes | 1–120 chars |
| `email` | `string` | Yes | 3–200 chars, lowercase |
| `propertyIds` | `string[]` | Yes | Max 50 property IDs |
| `phone` | `string` | No | Max 30 chars |
| `emergencyContactName` | `string` | No | Max 120 chars |
| `emergencyContactPhone` | `string` | No | Max 30 chars |
| `photoUrl` | `string` | No | Max 2048 chars (avatar Storage URL) |
| `photoPath` | `string` | No | Max 500 chars (`users/{uid}/avatar/...`) |
| `createdAt` | `Timestamp` | Yes | Server timestamp |
| `updatedAt` | `Timestamp` | Yes | Server timestamp |

#### 2. `propertyInvites/{inviteId}`
Email-addressed invitations allowing admins to onboard residents without reading `/users`.

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `propertyId` | `string` | Yes | `^[a-zA-Z0-9_-]{1,128}$` |
| `propertyName` | `string` | Yes | 1–120 chars |
| `email` | `string` | Yes | 3–200 chars, lowercase |
| `role` | `enum` | Yes | `'admin' \| 'staff' \| 'owner' \| 'tenant'` |
| `unitNumber` | `string` | Yes | Max 32 chars (may be empty for staff/admin) |
| `invitedBy` | `string` | Yes | Inviter UID |
| `invitedByName` | `string` | Yes | 1–120 chars |
| `status` | `enum` | Yes | `'pending' \| 'accepted'` |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 3. `properties/{propertyId}`
Root tenant workspace document.

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `name` | `string` | Yes | 1–120 chars |
| `address` | `string` | Yes | 1–240 chars |
| `accentColor` | `string` | Yes | `^#[0-9a-fA-F]{6}$` |
| `coverImage` | `string` | No | Max 2048 chars |
| `coverImagePath` | `string` | No | Max 500 chars (`properties/{id}/cover/...`) |
| `createdBy` | `string` | Yes | Creator UID |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 4. `properties/{propertyId}/members/{userId}`
**Canonical source of truth for per-property RBAC** (checked by `firestore.rules`, `storage.rules`, and Cloud Functions).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `uid` | `string` | Yes | Matches document ID `{userId}` |
| `name` | `string` | Yes | 1–120 chars |
| `email` | `string` | Yes | 3–200 chars, lowercase |
| `phone` | `string` | No | Max 30 chars |
| `role` | `enum` | Yes | `'admin' \| 'staff' \| 'owner' \| 'tenant'` |
| `unitNumber` | `string` | Yes | Max 32 chars |
| `status` | `enum` | Yes | `'active' \| 'invited'` |
| `inviteId` | `string` | No | Invite doc ID used on join |
| `joinedAt` | `Timestamp` | Yes | Server timestamp |

#### 5. `properties/{propertyId}/units/{unitId}`
Physical units requiring 1 owner and optionally 1 tenant (must be distinct UIDs).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `unitNumber` | `string` | Yes | 1–32 chars |
| `floor` | `number` | Yes | Integer `-5` to `200` |
| `ownerUid` | `string` | Yes | Member UID (`^[a-zA-Z0-9_-]{1,128}$`) |
| `ownerName` | `string` | Yes | 1–120 chars |
| `ownerEmail` | `string` | Yes | 3–200 chars |
| `ownerPhone` | `string` | No | Max 30 chars |
| `residentUid` | `string` | Yes | Tenant UID or `""` if owner-occupied/vacant |
| `residentName` | `string` | Yes | Max 120 chars (or `""`) |
| `residentEmail` | `string` | Yes | Max 200 chars (or `""`) |
| `residentPhone` | `string` | No | Max 30 chars |
| `monthlyHoaDues` | `number` | Yes | `0` to `100,000` |

#### 6. `properties/{propertyId}/tickets/{ticketId}`
Private maintenance issues and complaints (visible only to creator + staff/admin).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `requestType` | `enum` | Yes | `'maintenance' \| 'request' \| 'complaint'` |
| `title` | `string` | Yes | 1–160 chars |
| `description` | `string` | Yes | 1–2000 chars |
| `category` | `enum` | Yes | `Plumbing`, `Electrical`, `HVAC`, `Common Areas`, `Noise & Conduct`, `Security`, `Amenities`, `General`, `Appliances` |
| `priority` | `enum` | Yes | `'low' \| 'medium' \| 'high'` |
| `status` | `enum` | Yes | `'open' \| 'in_progress' \| 'resolved'` |
| `unitNumber` | `string` | Yes | 1–32 chars |
| `createdBy` | `string` | Yes | Author UID |
| `createdByName` | `string` | Yes | 1–120 chars |
| `attachment` | `AttachmentMeta` | No | Resident-uploaded photo/document |
| `beforePhoto` | `AttachmentMeta` | No | Staff work-evidence photo |
| `afterPhoto` | `AttachmentMeta` | No | Staff completion-evidence photo |
| `latestComment` | `string` | No | Denormalized preview (max 1000 chars) |
| `latestCommentBy` | `string` | No | Author name (1–120 chars) |
| `latestCommentAt` | `Timestamp` | No | Server timestamp |
| `commentCount` | `number` | No | Atomically incremented via `increment(1)` |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 7. `properties/{propertyId}/tickets/{ticketId}/comments/{commentId}`
Chronological staff/admin updates and before/after work evidence on a ticket.

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `body` | `string` | Yes | 1–1000 chars |
| `status` | `enum` | Yes | `'open' \| 'in_progress' \| 'resolved'` |
| `authorUid` | `string` | Yes | Staff/Admin UID |
| `authorName` | `string` | Yes | 1–120 chars |
| `authorRole` | `enum` | Yes | `'admin' \| 'staff'` |
| `beforePhoto` | `AttachmentMeta` | No | Optional evidence photo |
| `afterPhoto` | `AttachmentMeta` | No | Optional evidence photo |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 8. `properties/{propertyId}/requests/{requestId}`
Community-visible proposals with optional live poll.

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `title` | `string` | Yes | 1–160 chars |
| `description` | `string` | Yes | 1–2000 chars |
| `category` | `enum` | Yes | `Amenities`, `Common Areas`, `Rules & Policy`, `Parking & Traffic`, `Security`, `Landscaping`, `Events & Community`, `General` |
| `status` | `enum` | Yes | `'open' \| 'in_progress' \| 'resolved'` |
| `unitNumber` | `string` | Yes | 1–32 chars |
| `createdBy` | `string` | Yes | Author UID |
| `createdByName` | `string` | Yes | 1–120 chars |
| `attachment` | `AttachmentMeta` | No | Optional photo/document |
| `pollEnabled` | `boolean` | Yes | Enables poll voting subcollection |
| `pollQuestion` | `string` | Yes | Max 200 chars (`""` when disabled) |
| `pollOptions` | `string[]` | Yes | `[]` when disabled; 2–6 options (max 100 chars each) when enabled |
| `commentCount` | `number` | No | Synced on comment create/delete |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 9. `properties/{propertyId}/requests/{requestId}/comments/{commentId}`
Community discussion comments posted by any property member.

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `body` | `string` | Yes | 1–1000 chars |
| `authorUid` | `string` | Yes | Member UID |
| `authorName` | `string` | Yes | 1–120 chars |
| `authorRole` | `enum` | Yes | `'admin' \| 'staff' \| 'owner' \| 'tenant'` |
| `authorUnit` | `string` | Yes | Max 32 chars |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 10. `properties/{propertyId}/requests/{requestId}/votes/{voterUid}`
One-vote-per-member poll record (document ID = `voterUid`).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `voterUid` | `string` | Yes | Matches document ID `{voterUid}` |
| `voterName` | `string` | Yes | 1–120 chars |
| `optionIndex` | `number` | Yes | Integer index into parent `pollOptions[]` |
| `votedAt` | `Timestamp` | Yes | Server timestamp |

#### 11. `properties/{propertyId}/announcements/{announcementId}`
Property-wide notices published by staff/admin.

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `title` | `string` | Yes | 1–160 chars |
| `body` | `string` | Yes | 1–4000 chars |
| `pinned` | `boolean` | Yes | Sorts pinned notices to top |
| `authorName` | `string` | Yes | 1–120 chars |
| `attachment` | `AttachmentMeta` | No | Optional photo/document |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 12. `properties/{propertyId}/payments/{paymentId}`
HOA dues assessment and SPEI transfer verification record (visible to the unit's owner, tenant, and staff/admin).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `unitNumber` | `string` | Yes | 1–32 chars |
| `residentUid` | `string` | Yes | Primary assigned member UID |
| `ownerUid` | `string` | No | Unit owner UID (for unit-scoped queries) |
| `tenantUid` | `string` | No | Unit tenant UID (for unit-scoped queries) |
| `amount` | `number` | Yes | `0` to `1,000,000` |
| `dueDate` | `string` | Yes | `YYYY-MM-DD` |
| `status` | `enum` | Yes | `'paid' \| 'pending' \| 'overdue' \| 'in_review'` |
| `paidAt` | `Timestamp \| null` | Yes | Set on approval/paid; `null` otherwise |
| `receipt` | `AttachmentMeta` | No | SPEI transfer receipt (`paymentReceipts/{uid}/...`) |
| `receiptNote` | `string` | No | Max 300 chars (reference/folio) |
| `receiptSubmittedAt` | `Timestamp` | No | Server timestamp |
| `receiptSubmittedByName` | `string` | No | Max 120 chars |
| `reviewNote` | `string` | No | Max 300 chars (rejection reason) |
| `reviewedByName` | `string` | No | Max 120 chars |
| `reviewedAt` | `Timestamp` | No | Server timestamp |

#### 13. `properties/{propertyId}/expenses/{expenseId}`
Internal itemized HOA expenses (staff/admin only).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `title` | `string` | Yes | 1–160 chars |
| `vendor` | `string` | Yes | 1–120 chars |
| `category` | `enum` | Yes | `Maintenance & Repairs`, `Landscaping & Grounds`, `Utilities & Water`, `Building Insurance`, `Security & Access`, `Cleaning & Janitorial`, `Reserve Fund`, `Administration` |
| `amount` | `number` | Yes | `0` to `1,000,000` |
| `date` | `string` | Yes | `YYYY-MM-DD` |
| `notes` | `string` | Yes | Max 1000 chars |
| `recordedBy` | `string` | Yes | Staff/Admin UID |
| `recordedByName` | `string` | Yes | 1–120 chars |
| `attachment` | `AttachmentMeta` | No | Invoice/receipt attachment |
| `createdAt` | `Timestamp` | Yes | Server timestamp |

#### 14. `properties/{propertyId}/financialReports/{reportId}`
Monthly financial statements with automatic balance carryover (visible to residents once `status == 'published'`).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `month` | `string` | Yes | `YYYY-MM` |
| `title` | `string` | Yes | 1–160 chars |
| `summary` | `string` | Yes | Admin notes (max 2000 chars) |
| `status` | `enum` | Yes | `'draft' \| 'published'` |
| `ingressItems` | `FinancialIngressItem[]` | Yes | Max 50 line items |
| `egressItems` | `FinancialEgressItem[]` | Yes | Max 50 line items |
| `openingBalance` | `number` | No | Signed `-10M` to `+10M`; auto-carried from prior month's `closingBalance` in `FinancePage.tsx` (with out-of-sync detection & one-click resync) |
| `totalIngress` | `number` | Yes | Sum of `ingressItems` (`0` to `10M`) |
| `totalEgress` | `number` | Yes | Sum of `egressItems` (`0` to `10M`) |
| `closingBalance` | `number` | No | Signed `-20M` to `+20M` (`openingBalance + totalIngress - totalEgress`) |
| `attachment` | `AttachmentMeta \| null` | No | Optional PDF/bank statement |
| `createdBy` | `string` | Yes | Author UID |
| `createdByName` | `string` | Yes | 1–120 chars |
| `createdAt` | `Timestamp` | Yes | Server timestamp |
| `updatedAt` | `Timestamp` | Yes | Server timestamp |
| `publishedAt` | `Timestamp \| null` | Yes | Set when published; `null` when draft |
| `publishedByName` | `string` | Yes | Max 120 chars (`""` when draft) |

#### 15. `properties/{propertyId}/auditLogs/{auditId}`
Append-only audit trail written exclusively server-side via Admin SDK (clients have no write access).

| Field | Type | Required | Constraints / Notes |
| --- | --- | --- | --- |
| `actorUid` | `string` | Yes | Verified `admin` or `staff` UID |
| `actorRole` | `enum` | Yes | `'admin' \| 'staff'` |
| `action` | `string` | Yes | `^[a-z0-9_.:-]{2,64}$` |
| `targetId` | `string \| null` | Yes | Optional affected doc ID |
| `summary` | `string` | Yes | 1–500 chars |
| `appCheckAppId` | `string \| null` | Yes | Verified App Check App ID |
| `createdAt` | `Timestamp` | Yes | Admin `FieldValue.serverTimestamp()` |

---

### 3.3 Document Mutation Matrix (Which Functions Update Which Documents)

Every Firestore write in the repository is centralized in `src/services/propertyService.ts`, `src/contexts/`, `functions/src/index.ts`, and `scripts/`.

| Collection | Create | Update | Delete | Atomic Side Effects / Storage Cleanup |
| --- | --- | --- | --- | --- |
| **`users/{uid}`** | `AuthContext` (`onAuthStateChanged` bootstrap); `scripts/setup_property.sh`; `scripts/link_member.sh` | `AuthContext.updateUserProfile`; `AuthContext.acceptInvite` (appends `propertyIds`); `propertyService.deletePropertyWorkspace` (removes `propertyId`); `scripts/setup_property.sh`; `scripts/link_member.sh` | — | `updateUserProfile` uploads/deletes avatar in Storage (`users/{uid}/avatar/...`) and best-effort syncs `name`/`phone` to all `/members/{uid}` docs |
| **`propertyInvites/{id}`** | `propertyService.createPropertyInvite` | `AuthContext.acceptInvite` (`status → 'accepted'`); `scripts/link_member.sh` (`status → 'accepted'`) | `propertyService.revokePropertyInvite`; `propertyService.deletePropertyWorkspace` | `acceptInvite` runs a single `writeBatch` touching `propertyInvites`, `members/{uid}`, and `users/{uid}` |
| **`properties/{id}`** | `scripts/setup_property.sh` | `propertyService.updatePropertySettings` | `propertyService.deletePropertyWorkspace` | `updatePropertySettings` uploads new cover photo & removes old `coverImagePath`; `deletePropertyWorkspace` cascades all subcollections, invites, Storage files, and `users/{uid}.propertyIds` |
| **`.../members/{uid}`** | `AuthContext.acceptInvite`; `scripts/setup_property.sh`; `scripts/link_member.sh` | `propertyService.updateMemberRoleAndUnit`; `PropertyContext` (`status: 'invited' → 'active'` on workspace load); `AuthContext.updateUserProfile` (`name`/`phone` sync); `propertyService.createUnit` / `updateUnitAssignments` / `deleteUnit` (`unitNumber` sync); `scripts/link_member.sh` | `propertyService.removeMember`; `propertyService.deletePropertyWorkspace` | Unit mutations update `owner` and `tenant` member `unitNumber` fields atomically in the same `writeBatch` |
| **`.../units/{id}`** | `propertyService.createUnit`; `scripts/link_member.sh` (when role is `owner` and unit is new) | `propertyService.updateUnitAssignments`; `scripts/link_member.sh` (updates owner or tenant fields) | `propertyService.deleteUnit`; `propertyService.deletePropertyWorkspace` | `createUnit` / `updateUnitAssignments` / `deleteUnit` batch-update assigned and cleared `members/{uid}.unitNumber` |
| **`.../tickets/{id}`** | `propertyService.createTicket` | `propertyService.updateTicketWithComment` (`status`, `priority`, `beforePhoto`, `afterPhoto`, `latestComment*`, `commentCount`) | `propertyService.deletePropertyWorkspace` | Rolls back Storage attachment if Firestore write fails; deletes `tickets/{id}/comments` + evidence photos on workspace delete |
| **`.../tickets/{id}/comments/{cid}`** | `propertyService.updateTicketWithComment` (batched with parent ticket update) | — (append-only) | `propertyService.deletePropertyWorkspace` | Uploads `beforePhoto` / `afterPhoto` to `ticketEvidence/`; cleans up Storage on error or workspace delete |
| **`.../requests/{id}`** | `propertyService.createCommunityRequest` | `propertyService.updateCommunityRequestStatus`; `propertyService.addCommunityRequestComment` (`commentCount + 1`); `propertyService.deleteCommunityRequestComment` (`commentCount - 1`) | `propertyService.deleteCommunityRequest`; `propertyService.deletePropertyWorkspace` | `deleteCommunityRequest` batch-deletes child `comments` and `votes`, deletes the request doc, and removes its Storage attachment |
| **`.../requests/{id}/comments/{cid}`** | `propertyService.addCommunityRequestComment` (batched with parent `commentCount`) | — | `propertyService.deleteCommunityRequestComment` (batched with parent `commentCount`); `deleteCommunityRequest`; `deletePropertyWorkspace` | Always batched with parent `requests/{id}.commentCount` |
| **`.../requests/{id}/votes/{uid}`** | `propertyService.castPollVote` (`setDoc` keyed by `voterUid`) | `propertyService.castPollVote` (overwrites voter's choice) | `propertyService.deleteCommunityRequest`; `propertyService.deletePropertyWorkspace` | Document ID = `voterUid` guarantees one vote per member |
| **`.../announcements/{id}`** | `propertyService.createAnnouncement` | `propertyService.toggleAnnouncementPin` | `propertyService.deleteAnnouncement`; `propertyService.deletePropertyWorkspace` | Cleans up Storage attachment on create rollback or delete |
| **`.../payments/{id}`** | `propertyService.createPayment` | `propertyService.updatePaymentStatus`; `propertyService.submitPaymentReceipt` (`status → 'in_review'`, attaches SPEI receipt); `propertyService.reviewPaymentReceipt` (`approve → 'paid'` or `reject → 'pending'\|'overdue'`) | `propertyService.deletePropertyWorkspace` | `submitPaymentReceipt` uploads to `paymentReceipts/{uid}/...` and deletes any superseded receipt after commit |
| **`.../expenses/{id}`** | `propertyService.createExpense` | — | `propertyService.deleteExpense`; `propertyService.deletePropertyWorkspace` | Cleans up Storage invoice attachment on create rollback or delete |
| **`.../financialReports/{id}`** | `propertyService.createFinancialReport` | `propertyService.updateFinancialReport` (also used by `FinancePage.tsx` carryover resync); `propertyService.publishFinancialReport`; `propertyService.unpublishFinancialReport` | `propertyService.deleteFinancialReport`; `propertyService.deletePropertyWorkspace` | Recalculates `totalIngress`, `totalEgress`, `closingBalance`; replaces/removes Storage attachment cleanly |
| **`.../auditLogs/{id}`** | **Cloud Function:** `functions/src/index.ts` → `logSensitiveAuditAction` (called via `functionsService.recordSensitiveAuditAction`) | — (immutable) | — (immutable) | Enforces `enforceAppCheck: true`, `consumeAppCheckToken: true`, verified Auth, and active `admin`/`staff` membership |

### 3.4 Firebase Storage Paths (`storage.rules`)
All paths default-deny unless explicitly matched and verified via Firestore membership lookup:
- `properties/{propertyId}/cover/{fileName}` — members read; admin create/delete (images only, ≤10 MB)
- `properties/{propertyId}/announcements/{fileName}` — members read; staff/admin create/delete
- `properties/{propertyId}/tickets/{fileName}` & `requests/{fileName}` — members read/create; admin delete
- `properties/{propertyId}/ticketEvidence/{fileName}` & `financialReports/{fileName}` — members read; staff/admin create
- `properties/{propertyId}/expenses/{fileName}` — staff/admin only
- `properties/{propertyId}/paymentReceipts/{residentUid}/{fileName}` — `residentUid` or staff/admin read; `residentUid` create/delete; admin delete
- `users/{userId}/avatar/{fileName}` — verified users read; `userId` create/delete (images only, ≤10 MB)

---

## 4. Roles, Authentication & Security Model

### Authentication Flow (`AuthContext.tsx` & `App.tsx`)
1. Users authenticate via **Google Sign-In** or **Email/Password** (`AuthView`).
2. Unverified accounts are blocked by `VerifyEmailView` (`request.auth.token.email_verified == true` is also enforced in `firestore.rules`, `storage.rules`, and Cloud Functions).
3. On first verified login, `users/{uid}` is bootstrapped, properties are loaded alongside their canonical `/members/{uid}` records, and pending invites matching the user's lowercase email are queried.
4. Accepting an invite executes an atomic `writeBatch` that marks the invite `accepted`, creates `properties/{propertyId}/members/{uid}`, and appends `propertyId` to `users/{uid}.propertyIds`.

### Role Permissions Matrix

| Feature / Collection | `admin` | `staff` | `owner` / `tenant` |
| --- | --- | --- | --- |
| Property settings & cover photo | Read / Write | Read | Read |
| Members & invites | Full CRUD / Roles | Read | Read (roster) |
| Units directory | Full CRUD | Full CRUD | Own unit only |
| Maintenance & complaints (`tickets`) | All property tickets | All property tickets | Own tickets only |
| Community requests & polls (`requests`) | All + status mgmt | All + status mgmt | All + vote & create |
| Announcements | Create / Pin / Delete | Create / Pin / Delete | Read |
| HOA Payments & SPEI review (`payments`) | All + approve/reject | All + approve/reject | Own unit only + upload SPEI |
| Monthly Financial Reports (`financialReports`) | Drafts + Publish + Delete | Drafts + Publish | Published reports only |
| Internal Expenses (`expenses`) | Full CRUD | Create / Read | No access |

> **Important Tenant Isolation Detail:** Both `DashboardPage` and `PaymentsPage` branch their Firestore queries based on `isStaffOrAdmin` so residents never issue unauthorized `list` queries on `/units`, draft `/financialReports`, or other units' `/payments`.

---

## 5. Key Frontend Modules & Workflows

- **Summary Dashboard (`DashboardPage.tsx`):**
  - Top 4-metric KPI strip: open tickets, collected HOA fees, outstanding/SPEI-review fees, and latest published report closing balance.
  - Side-by-side interactive SVG pie charts:
    1. **HOA Compliance (`HoaCompliancePieChart`)**: percentage of units up to date on maintenance fees (for staff/admin) or the resident's own unit fee status (for owners/tenants).
    2. **Latest Month Egress (`EgressCategoryPieChart`)**: category breakdown for the latest published month with the month explicitly labeled in the header.
  - Bottom two-column operational feed: active maintenance/complaints and pinned/recent community announcements.
- **Finance (`FinancePage.tsx`):**
  - Master table of monthly reports (search + `Todos` / `Publicados` / `Borradores` filters) paired with a full-width `DetailPanelShell`.
  - Displays `Saldo inicial` (carryover), `Ingresos del mes`, `Egresos del mes`, `Resultado del mes`, and `Saldo acumulado`.
  - Renders itemized ingress & egress tables, **Notas de la administración**, and the interactive **Distribución de egresos por categoría** pie chart directly below admin notes.
- **Maintenance & Complaints (`TicketsPage.tsx`):**
  - Master table + `DetailPanelShell` with status progression (`open` → `in_progress` → `resolved`), comment timeline, and staff before/after photo evidence uploads.
- **HOA Payments (`PaymentsPage.tsx`):**
  - Unit fee tracking, resident SPEI transfer receipt upload (stored under private `paymentReceipts/{residentUid}/...`), and staff approve/reject workflow with review notes.

---

## 6. Cloud Functions v2 & App Check

Located in `/functions` (Node 22, `firebase-functions@^7.2.6`, `firebase-admin@^14.5.1`, region `us-central1`):

1. **`verifyPropertySession` (`onCall`)** — Enforces `enforceAppCheck: true`, verified Auth token, and active property membership; returns verified `{ uid, propertyId, role, unitNumber, appCheckVerified }`.
2. **`logSensitiveAuditAction` (`onCall`)** — Enforces `enforceAppCheck: true` **and** replay protection (`consumeAppCheckToken: true`, invoked from the client with `{ limitedUseAppCheckTokens: true }`). Restricted to active `admin` / `staff` members; writes immutable entries to `properties/{propertyId}/auditLogs`.
3. **`protectedHealth` (`onRequest`)** — Demonstrates strict origin-allowlisted CORS (`applyStrictCors`), Firebase Auth Bearer verification (`verifyBearerIdToken`), and manual `X-Firebase-AppCheck` header verification (`verifyAppCheckHeader`).

### Client App Check (`src/lib/firebase.ts`)
- Uses `ReCaptchaEnterpriseProvider` with `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` and `isTokenAutoRefreshEnabled: true`.
- In `DEV` against real Firebase, supports `VITE_APPCHECK_DEBUG_TOKEN` (stripped completely from production builds).
- Automatically attaches App Check tokens to Firestore, Storage, and `httpsCallable` calls; exposes `getAppCheckTokenHeader()` for custom `onRequest` fetches.
- See `APP_CHECK_SETUP.md` for reCAPTCHA Enterprise key creation, IAM role setup (`roles/firebaseappcheck.tokenVerifier`), Identity Platform Auth protection, and staged enforcement rollout.

---

## 7. Local Development, Emulators & Build Modes

The app supports switching between **live Firebase** and the **Firebase Local Emulator Suite** via Vite modes without editing `.env` files:

| Command | Mode | Backend Target | App Check |
| --- | --- | --- | --- |
| `npm run dev` | `development` | Real Firebase (`habita-property-mgmt`) | Enabled (uses `VITE_APPCHECK_DEBUG_TOKEN` in dev) |
| `npm run emulators` | — | Starts Auth (`9099`), Firestore (`8080`), Storage (`9199`), Functions (`5001`), Hosting (`5000`), UI (`4000`) | — |
| `npm run dev:emulators` | `emulators` (`.env.emulators`) | Local Emulators (`127.0.0.1`) | Skipped automatically |
| `npm run build:emulators` | `emulators` (`.env.emulators`) | Compiled bundle pointing to Local Emulators | Skipped automatically |
| `npm run build` | `production` | Real Firebase (emulator code stripped out) | Enabled (reCAPTCHA Enterprise) |
| `npm run lint` | — | TypeScript typecheck (`tsc --noEmit`) | — |

### Safety Guards Built Into Emulator Mode
- **Production lock (`src/lib/firebase.ts`):** `import.meta.env.MODE !== 'production'` guarantees `npm run build` can never connect to emulators.
- **Loopback host check:** Loopback emulator hosts (`127.0.0.1` / `localhost`) only activate when the browser itself is on `localhost` / `127.0.0.1` / `[::1]`, preventing remote HTTPS previews (such as AI Studio) from attempting unreachable loopback connections even if `VITE_USE_FIREBASE_EMULATORS` is set.
- **Cloud Functions emulator:** `firebase emulators:start` automatically injects `FUNCTIONS_EMULATOR=true` and all Admin SDK emulator host env vars—no separate Cloud Functions env config is required. `functions/src/middleware/appCheck.ts` allows local dev/hosting origins and skips missing `X-Firebase-AppCheck` headers strictly when `FUNCTIONS_EMULATOR === 'true'`.

---

## 8. Provisioning & Production Deployment

### Bootstrap a New Property (Admin CLI)
Use the helper scripts under `/scripts` (requires authenticated `gcloud` CLI):
- `scripts/setup_property.sh` — creates a new property document and links the initial `admin` member.
- `scripts/link_member.sh` — links an existing Firebase Auth user to a property with a specified role and unit.

### Production Deploy Sequence
1. Configure production env vars in your build/CI environment:
   - `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` (public reCAPTCHA Enterprise web site key)
   - `VITE_FIREBASE_FUNCTIONS_REGION="us-central1"`
   - Ensure `VITE_APPCHECK_DEBUG_TOKEN` and `VITE_USE_FIREBASE_EMULATORS` are **not** set.
2. Build frontend & Cloud Functions:
   ```bash
   npm run lint
   npm run build
   npm --prefix functions run build
   ```
3. Deploy rules, functions, and hosting:
   ```bash
   firebase deploy --only firestore:rules,storage,functions,hosting
   ```
4. Follow `APP_CHECK_SETUP.md` (Sections 4–6) to grant `roles/firebaseappcheck.tokenVerifier` to the Cloud Functions runtime service account, verify traffic metrics, and enable App Check enforcement per service.
