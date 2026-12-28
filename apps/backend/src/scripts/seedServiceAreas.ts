/**
 * Idempotent ServiceArea seed script (DRY-RUN by default).
 * Usage:
 *   npx ts-node apps/backend/src/scripts/seedServiceAreas.ts          # Dry-run preview ONLY
 *   npx ts-node apps/backend/src/scripts/seedServiceAreas.ts --apply  # Apply idempotent upsert to DB
 */
import dotenv from "dotenv";
import path from "path";
import mongoose from "mongoose";
import { ServiceArea } from "../models/ServiceArea";
import { SULTANGANJ_SERVICE_AREA_SEED } from "../data/sultanganjServiceArea";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

async function main() {
  const apply = process.argv.includes("--apply");

  console.log(`[ServiceArea Seed] Mode: ${apply ? "APPLY (--apply)" : "DRY-RUN (no DB writes)"}`);
  console.log(
    `[ServiceArea Seed] Area=${SULTANGANJ_SERVICE_AREA_SEED.city}, Block=${SULTANGANJ_SERVICE_AREA_SEED.block}, District=${SULTANGANJ_SERVICE_AREA_SEED.district}, State=${SULTANGANJ_SERVICE_AREA_SEED.state}`
  );
  console.log(
    `[ServiceArea Seed] Pincodes=${SULTANGANJ_SERVICE_AREA_SEED.pincodes.join(",")}, Wards=${SULTANGANJ_SERVICE_AREA_SEED.wards.length}, Center=(${SULTANGANJ_SERVICE_AREA_SEED.centerLat}, ${SULTANGANJ_SERVICE_AREA_SEED.centerLng}), Radius=${SULTANGANJ_SERVICE_AREA_SEED.radiusKm}km`
  );

  if (!apply) {
    SULTANGANJ_SERVICE_AREA_SEED.wards.forEach((w) => {
      console.log(
        `  Ward ${String(w.number).padStart(2, "0")}: ${w.mohallas.length > 0 ? w.mohallas.join(" | ") : "(Free-text mohalla)"}`
      );
    });
    console.log("[ServiceArea Seed] Dry-run complete. Re-run with --apply to upsert.");
    return;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is required when running with --apply.");
  }

  await mongoose.connect(uri);
  try {
    const doc = await ServiceArea.findOneAndUpdate(
      { areaId: SULTANGANJ_SERVICE_AREA_SEED.areaId },
      { $set: SULTANGANJ_SERVICE_AREA_SEED },
      { upsert: true, new: true }
    );
    console.log(`[ServiceArea Seed] Upserted areaId=${doc.areaId} with ${doc.wards.length} wards.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("[ServiceArea Seed] Error:", err);
  process.exit(1);
});
