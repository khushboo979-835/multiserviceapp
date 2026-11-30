const dns = require("dns");
try { dns.setServers(["8.8.8.8", "1.1.1.1"]); } catch {}
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const crypto = require("crypto");

function hashDeliveryPassword(plain) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(plain, salt, 1000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

const uri = process.env.MONGODB_URI;

async function run() {
  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  const validRiders = [
    {
      partnerId: "INP-7001",
      name: "Ramesh Kumar",
      phone: "+919812345678",
      email: "ramesh.kumar@rider.inishacityservice.com",
      password: hashDeliveryPassword("Ramesh@2026"),
      vehicleType: "Bike",
      vehicleNumber: "BR-01-AB-4819",
      licenseNumber: "DL-BR01-2022-88129",
      aadhaarNumber: "7812 4412 9901",
      profilePhoto: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=150",
      isAvailable: true,
      isVerified: true,
      role: "INISHA_DELIVERY",
      walletBalance: 1450,
      totalDeliveries: 84,
      rating: 4.9,
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      partnerId: "SHP-3021",
      name: "Amit Sharma",
      phone: "+919876512345",
      email: "amit.sharma@rider.inishacityservice.com",
      password: hashDeliveryPassword("Amit@2026"),
      vehicleType: "Scooter",
      vehicleNumber: "BR-01-EF-9214",
      licenseNumber: "DL-BR01-2023-11029",
      aadhaarNumber: "6512 8821 3312",
      profilePhoto: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150",
      isAvailable: true,
      isVerified: true,
      role: "SHOP_DELIVERY",
      walletBalance: 820,
      totalDeliveries: 42,
      rating: 4.8,
      createdAt: new Date(),
      updatedAt: new Date()
    },
    {
      partnerId: "INP-7002",
      name: "Vikash Singh",
      phone: "+919123456789",
      email: "vikash.singh@rider.inishacityservice.com",
      password: hashDeliveryPassword("Vikash@2026"),
      vehicleType: "Bike",
      vehicleNumber: "BR-01-CD-1192",
      licenseNumber: "DL-BR01-2021-99812",
      aadhaarNumber: "9012 3341 5567",
      profilePhoto: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150",
      isAvailable: false,
      isVerified: true,
      role: "INISHA_DELIVERY",
      walletBalance: 2100,
      totalDeliveries: 112,
      rating: 5.0,
      createdAt: new Date(),
      updatedAt: new Date()
    }
  ];

  for (const r of validRiders) {
    await db.collection("deliverypartners").updateOne(
      { phone: r.phone },
      { $set: r },
      { upsert: true }
    );
    console.log(`Seeded clean rider: ${r.name} (${r.partnerId}) - ${r.vehicleNumber}`);
  }

  await mongoose.disconnect();
}

run().catch(console.error);
