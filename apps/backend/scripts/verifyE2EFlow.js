/**
 * DEPRECATED SEED SCRIPT — GUARDED AGAINST PRODUCTION / LIVE DB EXECUTION
 * Run automated E2E tests via: node ../../node_modules/ts-node/dist/bin.js tests/e2e.bookingFlow.test.ts
 */
if (process.env.NODE_ENV === "production") {
  console.error("SAFETY BLOCK: Disabled in production.");
  process.exit(1);
}

const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
if (!uri) {
  console.error("ERROR: Set TEST_MONGODB_URI (local/test DB only).");
  process.exit(1);
}

async function main() {
  await mongoose.connect(uri);
  const dbName = mongoose.connection.db.databaseName;
  if (["multiserviceapp", "test", "production"].includes(dbName)) {
    console.error(`SAFETY BLOCK: Refusing to run test script against live DB "${dbName}".`);
    await mongoose.disconnect();
    process.exit(1);
  }
  console.log(`Connected safely to isolated dev DB "${dbName}". Use apps/backend/tests/e2e.bookingFlow.test.ts for E2E verification.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
