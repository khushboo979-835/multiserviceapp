#!/usr/bin/env node
/**
 * Production Safe Test-Record Cleaner (DRY-RUN by default)
 *
 * Scans MongoDB collections for synthetic/E2E/test records:
 *   - Bookings with bookingId matching /^BK-E2E-/i or customerPhone in fake phones
 *   - DeliveryPartners / ProviderProfiles / Users matching "Ramesh Kumar", "Rohan Sharma",
 *     "Amrita Sen", or fake test phones (+919812345678, 9876543210, 9999888877, etc.)
 *   - Store Orders / Transactions / Notifications created for those test phones or test UTRs
 *
 * Usage:
 *   node scripts/cleanTestData.js            # DRY-RUN (prints matches, deletes nothing)
 *   node scripts/cleanTestData.js --apply    # Deletes matched test records
 */

const fs = require("fs");
const path = require("path");
const dns = require("dns");
try {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {}

let mongoose;
try {
  mongoose = require(path.resolve(__dirname, "../apps/backend/node_modules/mongoose"));
} catch {
  mongoose = require("mongoose");
}

function loadEnvUri() {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  const envPath = path.resolve(__dirname, "../apps/backend/.env");
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*MONGODB_URI\s*=\s*(.+)\s*$/);
      if (m) {
        return m[1].trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  return "";
}

const TEST_PHONES_PATTERNS = [
  "98123\\s*45678",
  "98765\\s*43210",
  "99998\\s*88877",
  "99999\\s*99999",
  "88888\\s*88888",
  "77777\\s*77777",
];

function buildPhoneRegex() {
  return new RegExp(`(${TEST_PHONES_PATTERNS.join("|")})\\s*$`);
}

async function run() {
  const applyMode = process.argv.includes("--apply");
  const uri = loadEnvUri();

  if (!uri) {
    console.error("ERROR: MONGODB_URI not set in environment or apps/backend/.env");
    process.exit(1);
  }

  console.log(`\n=== Inisha Test Data Cleanup (${applyMode ? "APPLY MODE - WILL DELETE" : "DRY-RUN MODE - READ ONLY"}) ===`);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;

  const phoneRegex = buildPhoneRegex();
  const fakeNameRegex = /^(Ramesh Kumar|Rohan Sharma|Amrita Sen|Test User|E2E Test|Demo Partner)/i;
  const testIdRegex = /(BK-E2E-|ORD-E2E-|TXN-E2E-|UPI-UTR-E2E)/i;

  const plan = [
    {
      collection: "bookings",
      filter: {
        $or: [
          { bookingId: /^BK-E2E-/i },
          { customerPhone: phoneRegex },
          { partnerPhone: phoneRegex },
          { "assignedPartner.phone": phoneRegex },
          { customerName: fakeNameRegex },
        ],
      },
      sampleKey: "bookingId",
    },
    {
      collection: "orders",
      filter: {
        $or: [
          { orderNumber: /^ORD-E2E-/i },
          { orderId: /^ORD-E2E-/i },
          { customerPhone: phoneRegex },
          { customerName: fakeNameRegex },
        ],
      },
      sampleKey: "orderNumber",
    },
    {
      collection: "deliverypartners",
      filter: {
        $or: [
          { name: fakeNameRegex },
          { phone: phoneRegex },
          { partnerId: /E2E/i },
        ],
      },
      sampleKey: "phone",
    },
    {
      collection: "providerprofiles",
      filter: {
        $or: [
          { businessName: fakeNameRegex },
          { name: fakeNameRegex },
          { phone: phoneRegex },
        ],
      },
      sampleKey: "phone",
    },
    {
      collection: "users",
      filter: {
        $or: [
          { phoneNumber: phoneRegex },
          { phone: phoneRegex },
          { name: fakeNameRegex },
        ],
      },
      sampleKey: "phoneNumber",
    },
    {
      collection: "paymenttransactions",
      filter: {
        $or: [
          { bookingId: /^BK-E2E-/i },
          { utrNumber: /^999999/ },
          { transactionId: testIdRegex },
          { customerPhone: phoneRegex },
        ],
      },
      sampleKey: "transactionId",
    },
    {
      collection: "notifications",
      filter: {
        $or: [
          { referenceId: /^BK-E2E-/i },
          { referenceId: /^ORD-E2E-/i },
          { message: fakeNameRegex },
        ],
      },
      sampleKey: "referenceId",
    },
  ];

  const existingCols = new Set((await db.listCollections().toArray()).map((c) => c.name));
  let totalMatched = 0;
  let totalDeleted = 0;

  for (const item of plan) {
    if (!existingCols.has(item.collection)) {
      console.log(`- [${item.collection}]: skipped (collection not present)`);
      continue;
    }

    const col = db.collection(item.collection);
    const docs = await col.find(item.filter).limit(100).toArray();
    const count = await col.countDocuments(item.filter);
    totalMatched += count;

    const samples = docs.slice(0, 5).map((d) => d[item.sampleKey] || d.name || d.phone || String(d._id));
    console.log(`- [${item.collection}]: ${count} matched${samples.length ? ` (samples: ${samples.join(", ")})` : ""}`);

    if (applyMode && count > 0) {
      const res = await col.deleteMany(item.filter);
      totalDeleted += res.deletedCount || 0;
    }
  }

  console.log(`\nSummary: ${totalMatched} record(s) matched.`);
  if (applyMode) {
    console.log(`Deleted: ${totalDeleted} record(s).`);
  } else if (totalMatched > 0) {
    console.log(`Nothing deleted (dry-run). Re-run with '--apply' after reviewing samples above.`);
  } else {
    console.log(`Database is clean — zero matching test records found.`);
  }

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error("Cleanup script failed:", err);
  process.exit(1);
});
