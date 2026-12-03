#!/usr/bin/env node
/**
 * Backward-Compatible Partner Unification Migration Script (DRY-RUN by default)
 *
 * Reads legacy `providerprofiles` and `deliverypartners` collections and prepares
 * normalized documents for the unified `partners` collection:
 *   - Normalizes mobile phone to 10 digits (deduplicates within reason, flags duplicates for manual choice)
 *   - Strips fake schema-default coordinates ([86.7381, 25.2425] / 28.4905, 77.0815)
 *   - Sets type ("TECHNICIAN" | "DELIVERY_RIDER"), maxActiveJobs (1 | 3)
 *   - Recomputes activeJobCount from active Booking / Order documents
 *
 * SAFETY:
 *   - Strictly DRY-RUN by default.
 *   - Writes ONLY when passed --apply (and --confirm-live when DB is live).
 *   - NEVER deletes legacy ProviderProfile or DeliveryPartner collections.
 *
 * Usage:
 *   node scripts/migratePartners.js
 *   node scripts/migratePartners.js --apply
 *   node scripts/migratePartners.js --apply --confirm-live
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
const confirmLive = args.includes("--confirm-live");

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

const isDefaultCoords = (lat, lng) => {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
  // Known legacy schema defaults (Sultanganj, Gurugram, Patna)
  const knownDefaults = [
    [25.2425, 86.7381],
    [28.4905, 77.0815],
    [25.5941, 85.1376],
  ];
  return knownDefaults.some(([dLat, dLng]) => Math.abs(lat - dLat) < 0.0002 && Math.abs(lng - dLng) < 0.0002);
};

async function main() {
  const uri = loadEnvUri();
  if (!uri) {
    console.error("ERROR: Set TEST_MONGODB_URI or MONGODB_URI first.");
    process.exit(1);
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  const dbName = db.databaseName;
  const isLive = ["multiserviceapp", "test", "production"].includes(dbName);

  const [providers, deliveryPartners, activeBookings, activeOrders] = await Promise.all([
    db.collection("providerprofiles").find({ isDeleted: { $ne: true } }).toArray().catch(() => []),
    db.collection("deliverypartners").find({ isDeleted: { $ne: true } }).toArray().catch(() => []),
    db.collection("bookings").find({
      status: { $in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] },
    }).project({ providerId: 1, "assignedPartner.partnerId": 1 }).toArray().catch(() => []),
    db.collection("orders").find({
      status: { $in: ["RIDER_ASSIGNED", "RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"] },
    }).project({ "deliveryInfo.partnerId": 1, "assignedPartner.partnerId": 1 }).toArray().catch(() => []),
  ]);

  const activeJobsByPartner = new Map();
  for (const b of activeBookings) {
    const pid = String(b.assignedPartner?.partnerId || b.providerId || "").trim();
    if (pid) activeJobsByPartner.set(pid, (activeJobsByPartner.get(pid) || 0) + 1);
  }
  for (const o of activeOrders) {
    const pid = String(o.deliveryInfo?.partnerId || o.assignedPartner?.partnerId || "").trim();
    if (pid) activeJobsByPartner.set(pid, (activeJobsByPartner.get(pid) || 0) + 1);
  }

  const unifiedByPhone = new Map();
  const skipped = [];

  for (const dp of deliveryPartners) {
    const phone10 = normalizePhone10(dp.phone);
    if (!/^[6-9]\d{9}$/.test(phone10)) {
      skipped.push({ col: "deliverypartners", _id: String(dp._id), name: dp.name, reason: "INVALID_PHONE" });
      continue;
    }
    if (unifiedByPhone.has(phone10)) {
      skipped.push({ col: "deliverypartners", _id: String(dp._id), name: dp.name, reason: `DUPLICATE_PHONE (${phone10})` });
      continue;
    }
    const coords = dp.currentLocation?.coordinates;
    const hasRealLoc = Array.isArray(coords) && coords.length === 2 && !isDefaultCoords(Number(coords[1]), Number(coords[0]));

    unifiedByPhone.set(phone10, {
      partnerId: dp.partnerId || `RDR-${String(dp._id).slice(-6).toUpperCase()}`,
      type: "DELIVERY_RIDER",
      deliveryModel: dp.role === "SHOP_DELIVERY" ? "SHOP_DELIVERY" : "INISHA_DELIVERY",
      name: dp.name,
      phone: phone10,
      formattedPhone: `+91${phone10}`,
      email: dp.email || "",
      passwordHash: dp.password || "",
      mustChangePassword: dp.mustChangePassword !== false,
      serviceCategories: [],
      skills: [],
      vehicleType: dp.vehicleType || "Bike",
      vehicleNumber: dp.vehicleNumber || "",
      licenseNumber: dp.licenseNumber || "",
      aadhaarNumber: dp.aadhaarNumber || "",
      documents: [],
      profilePhoto: dp.profilePhoto || "",
      kycStatus: dp.isVerified === false ? "PENDING" : "APPROVED",
      isVerified: dp.isVerified !== false,
      isBlocked: Boolean(dp.isBlocked),
      isOnline: Boolean(dp.isAvailable),
      isDeleted: false,
      ...(hasRealLoc
        ? { currentLocation: { type: "Point", coordinates: [Number(coords[0]), Number(coords[1])], updatedAt: dp.updatedAt || new Date() } }
        : {}),
      activeJobCount: activeJobsByPartner.get(dp.partnerId) || 0,
      maxActiveJobs: 3,
      expoPushTokens: [],
      rating: Number(dp.rating || 5.0),
      reviewCount: 0,
      completedJobs: Number(dp.totalDeliveries || 0),
      walletBalance: Number(dp.walletBalance || 0),
      legacyDeliveryPartnerId: String(dp._id),
      createdAt: dp.createdAt || new Date(),
      updatedAt: new Date(),
    });
  }

  for (const prov of providers) {
    const phone10 = normalizePhone10(prov.phone);
    if (!/^[6-9]\d{9}$/.test(phone10)) {
      skipped.push({ col: "providerprofiles", _id: String(prov._id), name: prov.name, reason: "INVALID_PHONE" });
      continue;
    }
    if (unifiedByPhone.has(phone10)) {
      const existing = unifiedByPhone.get(phone10);
      if (!existing.legacyProviderProfileId) {
        // Attach technician metadata only as conflict warning rather than overwriting delivery rider
        skipped.push({ col: "providerprofiles", _id: String(prov._id), name: prov.name, reason: `PHONE_CONFLICT_WITH_EXISTING (${phone10})` });
      } else {
        skipped.push({ col: "providerprofiles", _id: String(prov._id), name: prov.name, reason: `DUPLICATE_PROVIDER_PHONE (${phone10})` });
      }
      continue;
    }

    const lat = Number(prov.currentCoords?.latitude);
    const lng = Number(prov.currentCoords?.longitude);
    const hasRealLoc = Number.isFinite(lat) && Number.isFinite(lng) && !isDefaultCoords(lat, lng);
    const skills = Array.isArray(prov.skills) ? prov.skills : [];

    unifiedByPhone.set(phone10, {
      partnerId: prov.partnerId || `INP-${String(prov._id).slice(-6).toUpperCase()}`,
      userId: String(prov.userId || ""),
      type: "TECHNICIAN",
      name: prov.name,
      phone: phone10,
      formattedPhone: `+91${phone10}`,
      email: prov.email || "",
      passwordHash: prov.passwordHash || "",
      mustChangePassword: prov.mustChangePassword !== false,
      serviceCategories: Array.isArray(prov.serviceCategories) && prov.serviceCategories.length > 0 ? prov.serviceCategories : skills,
      skills,
      vehicleType: "",
      vehicleNumber: "",
      licenseNumber: "",
      aadhaarNumber: "",
      documents: Array.isArray(prov.documents) ? prov.documents : [],
      profilePhoto: "",
      kycStatus: prov.isApproved === false ? "PENDING" : "APPROVED",
      isVerified: prov.isApproved !== false,
      isBlocked: Boolean(prov.isBlocked),
      isOnline: Boolean(prov.isOnline),
      isDeleted: false,
      ...(hasRealLoc
        ? { currentLocation: { type: "Point", coordinates: [lng, lat], updatedAt: prov.updatedAt || new Date() } }
        : {}),
      activeJobCount: activeJobsByPartner.get(prov.partnerId) || (prov.activeBookingId ? 1 : 0),
      maxActiveJobs: 1,
      expoPushTokens: [],
      rating: Number(prov.rating || 5.0),
      reviewCount: Number(prov.reviewCount || 0),
      completedJobs: Number(prov.completedJobs || 0),
      walletBalance: Number(prov.walletBalance || 0),
      legacyProviderProfileId: String(prov._id),
      createdAt: prov.createdAt || new Date(),
      updatedAt: new Date(),
    });
  }

  const docsToUpsert = Array.from(unifiedByPhone.values());
  console.log(`\n=== PARTNER MIGRATION PLAN (DB: ${dbName} | Mode: ${applyFlag ? "APPLY" : "DRY-RUN"}) ===`);
  console.log(`Source ProviderProfiles: ${providers.length} | DeliveryPartners: ${deliveryPartners.length}`);
  console.log(`Prepared Unified Partners: ${docsToUpsert.length} | Skipped/Conflicts: ${skipped.length}`);

  if (skipped.length > 0) {
    console.log("\nSkipped / Flagged (manual review recommended before cleanup):");
    skipped.forEach((s) => console.log(`  - [${s.col}] _id=${s._id} name="${s.name}" reason=${s.reason}`));
  }

  if (docsToUpsert.length > 0) {
    console.log("\nSample Unified Partners:");
    docsToUpsert.slice(0, 10).forEach((d) =>
      console.log(`  - [${d.type}] ${d.partnerId} | ${d.name} | +91${d.phone} | activeJobs=${d.activeJobCount}/${d.maxActiveJobs}`)
    );
  }

  if (applyFlag) {
    if (isLive && !confirmLive) {
      console.error("\nSAFETY BLOCK: Refusing to write to live DB without --confirm-live.");
      await mongoose.disconnect();
      process.exit(1);
    }
    let upserted = 0;
    for (const doc of docsToUpsert) {
      await db.collection("partners").updateOne(
        { phone: doc.phone },
        { $setOnInsert: doc },
        { upsert: true }
      );
      upserted++;
    }
    console.log(`\nMigration applied: upserted/verified ${upserted} documents in 'partners'. Legacy collections left untouched.`);
  } else {
    console.log("\nDRY-RUN complete. No database changes were written.");
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("migratePartners error:", err);
  process.exit(1);
});
