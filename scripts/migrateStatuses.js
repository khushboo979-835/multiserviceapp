#!/usr/bin/env node
/**
 * Dry-Run State Machine Status Migration Script
 *
 * Inspects legacy Booking & Order status strings and shows how they normalize
 * into canonical Flow A (Service Booking) & Flow B (Store/Food/Grocery Order) states.
 *
 * SAFETY:
 *   - Strictly READ-ONLY (DRY-RUN) by default.
 *   - Writes ONLY when passed BOTH "--apply" AND "--confirm-live" (or targeting non-live DB).
 *
 * Usage:
 *   node scripts/migrateStatuses.js            # DRY-RUN (prints counts & sample mappings)
 *   node scripts/migrateStatuses.js --apply    # Writes migrated statuses cleanly
 */

const fs = require("fs");
const path = require("path");

let mongoose;
try {
  mongoose = require(path.resolve(__dirname, "../apps/backend/node_modules/mongoose"));
} catch {
  mongoose = require("mongoose");
}

const BOOKING_MAP = {
  AWAITING_APPROVAL: "PLACED",
  PENDING_ADMIN_APPROVAL: "PLACED",
  PENDING_PROVIDER: "PLACED",
  PENDING: "PLACED",
  DRAFT: "PLACED",
  PLACED: "PLACED",
  APPROVED: "APPROVED",
  ASSIGNED: "ASSIGNED",
  ACCEPTED: "ACCEPTED",
  EN_ROUTE: "EN_ROUTE",
  ARRIVED: "ARRIVED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  REJECTED: "CANCELLED",
};

const ORDER_MAP = {
  PLACED: "PLACED",
  AWAITING_APPROVAL: "PLACED",
  PENDING_ADMIN_APPROVAL: "PLACED",
  PENDING: "PLACED",
  SHOP_REJECTED: "PLACED",
  SHOP_ACCEPTED: "SHOP_ACCEPTED",
  ACCEPTED: "SHOP_ACCEPTED",
  PREPARING: "PREPARING",
  PACKED: "READY_FOR_PICKUP",
  READY_FOR_PICKUP: "READY_FOR_PICKUP",
  ADMIN_APPROVED: "ADMIN_APPROVED",
  APPROVED: "ADMIN_APPROVED",
  RIDER_ASSIGNED: "RIDER_ASSIGNED",
  DRIVER_ASSIGNED: "RIDER_ASSIGNED",
  ASSIGNED: "RIDER_ASSIGNED",
  RIDER_ACCEPTED: "RIDER_ACCEPTED",
  DRIVER_ACCEPTED: "RIDER_ACCEPTED",
  PICKED_UP: "PICKED_UP",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED",
  CANCELLED: "CANCELLED",
  REJECTED: "CANCELLED",
};

function loadUriFromEnv() {
  if (process.env.TEST_MONGODB_URI) return process.env.TEST_MONGODB_URI;
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  const envPath = path.resolve(__dirname, "../apps/backend/.env");
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*MONGODB_URI\s*=\s*(.+)\s*$/);
      if (m) return m[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

async function main() {
  const apply = process.argv.includes("--apply");
  const confirmLive = process.argv.includes("--confirm-live");
  const uri = loadUriFromEnv();

  if (!uri) {
    console.error("MONGODB_URI or TEST_MONGODB_URI is required.");
    process.exit(1);
  }

  const dbMatch = uri.match(/\/([^/?]+)(?:\?|$)/);
  const dbName = (dbMatch?.[1] || "").toLowerCase();
  const isLiveDb = dbName === "multiserviceapp" || dbName === "test";

  if (apply && isLiveDb && !confirmLive) {
    console.error(
      `Refusing to write against live DB "${dbName}" without explicit "--confirm-live" flag.`
    );
    process.exit(1);
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  console.log(`\n=== Inisha Status Migration (${apply ? "APPLY MODE" : "DRY-RUN MODE"}) ===`);

  for (const [collName, mapObj] of [
    ["bookings", BOOKING_MAP],
    ["orders", ORDER_MAP],
  ]) {
    const col = db.collection(collName);
    const docs = await col.find({}, { projection: { _id: 1, status: 1, bookingId: 1, orderNumber: 1 } }).toArray();
    const pendingChanges = [];

    for (const doc of docs) {
      const raw = String(doc.status || "").trim().toUpperCase();
      const target = mapObj[raw];
      if (target && target !== doc.status) {
        pendingChanges.push({ _id: doc._id, ref: doc.bookingId || doc.orderNumber || String(doc._id), from: doc.status, to: target });
      }
    }

    console.log(`- [${collName}]: ${pendingChanges.length} document(s) would update (out of ${docs.length}).`);
    pendingChanges.slice(0, 10).forEach((c) => {
      console.log(`    • ${c.ref}: "${c.from}" -> "${c.to}"`);
    });

    if (apply && pendingChanges.length > 0) {
      for (const ch of pendingChanges) {
        await col.updateOne({ _id: ch._id }, { $set: { status: ch.to } });
      }
      console.log(`  Applied ${pendingChanges.length} update(s) to ${collName}.`);
    }
  }

  if (!apply) {
    console.log("\nNothing modified (DRY-RUN). Pass --apply (plus --confirm-live on live DB) only after approval.");
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Migration script failed:", err.message || err);
  process.exit(1);
});
