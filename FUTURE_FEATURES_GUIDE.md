# Habita Property — Future Features & Scale Optimization Guide

This guide tracks planned enhancements to keep **Habita Property** fast, predictable in cost, and scalable as communities grow over months and years of active usage.

---

## 1. Firestore Query Scoping, Pagination & `onSnapshot` Optimization

### Why This Matters
Most pages currently attach real-time `onSnapshot` listeners with flat `limit(50)`–`limit(200)` caps and no server-side `orderBy`, month, or status filtering (e.g., `DashboardPage.tsx`, `PaymentsPage.tsx`, `TicketsPage.tsx`, `FinancePage.tsx`, `AnnouncementsPage.tsx`, `CommunityRequestsPage.tsx`, and `subscribeToPropertyPayments` in `src/services/propertyService.ts`).

As a property accumulates hundreds of historical payments and tickets over a year:
- **Reads per session grow linearly** with historical volume, especially on `DashboardPage` (which opens up to 6 concurrent listeners).
- **Silent truncation risk:** Once a 50-unit building exceeds 4 months of billing (200+ payment docs), an unordered `limit(200)` query can omit recent or relevant documents.

### Implementation Plan

1. **Scope `payments` by billing period (`dueDate` / `month`) or status:**
   - Default `PaymentsPage` to the active month (or last 3 months) + any unpaid/pending-review items (`status in ['pending', 'overdue', 'pending_review']`).
   - Add a month/year filter and a **"Cargar anteriores"** (`startAfter`) cursor button for historical records.
   - Update `FinancePage` auto-import (`getDocs` on `payments` and `expenses`) to filter server-side by the selected `YYYY-MM` period instead of fetching `limit(200)` unfiltered docs.
2. **Scope `tickets` by active status + paginated history:**
   - Keep real-time `onSnapshot` focused on active tickets (`status in ['open', 'in_progress']`, ordered by `createdAt desc`, `limit(50)`).
   - Load resolved/closed tickets on demand via `getDocs` + `orderBy('createdAt', 'desc')` + `startAfter(lastDoc)` (`limit(25)` per page).
3. **Order and paginate `announcements` and `requests`:**
   - Add `orderBy('createdAt', 'desc')` + `limit(25)` with a "Cargar más" cursor button so older posts don't consume reads on every visit.
4. **Use one-shot `getDocs` or server aggregations on `DashboardPage`:**
   - Replace full-collection `onSnapshot` listeners for summary KPIs with either `getCountFromServer` / `getAggregateFromServer` or narrower queries (`limit(10)` recent items) to cut per-login reads by 60–80%.
5. **Maintain Firestore Composite Indexes & RBAC Rules:**
   - Define all new `where(...) + orderBy(...)` composite indexes in `firestore.indexes.json` and deploy via `firebase deploy --only firestore:indexes`.
   - Keep `owner`/`tenant` queries strictly scoped to their own `residentUid` / `ownerUid` / `tenantUid` / `unitNumber` per the RBAC invariants in `AGENTS.md`.

### Acceptance Criteria
- [ ] `payments`, `tickets`, `announcements`, `requests`, and `expenses` queries use deterministic `orderBy` + server-side filters (month/status) and cursor pagination (`startAfter`).
- [ ] `DashboardPage` does not download hundreds of historical closed tickets or old payments just to render KPI cards.
- [ ] All composite indexes are committed in `firestore.indexes.json` and tested in the Firebase Emulator Suite.
- [ ] Resident (`owner` / `tenant`) RBAC boundaries remain strictly enforced with zero `permission-denied` regressions.

---

## 2. Client-Side Image Compression & Storage Size Caps

### Why This Matters
Currently, `FIELD_LIMITS.ATTACHMENT_SIZE_MAX` in `src/types/models.ts` (and `storage.rules`) allows uploads up to **10 MB** per file (`src/lib/attachments.ts`). Modern smartphone photos of payment receipts and maintenance issues are routinely **3–8 MB** each.

Compressing uploaded receipt and ticket images on the client (and tightening image size caps to **2–5 MB**) keeps Cloud Storage usage and download egress negligible for years—even across thousands of residents—while also making uploads noticeably faster on mobile networks.

### Implementation Plan

1. **Add client-side image compression in `src/lib/attachments.ts`:**
   - Before uploading any `image/jpeg`, `image/png`, or `image/webp` file (excluding `image/gif` and non-image documents like PDFs/Excel/CSV):
     - Resize proportionally so the longest edge is at most **`1600px`** (sufficient for legible bank transfer receipts and maintenance evidence photos).
     - Re-encode using `createImageBitmap` + `<canvas>` (or a lightweight library like `browser-image-compression`) to `image/webp` (with `image/jpeg` fallback) at quality **`0.78–0.82`**.
     - Typical result: a **5 MB** smartphone photo drops to **~150–350 KB** (a 90%+ reduction).
     - Bonus privacy win: canvas re-encoding automatically strips EXIF metadata (GPS location, camera serials) from resident photos.
   - Apply tighter dimensions for small UI assets:
     - **User avatars:** max `512×512px`, target `< 100 KB`.
     - **Property cover images:** max `1920px` wide, target `< 400 KB`.
2. **Enforce tighter size caps (2–5 MB for images):**
   - Split `FIELD_LIMITS.ATTACHMENT_SIZE_MAX` in `src/types/models.ts` into:
     - `IMAGE_ATTACHMENT_SIZE_MAX`: `5 * 1024 * 1024` (5 MB raw input cap, or 2 MB post-compression cap)
     - `DOC_ATTACHMENT_SIZE_MAX`: `10 * 1024 * 1024` (keep 10 MB for multi-page financial report PDFs)
   - Mirror the updated limits in `storage.rules` so enforcement is server-side as well as client-side.
   - Follow the **4-File Schema Sync** rule in `AGENTS.md` if any metadata fields change.
3. **UX feedback in Spanish:**
   - Show a brief `"Optimizando imagen..."` state during compression and clear Spanish error messages in `src/lib/friendlyErrors.ts` if a file exceeds the cap.

### Acceptance Criteria
- [ ] Uploaded receipt photos, ticket photos, before/after evidence, avatars, and cover images are compressed client-side before `uploadBytes` is called.
- [ ] PDFs and Office/CSV documents bypass image compression and upload unchanged.
- [ ] `src/lib/attachments.ts`, `src/types/models.ts`, and `storage.rules` enforce the updated image size cap (2–5 MB).
- [ ] Storage rollback/cleanup on Firestore write failure continues to work for compressed files.

---

## 3. Additional Cost & Operations Checklist (As Usage Grows)

- **App Check Token TTL Tuning:** Increase the reCAPTCHA Enterprise token TTL in **Firebase Console → App Check → Apps** from `1 hour` to `1 day` or `7 days` to minimize monthly reCAPTCHA Enterprise assessments.
- **Orphaned Storage Cleanup (Scheduled Cloud Function):** Periodically audit and delete unreferenced Storage objects if a client disconnects mid-upload before its Firestore document is created.
- **Google Cloud Billing Alerts:** Configure budget alerts (e.g. at \$10, \$25, and \$50/month) in Google Cloud Console for project `habita-property-mgmt`.
