---
name: habita-property-dev
description: Development workflow, multi-tenant Firebase RBAC invariants, schema synchronization checklists, UI conventions, and emulator/App Check rules for Habita Property. Use when adding features, modifying Firestore/Storage schemas, updating Cloud Functions, or editing UI pages in this repository.
---

# Habita Property — Engineering Skill

Use this skill for any feature, refactor, bug fix, or schema change in **Habita Property** (`habita-property-mgmt`).
For full field-by-field collection schemas and the complete document mutation matrix, read `IMPLEMENTATION_GUIDE.md` (Section 3). For App Check rollout details, read `APP_CHECK_SETUP.md`.

---

## 1. Core Architectural Invariants (Never Violate)

1. **Single Source of Truth for Roles (`/members/{uid}`):**
   - Never duplicate per-property roles on `users/{uid}` or infer authorization solely from client state.
   - Canonical membership lives at `properties/{propertyId}/members/{uid}` with `role` in `'admin' | 'staff' | 'owner' | 'tenant'`.
   - Every authenticated request requires a **verified email** (`request.auth.token.email_verified == true`), enforced in `AuthContext.tsx`, `firestore.rules`, `storage.rules`, and `functions/src/index.ts`.

2. **Strict Tenant & Role Query Isolation:**
   - Never issue staff-wide `list` queries for `owner` or `tenant` roles—Firestore rules will reject them with `PERMISSION_DENIED`.
   - Specifically, when `!isStaffOrAdmin`:
     - Do **not** query `properties/{propertyId}/units` (collection-wide) or `properties/{propertyId}/expenses`.
     - Scope `tickets` with `where('createdBy', '==', memberUid)`.
     - Scope `financialReports` with `where('status', '==', 'published')`.
     - Use `subscribeToPropertyPayments(...)` in `src/services/propertyService.ts` for `payments` (merges `residentUid`, `unitNumber`, `ownerUid`/`tenantUid` safely).

3. **Centralized Mutations & Storage Rollback:**
   - Route all property Firestore mutations through `src/services/propertyService.ts` (account/invite mutations live in `src/contexts/AuthContext.tsx`; immutable audit writes go through `functions/src/index.ts` → `logSensitiveAuditAction`).
   - Whenever a mutation uploads a file to Firebase Storage before writing Firestore, delete the uploaded Storage object in the `catch` block if Firestore fails, and delete superseded/deleted attachments after Firestore succeeds.
   - Maintain atomic `writeBatch` invariants:
     - `acceptInvite` → updates `propertyInvites/{id}`, creates `members/{uid}`, appends `users/{uid}.propertyIds`.
     - `createUnit` / `updateUnitAssignments` / `deleteUnit` → syncs `members/{uid}.unitNumber` for assigned/cleared owner and tenant.
     - `updateTicketWithComment` → updates parent ticket (`status`, `latestComment*`, `commentCount: increment(1)`, evidence photos) + creates child comment.
     - `addCommunityRequestComment` / `deleteCommunityRequestComment` → updates parent `requests/{id}.commentCount`.

4. **Schema Synchronization (4-File Lockstep):**
   Whenever you add, rename, or constrain any Firestore field or collection, update **all four** together:
   1. `src/types/models.ts` (TypeScript interface + `FIELD_LIMITS`)
   2. `firestore.rules` (security + field validation bounds)
   3. `firebase-blueprint.json` (schema blueprint)
   4. `IMPLEMENTATION_GUIDE.md` (Section 3 schema & mutation table)
   - If Storage paths or MIME/size rules change, also update `storage.rules` and `src/lib/attachments.ts`.

5. **App Check & Cloud Functions v2 Security:**
   - Standard callables (`onCall`) must set `enforceAppCheck: true` and validate `request.auth?.token.email_verified === true` plus active membership in `properties/{propertyId}/members/{uid}`.
   - Sensitive/replay-protected callables must also set `consumeAppCheckToken: true` and be invoked from `src/services/functionsService.ts` with `{ limitedUseAppCheckTokens: true }`.
   - Custom HTTP functions (`onRequest`) must use `applyStrictCors`, `verifyBearerIdToken`, and `verifyAppCheckHeader` from `functions/src/middleware/appCheck.ts`.
   - Never expose API secrets in `VITE_*` variables or commit `.env.local`.

6. **Emulator Mode & Production Safety (`src/lib/firebase.ts`):**
   - `isUsingFirebaseEmulators` must remain strictly `false` when `import.meta.env.MODE === 'production'`.
   - Loopback emulator hosts (`127.0.0.1`, `localhost`, `[::1]`) must only activate when `window.location.hostname` is also a loopback address so remote HTTPS previews never fail trying to reach `127.0.0.1`.
   - Skip `initializeAppCheck(...)` while connected to local emulators.

---

## 2. UI & Design Conventions

- **Language:** All user-facing copy, labels, errors, empty states, and date/currency formatting (`es-MX`) must be in natural **Spanish**. Reuse formatters in `src/lib/esLabels.ts` and error translators in `src/lib/friendlyErrors.ts`.
- **Layout Patterns:**
  - Data-heavy operational modules (`TicketsPage`, `FinancePage`) use a full-width master table paired with `DetailPanelShell` below for inspection/editing.
  - Keep cards single-elevation (`bg-white rounded-xl border border-slate-200`), use `font-mono tabular-nums` for currency/metrics/counts, and keep buttons/links single-line (`whitespace-nowrap`).
  - Avoid decorative pill badges around static metadata (prefer quiet text separated by `·`) and avoid color-only status indicators.
- **Charts:** Zero-dependency interactive SVG donut charts (`HoaCompliancePieChart`, `EgressCategoryPieChart`) with hover/focus legend sync and single-slice 100% `<circle>` handling.

---

## 3. Feature Change Checklists

### Adding or Modifying a Firestore Field / Collection
1. Update `src/types/models.ts` (`FIELD_LIMITS` + interface).
2. Update `firestore.rules` (read/write permissions + field type/size/enum checks).
3. Update `firebase-blueprint.json`.
4. Add or update the mutation function in `src/services/propertyService.ts` (clamp strings, validate IDs, roll back Storage uploads on failure).
5. Update `IMPLEMENTATION_GUIDE.md` Section 3.
6. Remember: `firestore.rules` and `storage.rules` must be deployed (`firebase deploy --only firestore:rules,storage`) to take effect on live Firebase.

### Adding a New Cloud Function
1. Implement in `functions/src/index.ts` (Node 22, ESM `.js` relative imports, region `us-central1`).
2. Enforce App Check (`enforceAppCheck: true` / `verifyAppCheckHeader`) and verified Auth + property membership.
3. Add a typed client wrapper in `src/services/functionsService.ts`.
4. Build and verify: `npm --prefix functions run build`.

---

## 4. Verification Commands

Run before finishing any code change:

```bash
# TypeScript typecheck & production web build (emulators off)
npm run lint
npm run build

# Emulator-mode web build (only if touching firebase.ts or env/build config)
npm run build:emulators

# Cloud Functions TypeScript build (whenever touching functions/)
npm --prefix functions run build
```

Local workflows (no `.env` edits required):
- `npm run dev` — local Vite against live Firebase (with App Check debug token if configured).
- `npm run emulators` + `npm run dev:emulators` — local Vite against Firebase Local Emulator Suite (App Check skipped).
