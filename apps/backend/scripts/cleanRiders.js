const dns = require("dns");
try { dns.setServers(["8.8.8.8", "1.1.1.1"]); } catch {}
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const mongoose = require("mongoose");

const uri = process.env.MONGODB_URI;

async function run() {
  console.log("Connecting to:", uri.replace(/:([^@]+)@/, ":****@"));
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  const riders = await db.collection("deliverypartners").find({}).toArray();
  console.log("Found", riders.length, "riders in MongoDB Atlas:");
  riders.forEach(r => console.log(`- ID: ${r.partnerId}, Name: ${r.name}, Phone: ${r.phone}, Vehicle: ${r.vehicleNumber}`));

  // Delete duplicate or placeholder riders ("mithun" or "BR-01-XX-0000")
  const result = await db.collection("deliverypartners").deleteMany({
    $or: [
      { name: { $regex: /mithun/i } },
      { vehicleNumber: "BR-01-XX-0000" },
      { vehicleNumber: { $regex: /XX-0000/i } }
    ]
  });
  console.log("Deleted count of placeholder/duplicate riders:", result.deletedCount);

  const remaining = await db.collection("deliverypartners").find({}).toArray();
  console.log("Remaining valid riders in database:", remaining.length);
  remaining.forEach(r => console.log(`- ID: ${r.partnerId}, Name: ${r.name}, Phone: ${r.phone}, Vehicle: ${r.vehicleNumber}`));

  await mongoose.disconnect();
}

run().catch(console.error);
