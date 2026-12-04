# Changelog

## 1.1.0 - 2026-12-04

- Raised partner password hashing cost and added a five-failure, 15-minute partner login lockout.
- Generate stronger onboarding credentials and default new partner ratings to zero.
- Reject checkout without valid customer coordinates and remove city-center coordinate fallbacks.
- Clear legacy locally cached orders/bookings at startup and rebuild the customer lists from API responses.
- Remove the committed Android Maps key and configure explicit staging EAS updates.
- Added native location, foreground-service, and notifications config; a new Android binary is required.

This is a partial Phase 3 release; see [phase-3-release.md](./docs/phase-3-release.md) for incomplete items and verification steps.
