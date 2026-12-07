# Habita Property — Firebase App Check Setup & Rollout Guide

This guide covers enabling **Firebase App Check (reCAPTCHA Enterprise)** across the entire `habita-property-mgmt` stack: **Web Client**, **Cloud Firestore**, **Cloud Storage**, **Cloud Functions v2**, and **Firebase Authentication (Identity Platform)**.

---

## 1. Create a reCAPTCHA Enterprise Site Key

1. Open **Google Cloud Console → Security → reCAPTCHA** (ensure project `habita-property-mgmt` is selected).
2. Click **Create Key**:
   - **Platform type:** Website
   - **Domain list:** Add your production domain(s) (e.g. `habita-property-mgmt.web.app`, `habita-property-mgmt.firebaseapp.com`, and any custom domain).
   - **Key type:** **Score-based** (invisible—no puzzles for residents).
3. Copy the generated public **Key ID (Site Key)**.

---

## 2. Register the Provider in Firebase App Check

1. Open **Firebase Console → Build → App Check → Apps**.
2. Click your Habita Property web app (`1:545408297443:web:cb30fbe1e562381178d8d6`).
3. Choose **reCAPTCHA Enterprise**, paste your Site Key, set **Token time to live** (default `1 hour` is recommended), and click **Save**.

---

## 3. Configure Environment Variables

### Production Hosting
Set the public site key in your build/hosting environment:
```bash
VITE_RECAPTCHA_ENTERPRISE_SITE_KEY="YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY"
VITE_FIREBASE_FUNCTIONS_REGION="us-central1"
```
> **Never** set `VITE_APPCHECK_DEBUG_TOKEN` in production. (Production builds also strip debug-token initialization at build time.)

### Local Development Against Real Firebase
Create a local `.env.local` (gitignored):
```bash
VITE_RECAPTCHA_ENTERPRISE_SITE_KEY="YOUR_RECAPTCHA_ENTERPRISE_SITE_KEY"
VITE_APPCHECK_DEBUG_TOKEN="true"
```
1. Run `npm run dev` and open the browser DevTools console.
2. Copy the printed `Firebase App Check debug token: <UUID>`.
3. Go to **Firebase Console → App Check → Apps → (⋮ menu on your web app) → Manage debug tokens → Add debug token**, paste the UUID, and save.
4. *(Optional)* Replace `VITE_APPCHECK_DEBUG_TOKEN="true"` with that saved UUID so your debug token stays stable across browser clears.

### Local Firebase Emulator Suite (No Env File Edits Needed)
Emulator mode is configured in `.env.emulators` and port mappings live in `firebase.json`:
- `npm run emulators` — starts Auth (`9099`), Firestore (`8080`), Storage (`9199`), Functions (`5001`), Hosting (`5000`), and Emulator UI (`4000`).
- `npm run dev:emulators` — runs the Vite dev server against the local emulators (App Check is automatically skipped).
- `npm run build:emulators` — builds a dedicated emulator bundle (e.g. for `firebase emulators:start` Hosting).
- `npm run build` — always produces a production build (`MODE === 'production'`) with emulators disabled and stripped out.

---

## 4. Deploy Cloud Functions v2 & Grant Replay-Protection IAM Role

Install dependencies and deploy the scaffolded `functions/` workspace:

```bash
cd functions && npm install && npm run build
cd ..
firebase deploy --only functions,firestore:rules,storage
```

### Required IAM Role for Replay Protection (`consumeAppCheckToken: true`)
For `logSensitiveAuditAction` (and any future replay-protected callable):
1. Open **Google Cloud Console → IAM & Admin → IAM**.
2. Locate the Cloud Functions v2 runtime service account (typically `<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`).
3. Grant it the role **Firebase App Check Token Verifier** (`roles/firebaseappcheck.tokenVerifier`).

### Optional Custom CORS Origins for HTTP Functions (`onRequest`)
If you host on a custom domain and call `protectedHealth` (or future `onRequest` endpoints), set `ALLOWED_ORIGINS` as a comma-separated environment variable on the function (e.g., `https://app.habitaproperty.mx`).

---

## 5. Safe Rollout: Monitor Before Enforcing

> **Important:** Deploy the updated web client with `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` **before** enabling Enforcement in Firebase Console.

1. Go to **Firebase Console → App Check → APIs**.
2. Monitor incoming traffic for **Cloud Storage**, **Cloud Firestore**, and **Cloud Functions** for 24–48 hours until legitimate requests show ~100% **Verified**.
3. Toggle **Enforce** one service at a time:
   1. **Cloud Storage**
   2. **Cloud Firestore**
   3. **Cloud Functions** (already enforced in code via `enforceAppCheck: true` on `onCall` and `verifyAppCheckHeader` on `onRequest`)

---

## 6. Protect Firebase Authentication (Identity Platform)

Standard Firebase Auth does not enforce App Check tokens on email/password or sign-up endpoints until upgraded to **Firebase Authentication with Identity Platform**:

1. Open **Firebase Console → Authentication → Settings**.
2. Upgrade to **Firebase Auth with Identity Platform** (requires Blaze plan; includes 50,000 free monthly active users).
3. Under **Authentication → Settings → User actions / reCAPTCHA Enterprise**, enable **reCAPTCHA Enterprise** enforcement for email/password sign-in, sign-up, and password reset.
4. Under **Authentication → Settings → Authorized domains**, keep only your production domain(s) (and remove unused test domains before public launch).

---

## 7. Admin Shell Scripts (`scripts/setup_property.sh` & `scripts/link_member.sh`)

No changes are required for your bash/curl provisioning scripts. They authenticate with Google Cloud OAuth access tokens (`gcloud auth print-access-token`), which act as privileged admin credentials and continue working after App Check is enforced on Firestore.
