# AGENTS.md — Habita Property

**Habita Property** is a multi-tenant HOA and residential property management SPA (Spanish UI) built with React 19, TypeScript, Vite 8 (Rolldown), Tailwind CSS v4, and Firebase (Auth, Cloud Firestore, Storage, Cloud Functions v2, App Check with reCAPTCHA Enterprise, Hosting).

## Documentation & Project Skill
- **Project Skill (read before making changes):** `.agents/skills/habita-property-dev/SKILL.md`
- **Full Architecture, Database Schema & Mutation Matrix:** `IMPLEMENTATION_GUIDE.md`
- **App Check & Identity Platform Rollout:** `APP_CHECK_SETUP.md`

## Non-Negotiable Rules
1. **Manual Firebase Project (`habita-property-mgmt`):** Never overwrite Firebase project config with placeholder/auto-provisioned values; deploy rules/functions manually via Firebase CLI (`firebase deploy --only ...`).
2. **RBAC Single Source of Truth:** Per-property roles (`admin`, `staff`, `owner`, `tenant`) live exclusively at `properties/{propertyId}/members/{uid}`. Never duplicate roles on `users/{uid}` and never run staff-only `list` queries (`/units`, all `/payments`, draft `/financialReports`, `/expenses`) for `owner`/`tenant` users.
3. **4-File Schema Sync:** Any Firestore schema change must update `src/types/models.ts`, `firestore.rules`, `firebase-blueprint.json`, and `IMPLEMENTATION_GUIDE.md` together.
4. **Centralized Writes:** Put property Firestore mutations in `src/services/propertyService.ts` with input clamping (`FIELD_LIMITS`) and Storage upload rollback/cleanup on error or delete.
5. **App Check & Emulators:** Keep `enforceAppCheck: true` on all `onCall` Cloud Functions and `verifyAppCheckHeader` on `onRequest` endpoints. Keep `isUsingFirebaseEmulators` strictly disabled in `production` builds and restricted to loopback hostnames (`localhost` / `127.0.0.1`) for loopback emulator hosts.
6. **Spanish UI & Clean Visuals:** Keep all visible UI copy in natural Spanish (`src/lib/esLabels.ts`, `src/lib/friendlyErrors.ts`), use `font-mono tabular-nums` for numbers/currency, and avoid static pill badges around metadata.

## Commands
- `npm run dev` — Local dev server against live Firebase (`http://localhost:3000`)
- `npm run emulators` — Start Firebase Local Emulator Suite (Auth `9099`, Firestore `8080`, Storage `9199`, Functions `5001`, Hosting `5000`, UI `4000`)
- `npm run dev:emulators` — Local dev server against Firebase Emulators (uses `.env.emulators`, skips App Check)
- `npm run build` — Production build (emulators strictly disabled and tree-shaken)
- `npm run build:emulators` — Dedicated emulator-targeted bundle
- `npm run lint` — TypeScript check (`tsc --noEmit`)
- `npm --prefix functions run build` — Compile Cloud Functions v2 (`functions/src` → `functions/lib`)
