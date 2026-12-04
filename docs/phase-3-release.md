# Phase 3 release and operations

## Status

This branch contains a partial Phase 3 implementation. Partner onboarding/auth hardening, no-default coordinate validation for checkout, server-only order list refresh, native permission config, and EAS staging configuration are included. Google Directions proxy/routes, complete partner lifecycle UI, admin live maps, FCM project credentials, and the full test matrix are not complete; do not promote this branch to production as a complete Phase 3 release.

## Environment configuration

Set these in the relevant deployment environments; do not commit values:

- Backend (Render): `MONGODB_URI`, `JWT_SECRET`, `GOOGLE_MAPS_API_KEY` (server-side Directions API proxy; not yet implemented), and existing SMS/Cloudinary credentials.
- Admin (Vercel): `NEXT_PUBLIC_API_URL` (or the existing admin API URL setting).
- GitHub Actions: repository secret `EXPO_TOKEN`. Configure the `production` GitHub Environment with required reviewers and protect `main` so changes are merged through an approved pull request.
- EAS Android builds: `GOOGLE_MAPS_ANDROID_API_KEY` as an EAS environment variable. This is embedded in the Android binary and is not a secret after build. Restrict it to Android package `com.inishacity.service`, the release/staging signing certificate fingerprints, and only the Maps SDK for Android. Do not reuse the backend key.

For Google Directions, enable Directions API for the server key and restrict that key to the backend's fixed egress IP where available. For native Android map tiles, enable Maps SDK for Android and use the separately restricted Android key. Rotate the previously committed Maps key in Google Cloud Console and remove its old value from project history/usage; removing it from the current files does not revoke it.

## EAS channels and staging APK

The mobile app version is `1.1.0`, Android version code is `9`, and `runtimeVersion` continues to use `appVersion`. Native permission/plugin changes therefore target a new binary runtime; do not ship those changes to an older binary with OTA.

One-time channel setup (from `apps/mobile`):

```powershell
npx eas-cli channel:create staging
npx eas-cli branch:create staging
npx eas-cli channel:edit staging --branch staging
```

After reviewing and committing the branch changes (EAS is configured to require a commit), set `GOOGLE_MAPS_ANDROID_API_KEY` in the EAS staging environment and build:

```powershell
git switch fix-order-flow
npm ci
Set-Location apps/mobile
npx eas-cli build --platform android --profile staging
```

Open the build URL printed by EAS, download the APK on the test phone, allow installation from that source, and install it. Pushes to `fix-order-flow` publish OTA only to `staging`. Production workflow runs target `production` and pause at the protected GitHub Environment until an approver confirms them. A manual production run must be started from `main`.

### OTA versus native build

- OTA-safe only: JavaScript/TypeScript and asset changes that use APIs already present in the installed binary and keep the same runtime version.
- New native build required: this branch's Android foreground-service/location permission and Expo Location/Notifications config-plugin changes; adding or changing native modules, native app config, native Google Maps key, FCM configuration, or runtime version.
- The backend, admin web app, and server-side validation changes deploy independently and are not delivered by EAS OTA.

## Rollout and rollback

1. Back up the database and verify the backup before any migration.
2. Review migration output from a local/test database copy; do not use `--apply` until the records have been reviewed and explicitly approved.
3. Deploy backend manually; verify health and API checks before proceeding.
4. Deploy admin web app.
5. Build/install the staging APK, then publish staging OTA changes and complete the manual checks below.
6. Merge through the protected `main` branch. Approve the `production` GitHub Environment gate before publishing production OTA. Upload a new production binary separately when native changes are present.
7. OTA rollback: select the prior known-good EAS update group and republish it to the affected channel with `eas update:republish --group <update-group-id> --channel <channel>`. Native rollback requires installing a previous compatible binary.
8. Backend rollback: use Render Dashboard -> service -> Events/Deploys -> select the previous successful deploy -> Rollback. Admin rollback: redeploy the previous successful Vercel deployment.

## Manual checks

- Create a technician and a rider; confirm a unique read-only Partner ID, generated password, one-time copy/WhatsApp sharing, and no password in subsequent list/detail responses.
- Sign in with both Partner ID and phone, change the temporary password, test wrong-password lockout, and verify customer/admin tokens cannot call partner endpoints.
- Verify new partner earnings/wallet/jobs/reviews are zero and show “No ratings yet”.
- Deny location permission, then allow it; confirm checkout/booking is blocked without valid coordinates. Drag the address pin and confirm the saved address/order contains those coordinates.
- Create an order on the staging backend; verify it appears only after server confirmation and is absent from the service-bookings list.
- Confirm tracking shows no partner distance/ETA before assignment and no location while telemetry is missing or stale.
- Exercise accept/reject, status transitions, OTP, cash collection, and completion against staging only; verify refreshed state on the customer and admin views.
- Inspect socket delivery and polling fallback while switching the app between foreground/background; confirm no location is sent from a fabricated coordinate.
