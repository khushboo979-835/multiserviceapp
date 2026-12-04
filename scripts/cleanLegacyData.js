#!/usr/bin/env node

const mongoose = require("mongoose");

const approvedApply = process.argv.includes("--apply");
const approval = process.env.LEGACY_CLEANUP_APPROVED === "YES_I_REVIEWED_THE_DRY_RUN";

function assertLocalTestDatabase(uri) {
  const parsed = new URL(uri);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, "")).split("/")[0].toLowerCase();
  const localHost = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname.toLowerCase());
  const safeName = /(^|[-_])(local|test|dev|staging)([-_]|$)/.test(dbName);
  if (!localHost || !safeName || /prod|live|atlas/i.test(dbName)) {
    throw new Error("Refusing to connect: this review script only permits a local MongoDB database named local/test/dev/staging.");
  }
  return dbName;
}

function fakePhoneRegex() {
  return /(?:99998\s*88877|9999999999|9812345678|9876543210)$/;
}

async function findCandidates(db, collectionName, filter, reason, candidates) {
  const collection = db.collection(collectionName);
  const docs = await collection.find(filter, {
    projection: { partnerId: 1, bookingId: 1, orderId: 1, orderNumber: 1, customerPhone: 1, phone: 1, name: 1, serviceTitle: 1, type: 1, recordType: 1 },
  }).limit(500).toArray();
  for (const doc of docs) candidates.push({ collectionName, id: doc._id, reason, doc });
}

async function run() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI to a local/test database copy before running this review.");
  const dbName = assertLocalTestDatabase(uri);
  if (approvedApply && !approval) {
    throw new Error("Apply is disabled without LEGACY_CLEANUP_APPROVED=YES_I_REVIEWED_THE_DRY_RUN after explicit review.");
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB connection did not expose a database handle.");

  const candidates = [];
  const fakeName = /^(Rohan Sharma|Amit Kumar Verma|Master Tech|Service Tech)$/i;
  const fakeId = /^(prov_mock123|INP-(8842|9912|9999)|RDR-0000)$/i;
  const phone = fakePhoneRegex();

  await findCandidates(db, "bookings", {
    $or: [
      { type: "PRODUCT_ORDER" },
      { recordType: "PRODUCT_ORDER" },
      { serviceTitle: /^Doorstep Service$/i },
      { serviceName: /^Doorstep Service$/i },
      { providerId: fakeId },
      { customerPhone: phone },
      { providerPhone: phone },
      { providerName: fakeName },
    ],
  }, "legacy or mixed booking record", candidates);
  await findCandidates(db, "orders", {
    $or: [
      { orderId: fakeId },
      { orderNumber: fakeId },
      { customerPhone: phone },
      { "assignedPartner.partnerId": fakeId },
      { "assignedPartner.name": fakeName },
    ],
  }, "order has a placeholder identity", candidates);

  for (const collectionName of ["partners", "providerprofiles", "deliverypartners"]) {
    await findCandidates(db, collectionName, {
      $or: [{ partnerId: fakeId }, { name: fakeName }, { phone }],
    }, "partner has a placeholder identity", candidates);
  }

  const partnerCollection = db.collection("partners");
  const duplicatePhoneGroups = await partnerCollection.aggregate([
    { $match: { isDeleted: { $ne: true }, phone: { $type: "string", $ne: "" } } },
    { $group: { _id: "$phone", ids: { $push: "$_id" }, partnerIds: { $push: "$partnerId" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]).toArray();
  for (const group of duplicatePhoneGroups) {
    for (const id of group.ids) {
      const doc = await partnerCollection.findOne({ _id: id }, {
        projection: { partnerId: 1, name: 1, phone: 1 },
      });
      if (doc) candidates.push({
        collectionName: "partners",
        id,
        reason: `duplicate normalized partner phone group (${group.partnerIds.join(", ")})`,
        doc,
      });
    }
  }

  console.log(`Legacy review: ${candidates.length} candidate record(s) in local database "${dbName}".`);
  for (const item of candidates) {
    const d = item.doc;
    console.log(JSON.stringify({
      collection: item.collectionName,
      id: String(item.id),
      partnerId: d.partnerId,
      bookingId: d.bookingId,
      orderId: d.orderId,
      orderNumber: d.orderNumber,
      name: d.name,
      reason: item.reason,
    }));
  }

  if (approvedApply) {
    for (const item of candidates) {
      await db.collection(item.collectionName).updateOne(
        { _id: item.id },
        { $set: { legacyReviewFlag: true, legacyReviewFlaggedAt: new Date(), legacyReviewReason: item.reason } }
      );
    }
    console.log("Review flags written. No records were deleted.");
  } else {
    console.log("Dry run only. Review this report; no records were changed.");
  }
}

run()
  .catch((error) => {
    console.error("Legacy review failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
