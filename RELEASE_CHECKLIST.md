# Inisha City — Production Release & Rollback Checklist

Branch: `fix/serviceability-and-order-flow` → `main` (merge ONLY after owner says **"approved"**).

> **CRITICAL**: Do NOT push to `main`, trigger Render/Vercel deploys, seed live Atlas, or publish OTA updates until Step 0 (owner approval) and Step 1 (Atlas Backup) are complete.

---

## Step 1: MongoDB Atlas Backup (FIRST — Mandatory Before Any DB Change)

1. Open **MongoDB Atlas** → your production cluster → **Backup / Snapshots** (or run `mongodump` to a safe local encrypted folder).
2. Take an **On-Demand Snapshot** (label: `pre-serviceability-release-YYYY-MM-DD`).
3. Wait until the snapshot status shows **Completed**.
4. Confirm you are NOT changing or deleting existing collections (`orders`, `bookings`, `users`, `shops`, `products`, `services`). Only adding/upserting the `serviceareas` collection happens next.

---

## Step 2: Seed `ServiceArea` (Sultanganj, Wards 1–26)

> Seeding `ServiceArea` **before** Render backend deploys ensures live Sultanganj orders/bookings are never temporarily blocked when zero-area protection activates.

1. Run **Dry-Run** first (zero writes):
   ```powershell
   npx ts-node apps/backend/src/scripts/seedServiceAreas.ts
   ```
   Verify output shows:
   - `Area=Sultanganj, Block=Sultanganj, District=Bhagalpur, State=Bihar`
   - `Pincodes=813213, Wards=26, Center=(25.2412, 86.7376), Radius=7km`
2. Only after owner approval & completed Atlas backup, run with `--apply` (idempotent `upsert` on `areaId: "area_sultanganj_bhagalpur_bihar"`):
   ```powershell
   npx ts-node apps/backend/src/scripts/seedServiceAreas.ts --apply
   ```
   *(Alternatively, after deploying backend + admin, sign in to Admin → **Service Areas** and click **Seed Sultanganj Wards (1–26)** — Admin shows a red top banner `"No service area configured — all orders & bookings are blocked"` until at least 1 active `ServiceArea` exists.)*

---

## Step 3: Merge to `main` & Deploy Render Backend FIRST (Backward Compatible)

> Backend MUST deploy before Vercel Admin and before Mobile OTA, because Admin and the updated Mobile app depend on new `/catalog/*`, `/serviceability/*`, and `/admin/users/:id/customer-360` endpoints, while keeping old Play Store `1.1.0` endpoints intact.

1. Confirm Render Backend Environment Variables are set:
   - `MONGODB_URI` (production Atlas)
   - `JWT_SECRET` and `ADMIN_JWT_SECRET` (must be non-empty — backend now refuses startup without them instead of using fallback secrets)
   - Optional: `GOOGLE_MAPS_API_KEY` (enables live Google Directions route polylines/ETA; falls back cleanly to Haversine estimate if unset)
2. Merge `fix/serviceability-and-order-flow` into `main` (via PR or fast-forward after approval).
3. In **Render Dashboard** (`multiserviceapp-4pdw`), trigger **Manual Deploy → Deploy latest commit** (`apps/backend`).
4. Wait for deploy status **Live**, then verify:
   - `GET https://multiserviceapp-4pdw.onrender.com/api/health` → `200 OK`
   - `GET https://multiserviceapp-4pdw.onrender.com/api/serviceability/areas` → returns `Sultanganj` (`areaId: "area_sultanganj_bhagalpur_bihar"`, `isActive: true`, 26 wards)
   - `POST https://multiserviceapp-4pdw.onrender.com/api/serviceability/check` with `{"lat":25.2412,"lng":86.7376}` → `serviceable: true`
   - `POST https://multiserviceapp-4pdw.onrender.com/api/serviceability/check` with `{"lat":25.2425,"lng":86.9842}` (Bhagalpur) → `serviceable: false`
   - `GET https://multiserviceapp-4pdw.onrender.com/api/catalog/categories` & `/api/catalog/shops` → `200 OK`
   - Test unauthenticated request to `GET /api/admin/dashboard` → `401` (not open)

---

## Step 4: Deploy Vercel Admin Portal

