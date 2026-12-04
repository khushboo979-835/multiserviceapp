/**
 * Local Development Database Seeder
 * STRICTLY FORBIDDEN IN PRODUCTION (NODE_ENV === "production").
 */
import dotenv from "dotenv";
import mongoose from "mongoose";
import { User } from "../models/User";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { hashPartnerPassword } from "../models/Partner";
import { ProviderProfile } from "../models/ProviderProfile";
import { CategoryModel } from "../models/Category";
import { generateTemporaryPassword, hashPasswordSalted } from "../utils/password";
import { assertLocalTestDatabase } from "../utils/localDatabaseGuard";

dotenv.config();

async function seedLocalDev() {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("Refusing to run dev seed script unless NODE_ENV=development.");
  }

  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("TEST_MONGODB_URI or MONGODB_URI is required to run dev seeder.");
  }
  const targetDb = assertLocalTestDatabase(uri);

  await mongoose.connect(uri);
  console.log("[seedLocalDev] Connected to local dev MongoDB");

  const devPassword = generateTemporaryPassword(24);
  const devHash = hashPasswordSalted(devPassword);

  await User.findOneAndUpdate(
    { phoneNumber: "+919000000001" },
    {
      name: "Dev Customer",
      phoneNumber: "+919000000001",
      email: "devcustomer@local.test",
      password: devHash,
      role: "CUSTOMER",
      walletBalance: 0,
    },
    { upsert: true, new: true }
  );

  const partnerUser = await User.findOneAndUpdate(
    { phoneNumber: "+919000000002" },
    {
      name: "Dev Partner",
      phoneNumber: "+919000000002",
      email: "devpartner@local.test",
      password: devHash,
      role: "PROVIDER",
      walletBalance: 0,
    },
    { upsert: true, new: true }
  );

  await DeliveryPartner.findOneAndUpdate(
    { phone: "+919000000002" },
    {
      partnerId: "dp_dev_partner_1",
      name: "Dev Partner",
      phone: "+919000000002",
      email: "devpartner@local.test",
      password: hashPartnerPassword(devPassword),
      vehicleType: "Bike",
      vehicleNumber: "DEV-01-0001",
      isVerified: true,
      isAvailable: true,
    },
    { upsert: true, new: true }
  );

  await ProviderProfile.findOneAndUpdate(
    { partnerId: "prov_dev_partner_1" },
    {
      userId: String(partnerUser._id),
      partnerId: "prov_dev_partner_1",
      name: "Dev Partner",
      phone: "+919000000002",
      passwordHash: devHash,
      isApproved: true,
      isOnline: true,
      skills: ["AC Repair & Service", "Mobile Repair", "Beauty Parlour"],
    },
    { upsert: true, new: true }
  );

  await CategoryModel.findOneAndUpdate(
    { categoryId: "cat_dev_ac" },
    {
      categoryId: "cat_dev_ac",
      name: "AC Repair & Service",
      slug: "ac-repair",
      description: "Doorstep AC servicing & repair",
      imageUrl: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=400",
      isActive: true,
      orderIndex: 1,
      subcategories: [
        {
          id: "sub_ac_service",
          name: "Split AC Foam Jet Service",
          slug: "split-ac-foam-jet",
          description: "Complete indoor and outdoor jet cleaning",
          basePrice: 499,
          imageUrl: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=400",
          formConfig: { fields: [] },
        },
      ],
    },
    { upsert: true, new: true }
  );

  console.log("[seedLocalDev] Seeded dev customer, partner, and sample service category cleanly.");
  await mongoose.disconnect();
}

seedLocalDev().catch((err) => {
  console.error("[seedLocalDev] Error:", err);
  process.exit(1);
});
