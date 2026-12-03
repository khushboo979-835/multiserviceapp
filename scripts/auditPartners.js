#!/usr/bin/env node
/**
 * Partner Audit & Duplicate/Fake Record Detector (DRY-RUN by default)
 *
 * Scans ProviderProfile, DeliveryPartner, and unified Partner collections for:
 *  - Fake / demo names (Rohan Sharma, Master Tech, Service Partner, Ramesh Kumar, etc.)
 *  - Placeholder IDs / phones (INP-9999, INP-8842, INP-9912, 9999999999, 9812345678, etc.)
 *  - Placeholder vehicle plates (XX-0000, missing on riders)
 *  - Duplicate normalized 10-digit mobile numbers (e.g. duplicate "ram +91 9877899876")
 *
 * SAFETY:
 *   - Read-only DRY-RUN by default. NEVER auto-deletes anything.
 *   - Soft-deletion ONLY happens when BOTH --soft-delete-flagged AND --apply are passed
 *     (plus --confirm-live if targeting live DB).
 *
 * Usage:
 *   node scripts/auditPartners.js
 *   node scripts/auditPartners.js --json
 *   node scripts/auditPartners.js --soft-delete-flagged --apply --confirm-live
 */

const fs = require("fs");
const path = require("path");

let mongoose;
try {
  mongoose = require(path.resolve(__dirname, "../apps/backend/node_modules/mongoose"));
} catch {
  mongoose = require("mongoose");
}

const args = process.argv.slice(2);
const applyFlag = args.includes("--apply");
const softDeleteFlag = args.includes("--soft-delete-flagged");
const confirmLive = args.includes("--confirm-live");
const jsonOut = args.includes("--json");

