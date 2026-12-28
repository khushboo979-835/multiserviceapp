# Inisha City — Production Release Report (`release-2026-12-28`)

- **Date (IST)**: 2026-12-28
- **Release Tag**: `release-2026-12-28` (`main`)
- **Pre-Release Rollback Tag**: `pre-release-2026-12-28` (`6234ea55b87b854e03b43be32970b7b6886dd851`)
- **Mobile Binary Target**: Google Play Store `com.inishacity.service` — `1.1.0` (`versionCode: 10`, `runtimeVersion` policy `appVersion` = `1.1.0`)
- **EAS Production OTA Group ID**: `a7c0d92f-7a84-456c-be6f-d9d4b6cba254` (**100% rollout**)
  - Android Update ID: `01a2bcb6-4bac-73ed-9bdd-85ce428932bd`
  - iOS Update ID: `01a2bcb6-4bac-74bb-883d-924549098866`
- **Previous Stable OTA Group ID**: `f02cfe4b-0711-44ab-8d15-2445e44c888e`

---

## 1. What Shipped

### Backend (`apps/backend` on Render `https://multiserviceapp-4pdw.onrender.com`)
- **Security & Auth Hardening**:
  - Removed hardcoded JWT fallback secrets (`assertRequiredSecrets()` requires >=16-char `JWT_SECRET` and `ADMIN_JWT_SECRET` at startup).
  - Enforced admin/customer/partner role checks across booking, order, payment, and admin routes; scoped Socket.io admin events strictly to authenticated `admins` room (`401` when unauthenticated).
  - Removed unverified wallet "Instant Demo Top-Up"; wallet credits now require verified UTR / admin approval.
- **Real Orders & Bookings Flow (Backward Compatible with Play Store `1.1.0`)**:
  - Server-side price lookup from MongoDB catalog (no trusting client prices or default coordinates); orders/bookings enter `PENDING_ADMIN_APPROVAL` with `Notification` creation and live `admins` socket emission.
  - Legacy `1.1.0` routes (`/api/categories`, `/api/shops`, `/api/products`, and non-structured checkout payloads) preserved; requests without structured fields are accepted if coordinates fall inside an active service area.
- **Unified Catalog Visibility (`/api/catalog/*`)**:
  - Added `GET /api/catalog/categories`, `/api/catalog/services`, `/api/catalog/shops`, `/api/catalog/shops/:id/products`, `/api/catalog/products` reading strictly from live Admin models with active/approved/KYC/in-stock filtering.
- **Serviceability & Structured Addresses (`/api/serviceability/*`)**:
  - Added `ServiceArea` model, `POST /api/serviceability/check`, `GET /api/serviceability/areas`, Admin CRUD `/api/serviceability/admin/*`, idempotent `apps/backend/src/scripts/seedServiceAreas.ts` (`--dry-run` default), and server-side `422 UNSERVICEABLE_AREA` enforcement on order/booking creation.
  - Seeded **Sultanganj** (`area_sultanganj_bhagalpur_bihar`, `Bihar → Bhagalpur → Sultanganj`, Wards `1–26`, PIN `813213`, center `25.2412, 86.7376`, `radiusKm: 7`).
  - Zero-area safeguard: returns `422` when zero active `ServiceArea` documents exist.
- **Customer-360 API**:
  - Extended `GET /api/admin/users/:id/customer-360` with `savedAddresses`, real bookings/orders timelines, payment mode/status, and assigned partner metadata.
- **Verification**:
  - Backend `tsc`, `localDatabaseGuard.test.ts`, `e2e.bookingFlow.test.ts`, `e2e.partnerPhase2.test.ts` (6/6 suites), `e2e.phase3.test.ts` (17/17 suites) on `MongoMemoryServer` all passed.
  - Live read-only `scripts/smokeTest.ts` against `https://multiserviceapp-4pdw.onrender.com` passed **15/15** checks.

### Admin Portal (`apps/admin` on Vercel)
- Fixed `401` handling (clears `admin_token` and redirects to `/login`), connected authenticated Socket.io to `admins` room with live notifications/sound, and replaced fake zero/"Live" dashboard fallbacks with real API counts & Error + Retry states.
- Added Service Areas CRUD page (`/service-areas`) and global red warning banner in `_app.tsx` whenever active service areas count is `0`.
- Added visibility reason badges and Active/Hidden toggles on Shops/Services/Products, bulk Assign-to-Shop (with preview) & Hide on `/products`, and one-click **"Approve + Mark KYC Approved"** (with confirmation) on `/shops`.
- Upgraded Customer-360 (`/users`) with phone lookup, saved structured addresses, real bookings/orders timelines, and removed offline demo defaults in `/settings`.
- Admin `tsc --noEmit` and Next.js production build (`31/31` pages) passed.