1. In **Vercel Dashboard** for `apps/admin`, confirm deployment of the merged `main` commit succeeds (and `NEXT_PUBLIC_API_URL` points to `https://multiserviceapp-4pdw.onrender.com/api`).
2. Verify live Admin Portal:
   - Sign in → real dashboard counts load (not zeros with fake "Live" badge; expired token triggers `401` redirect to `/login`).
   - Socket indicator connects (`admins` room) and test sound toggle.
   - Check top of page: confirm the red `"No service area configured"` warning banner is **gone** (if it shows, go to **Service Areas** and seed/enable Sultanganj).
   - **Local Shops & Vendors (`/shops`)**: check shop visibility badges; for existing real shops missing `isApproved` / `kycStatus`, use **Approve + Mark KYC Approved** (confirm dialog) so they go live in the app.
   - **Products & Inventory (`/products`)**: verify unlinked products badge; optionally select orphaned products → **Assign to Shop (Preview)** before confirming.
   - **User Management / Customer-360 (`/users`)**: search by customer phone → verify real profile, saved structured addresses (ward/mohalla), bookings, orders, payment mode, and assigned partner.

---

## Step 5: Mobile App Update (Safe Preview Test Before `production` OTA)

> **Current Play Store Build Config (`app.json` & `eas.json`):**
> - Package: `com.inishacity.service`
> - Current version: `1.1.0`, Android `versionCode`: `10`
> - `runtimeVersion`: `{ "policy": "appVersion" }` (runtime version = `"1.1.0"`)
> - `production` EAS build channel: `"production"` | `preview` APK channel: `"preview"` | `.github/workflows/eas-update.yml` supports `staging` (`fix-order-flow`) & `production` (`main`)

### A. Check Whether Native `.aab` Rebuild Is Needed
- If only JS/TS files changed and `app.json` version/native plugins/permissions/SDK did **not** change → JS-only OTA matches Play Store `1.1.0` runtime.
- If `app.json` native config (e.g., Google Maps key removal / native config changes / `expo-location` plugin flags / new native modules) changed since Play Store build `10` (`1.1.0`) → **OTA alone cannot update native Android manifest/config**; you MUST run a new `eas build --platform android --profile production` (via `.github/workflows/play-store-release.yml`, bumping `versionCode`) and upload/submit the `.aab` to Google Play!

### B. Safe Test on `preview` Channel First (NEVER push straight to `production` untested)
1. Publish an internal OTA update to `preview` (so live Play Store users on `production` are untouched):
   ```powershell
   eas update --channel preview --message "Test serviceability and home UI before prod" --non-interactive
   ```
2. Install/open the internal `preview` APK (`eas build --platform android --profile preview` if not already installed) on a real Android phone (`force-close` & reopen twice so `expo-updates` `ON_LOAD` applies the bundle).
3. Verify on the `preview` phone:
   - Customer Home loads with green header (`ALL` / `DELIVERY` / `SERVICES`), skeleton loaders, real categories/shops/products, no mock/Unsplash cards.
   - Add Address: State (`Bihar`) → District (`Bhagalpur`) → Block (`Sultanganj`) → City (`Sultanganj`) → Ward `1–26` → Mohalla suggestions → draggable GPS pin saves real coordinates.
   - Outside Sultanganj (e.g. Patna/Bhagalpur coords) → full `"Currently UNSERVICEABLE"` screen blocks checkout/booking.
   - Inside Sultanganj Ward 13 → place 1 real COD order/booking → customer gets real ID + Admin receives instant Socket alert with sound within 5 seconds.
4. ONLY after `preview` passes all checks (and confirming runtime compatibility with `1.1.0` Play Store builds):
   - Trigger `.github/workflows/eas-update.yml` on `main` with `channel: production` (or `eas update --channel production --message "..." --non-interactive`).

---

## Step 6: Rollback Plan (If Anything Goes Wrong)

### 1. Disable Serviceability Check / Area Issues
- **Emergency stop or fix area bounds**: Admin → **Service Areas** → edit radius/pincodes or toggle `isActive` without any code deploy.
- *(Never drop DB collections; use Atlas snapshot only if data corruption occurred.)*

### 2. Render Backend Rollback
1. Open **Render Dashboard** → `multiserviceapp-4pdw` → **Events / Deploys**.
2. Locate the previous healthy deploy before this release.
3. Click **Rollback to this deploy** (usually live within ~1–2 minutes).

### 3. Vercel Admin Rollback
1. Open **Vercel Dashboard** → Admin project → **Deployments**.
2. Find the last green deployment before this release → click **`...` → Instant Rollback / Promote to Production**.

### 4. Mobile OTA Rollback
1. Run `eas update:list --branch production` to find the previous healthy update group ID (before this release).
2. Republish the previous update group to the `production` channel:
   ```powershell
   eas update:republish --group <PREVIOUS_GROUP_ID> --message "Rollback to previous stable OTA bundle" --non-interactive
   ```
3. *(If a native `.aab` was promoted on Google Play, halt rollout in Google Play Console → Production → Manage Release → Halt rollout.)*

### 5. Database Restore (Last Resort Only)
1. Open **MongoDB Atlas** → **Backup → Snapshots**.
2. Restore the `pre-serviceability-release-YYYY-MM-DD` snapshot taken in Step 1.