function loadEnvUri() {
  if (process.env.TEST_MONGODB_URI) return process.env.TEST_MONGODB_URI;
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  const envPath = path.resolve(__dirname, "../apps/backend/.env");
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf8");
    const line = content
      .split(/\r?\n/)
      .find((l) => l.trim().startsWith("MONGODB_URI="));
    if (line) return line.split("=").slice(1).join("=").trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

const normalizePhone10 = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

const FAKE_NAME_PATTERNS = [
  /rohan\s+sharma/i,
  /master\s+tech/i,
  /^service\s+partner/i,
  /ramesh\s+kumar/i,
  /amrita\s+sen/i,
  /amit\s+kumar\s+verma/i,
  /^(demo|test|e2e|dummy|sample)\b/i,
];

const FAKE_IDS = new Set(["INP-9999", "INP-8842", "INP-9912", "RDR-0000"]);
const FAKE_PHONES = new Set(["9999999999", "9812345678", "9876543210", "9999888877", "9123456789"]);

function evaluateFlags(doc, collection) {
  const reasons = [];
  const name = String(doc.name || "").trim();
  const partnerId = String(doc.partnerId || "").trim();
  const phone10 = normalizePhone10(doc.phone || doc.phoneNumber || "");
  const vehicle = String(doc.vehicleNumber || "").trim().toUpperCase();

  if (FAKE_NAME_PATTERNS.some((rx) => rx.test(name))) {
    reasons.push("FAKE_OR_DEMO_NAME");
  }
  if (FAKE_IDS.has(partnerId.toUpperCase())) {
    reasons.push("PLACEHOLDER_PARTNER_ID");
  }
  if (!phone10 || phone10.length !== 10 || !/^[6-9]\d{9}$/.test(phone10)) {
    reasons.push("INVALID_PHONE");
  } else if (FAKE_PHONES.has(phone10)) {
    reasons.push("FAKE_PHONE_NUMBER");
  }
  if (collection === "deliverypartners" || doc.type === "DELIVERY_RIDER") {
    if (!vehicle || vehicle.includes("XX-0000") || vehicle.includes("XX0000")) {
      reasons.push("PLACEHOLDER_OR_MISSING_VEHICLE");
    }
  }
  return { reasons, phone10 };
}

async function main() {
  const uri = loadEnvUri();
  if (!uri) {
    console.error("ERROR: Set TEST_MONGODB_URI or MONGODB_URI (or apps/backend/.env) first.");
    process.exit(1);
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  const dbName = db.databaseName;
  const isLive = ["multiserviceapp", "test", "production"].includes(dbName);

  const collections = await db.listCollections().toArray();
  const colNames = new Set(collections.map((c) => c.name));

  const targetCols = ["partners", "providerprofiles", "deliverypartners"].filter((c) => colNames.has(c));
  const phoneOccurrences = new Map();
  const records = [];

  for (const col of targetCols) {
    const docs = await db.collection(col).find({}).toArray();
    for (const doc of docs) {
      const { reasons, phone10 } = evaluateFlags(doc, col);
      const entry = {
        collection: col,
        _id: String(doc._id),
        partnerId: doc.partnerId || "",
        name: doc.name || "",
        phoneRaw: doc.phone || doc.phoneNumber || "",
        phone10,
        vehicleNumber: doc.vehicleNumber || "",
        isDeleted: Boolean(doc.isDeleted),
        reasons,
        createdAt: doc.createdAt || null,
      };
      records.push(entry);
      if (phone10) {
        const list = phoneOccurrences.get(phone10) || [];
        list.push(entry);
        phoneOccurrences.set(phone10, list);
      }
    }
  }

  // Flag duplicates within same collection or cross-collection conflicts
  for (const [phone10, list] of phoneOccurrences.entries()) {
    const sameColCounts = new Map();
    list.forEach((item) => {
      sameColCounts.set(item.collection, (sameColCounts.get(item.collection) || 0) + 1);
    });
    list.forEach((item) => {
      if ((sameColCounts.get(item.collection) || 0) > 1) {
        item.reasons.push(`DUPLICATE_IN_${item.collection.toUpperCase()} (${phone10})`);
      } else if (list.length > 1) {
        item.reasons.push(`CROSS_COLLECTION_PHONE (${phone10})`);
      }
    });
  }

  const flagged = records.filter((r) => r.reasons.length > 0 && !r.isDeleted);

  if (jsonOut) {
    console.log(JSON.stringify({ dbName, isLive, totalScanned: records.length, flagged }, null, 2));
  } else {
    console.log(`\n=== PARTNER AUDIT REPORT (DB: ${dbName} | Mode: ${applyFlag && softDeleteFlag ? "SOFT-DELETE" : "DRY-RUN"}) ===`);
    console.log(`Scanned collections: ${targetCols.join(", ") || "none"} | Total docs: ${records.length} | Flagged: ${flagged.length}\n`);
    flagged.forEach((f, idx) => {
      console.log(
        `${idx + 1}. [${f.collection}] _id=${f._id} | partnerId=${f.partnerId || "-"} | name="${f.name}" | phone=${f.phoneRaw} -> ${f.reasons.join(", ")}`
      );
    });
  }

  if (applyFlag && softDeleteFlag) {
    if (isLive && !confirmLive) {
      console.error("\nSAFETY BLOCK: Targeting live DB requires --confirm-live together with --apply.");
      await mongoose.disconnect();
      process.exit(1);
    }
    let updated = 0;
    for (const item of flagged) {
      if (item.collection === "partners") {
        await db.collection("partners").updateOne(
          { _id: new mongoose.Types.ObjectId(item._id) },
          { $set: { isDeleted: true, isOnline: false, isBlocked: true, deletedAt: new Date() } }
        );
        updated++;
      } else {
        await db.collection(item.collection).updateOne(
          { _id: new mongoose.Types.ObjectId(item._id) },
          { $set: { isDeleted: true, isBlocked: true, isOnline: false, isAvailable: false, isApproved: false, isVerified: false, deletedAt: new Date() } }
        );
        updated++;
      }
    }
    console.log(`\nSoft-deleted/disabled ${updated} flagged records.`);
  } else {
    console.log("\nDRY-RUN complete. No records were modified or deleted.");
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("auditPartners error:", err);
  process.exit(1);
});