### Mobile App (Root `app/` + `src/` via `production` OTA `a7c0d92f-7a84-456c-be6f-d9d4b6cba254`)
- Real directories restored for root `src/` & `assets/` (removing Windows junction risk for Linux/EAS builders) and added root `tsconfig.json` + `nativewind-env.d.ts` (zero TypeScript errors via `npx tsc -p tsconfig.json --noEmit`).
- Removed local fake order fallback (`IN-MOB-...`), Instant Demo wallet top-up, and static local catalog files (`mockData.ts`, `servicesCatalogData.ts`).
- Wired live `/catalog/*` + `/serviceability/check`, structured Bihar/Bhagalpur/Sultanganj Ward `1–26` address form with draggable GPS pin, and full-screen Unserviceable blocker on Home/Cart/Checkout/Booking.
- Polished Customer Home (`app/(customer)/(tabs)/index.tsx`) with green hero header, real feature tabs (`ALL | DELIVERY | SERVICES`), own app icon & Lucide icons (zero Unsplash fallback images), skeleton loaders, pull-to-refresh, and Error + Retry.
- Verified on live Play Store `1.1.0` phone in Step 8 (`all good`).

### CI / Release Tooling
- Updated `.github/workflows/eas-update.yml` so automatic pushes to `main` only publish to `preview` (keeping `production` OTA manual/controlled), and added `scripts/smokeTest.ts` + `RELEASE_CHECKLIST.md`.

---

## 2. What Is NOT Shipped (Requires New Native `.aab` Build / Future Work)

- **Native Android/iOS Build Changes**: `app.json` (`version: "1.1.0"`, `versionCode: 10`, `runtimeVersion` policy `appVersion`) was intentionally NOT changed so OTA works immediately for live users. Any change requiring native binary updates — including Play Store manifest Google Maps key rotation/removal via EAS secrets, native background GPS location (`ACCESS_BACKGROUND_LOCATION` / `FOREGROUND_SERVICE_LOCATION`, currently blocked in `app.json`), or new native modules — is **NOT** in this OTA and requires a future `.aab` build & Play Store release.
- **Physical Device Push / Background GPS Automation**: Backend `sendExpoPushToRecipient` and live socket rooms (`partner:${id}`, `admins`) are active and E2E-tested, but end-to-end delivery over APNs/FCM to physical partner phones and background location tracking were not part of this OTA release.
- **Duplicate `apps/mobile/` Directory**: Left in place (excluded from root `tsconfig.json`) for safety; root `app/` + `src/` is the active app source.

---

## 3. Known Risks & Operational Notes

1. **Google Maps Directions API Key**: `/location/directions` returns real Google road polylines & road ETA only when `GOOGLE_MAPS_API_KEY` (Directions API enabled) is set on Render; otherwise it falls back cleanly to Haversine straight-line distance & ETA.
2. **Geographic Coverage**: Only **Sultanganj (Wards 1–26, PIN 813213, 7 km radius)** is active. Customers outside this perimeter (e.g. Bhagalpur city, Patna) are intentionally blocked (`422`) until additional Service Areas are added via Admin → `/service-areas`.
3. **Zero ServiceArea Guard**: Disabling all `ServiceArea` records in Admin immediately blocks all orders and bookings (`422`) and triggers the Admin warning banner.
4. **Render Free Tier Cold Start**: Render dashboard indicates the free instance spins down on inactivity (~50s wake delay on first idle request).

---

## 4. Rollback Commands

### Mobile OTA Rollback (Instant)
Revert rollout or republish previous `1.1.0` bundle (`f02cfe4b-0711-44ab-8d15-2445e44c888e`):
```powershell
npx eas-cli update:republish --group f02cfe4b-0711-44ab-8d15-2445e44c888e -m "Rollback to pre-2026-12-28 1.1.0 OTA" --non-interactive
```

### Render Backend Rollback
1. Open **Render Dashboard** → `multiserviceapp` (`multiserviceapp-4pdw`) → **Events**.
2. Select the previous healthy deploy before commit `8042fed` → **Rollback to this deploy**.

### Vercel Admin Rollback
1. Open **Vercel Dashboard** (`multiserviceapp-admin` / `multiserviceapp-admin-vv35`) → **Deployments**.
2. Select the deployment before commit `8042fed` → **`...` → Promote to Production**.

### Git Rollback Reference
Tag `pre-release-2026-12-28` points to pre-release `main` (`6234ea55b87b854e03b43be32970b7b6886dd851`):
```powershell
git checkout pre-release-2026-12-28
```

### MongoDB Atlas Backup
- Pre-release Atlas backup/export taken in Step 1 (`pre-release-2026-12-28`).
- To stop geofence blocking immediately without restoring DB, toggle `isActive` or edit `ServiceArea` in Admin (`/service-areas`).
