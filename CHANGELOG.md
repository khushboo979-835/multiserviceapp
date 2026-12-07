# Changelog

## 1.1.0 - 2026-12-07

- Raised partner password hashing cost (`pbkdf2$310000`) and added a five-failure, 15-minute partner login lockout.
- Generate stronger one-time onboarding credentials, default new partner ratings/wallet/reviews/jobs to `0`, and display `No ratings yet` until real reviews exist.
- Added server-side Google Directions API proxy (`/api/location/directions`) with coordinate validation, 45s quantized TTL cache, rate limiting, and single-leg/two-leg support; hides distance/ETA prior to partner assignment.
- Upgraded Partner/Rider dashboard & active job workflows (`ACCEPTED -> EN_ROUTE -> ARRIVED -> IN_PROGRESS -> COMPLETED`, `RIDER_ACCEPTED -> REACHED_SHOP -> PICKED_UP -> OUT_FOR_DELIVERY -> DELIVERED`), embedded road route polylines, and removed mock coupon chips.
- Added Admin Live Dispatch route overlays (`L.polyline`), shop pickup pins, distance/ETA display, and timeline drawers with actors/timestamps.
- Clear legacy locally cached orders/bookings at startup (`reconcileLocalOrdersAndBookings`) and rebuild customer lists strictly from API responses.
- Configured EAS Update `staging` (auto on `fix-order-flow`) and `production` (manual / `main` with environment gate) channels, plus native location/foreground-service/notifications config (`versionCode: 9` -> new Android binary required).

See [phase-3-release.md](./docs/phase-3-release.md) for deployment, keys, staging APK build, rollout, and rollback instructions.
