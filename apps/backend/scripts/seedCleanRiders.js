/**
 * DEPRECATED LOCAL DEV ONLY SCRIPT — GUARDED AGAINST PRODUCTION & LIVE DB
 */
if (process.env.NODE_ENV === "production") {
  console.error("SAFETY BLOCK: Disabled in production.");
  process.exit(1);
}
console.log("Use apps/backend/src/scripts/seedLocalDev.ts with TEST_MONGODB_URI pointing to an isolated local/test DB.");
process.exit(0);
