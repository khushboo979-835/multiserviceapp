import { Router, Request, Response } from "express";
import { compactImageExpr, compactImagesArrayExpr, getPublicBaseUrl } from "../utils/inlineMediaProxy";
import mongoose from "mongoose";
import Product from "../models/Product";
import Shop from "../models/Shop";
import Coupon from "../models/Coupon";
import { requireAdmin } from "../middleware/adminAuth";
import { deleteCloudinaryAssets } from "../services/cloudinary.service";
import { isLocalTestDatabase } from "../utils/localDatabaseGuard";

const router = Router();

const buildProductQuery = (id: string) => {
  if (mongoose.Types.ObjectId.isValid(id)) {
    return { $or: [{ id }, { _id: id }] };
  }
  return { id };
};

const normalizeProductCategory = (value: unknown) => {
  const raw = String(value || "").trim();
  if (!raw) return "GENERAL";
  const normalized = raw.toLowerCase();
  if (normalized === "food" || normalized.includes("restaurant") || normalized.includes("biryani") || normalized.includes("meal") || normalized.includes("snack") || normalized.includes("dish")) return "FOOD";
  if (normalized.includes("sweet") || normalized.includes("mithai") || normalized.includes("bakery") || normalized.includes("cake")) return "SWEETS_BAKERY";
  if (normalized.includes("foot") || normalized.includes("slipper") || normalized.includes("sandal") || normalized.includes("shoe")) return "FOOTWEAR";
  if (normalized.includes("saree") || normalized.includes("women") || normalized.includes("kurti") || normalized.includes("dress")) return "WOMENS_FASHION";
  if (normalized.includes("men") || normalized.includes("shirt") || normalized.includes("sock") || normalized.includes("t-shirt") || normalized.includes("pant")) return "MENS_FASHION";
  if (normalized.includes("groc") || normalized.includes("staple") || normalized.includes("dairy") || normalized.includes("veg")) return "GROCERY";
  if (normalized.includes("accessor") || normalized.includes("wallet") || normalized.includes("cover") || normalized.includes("cable") || normalized.includes("glass")) return "MOBILE_ACCESSORIES";
  if (normalized.includes("phone") || normalized.includes("mobile")) return "MOBILE_PHONES";
  if (normalized.includes("beauty") || normalized.includes("salon") || normalized.includes("parlour") || normalized.includes("serum") || normalized.includes("facial")) return "BEAUTY_PARLOUR";
  if (normalized.includes("elect")) return "ELECTRONICS";
  if (normalized.includes("home") || normalized.includes("spare") || normalized.includes("ro ") || normalized.includes("ac ")) return "HOME_NEEDS";
  return raw.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "GENERAL";
};

const sanitizeSpecifications = (specs: unknown) => {
  if (!Array.isArray(specs)) return [];
  return specs
    .map((item: any) => ({
      label: String(item?.label || "").trim(),
      value: String(item?.value || "").trim(),
    }))
    .filter((item) => item.label.length > 0 && item.value.length > 0);
};

const sanitizeVariants = (variants: unknown) => {
  if (!Array.isArray(variants)) return [];
  return variants
    .map((v: any) => ({
      name: String(v?.name || "").trim(),
      options: Array.isArray(v?.options)
        ? v.options.map((opt: any) => String(opt || "").trim()).filter(Boolean)
        : [],
      ...(Number.isFinite(Number(v?.price)) && Number(v?.price) > 0 ? { price: Number(v.price) } : {}),
      ...(Number.isFinite(Number(v?.mrp)) && Number(v?.mrp) > 0 ? { mrp: Number(v.mrp) } : {}),
      ...(typeof v?.image === "string" && v.image.trim() ? { image: v.image.trim() } : {}),
    }))
    .filter((v) => v.name.length > 0 && v.options.length > 0);
};

// Default initial store products across all categories
const DEFAULT_PRODUCTS = [
  // 🩴 Reference App Footwear, Sarees & Lifestyle (Matching Client Mockup)
  {
    id: "prod_foot_1",
    name: "Slippers for Men (Black, 10)",
    category: "FOOTWEAR",
    categoryName: "Footwear & Slippers",
    description: "Comfortable ultra-light daily wear flip flops and slippers for men with soft anti-slip rubber sole.",
    price: 196,
    originalPrice: 499,
    mrp: 499,
    discountPercentage: 61,
    unit: "1 Pair",
    imageUrl: "https://images.unsplash.com/photo-1603808033192-082d6919d3e1?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1603808033192-082d6919d3e1?w=500&q=80"],
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 25,
    sellerName: "Bansal Trading Co.",
    brand: "Footstar",
    offerTitle: "% Off up to ₹150",
    couponCode: "PREPAID_12",
    offerDescription: "Valid on prepaid orders • Tap for details",
    badgeText: "₹303 OFF",
  },
  {
    id: "prod_saree_1",
    name: "Jimmy Choo Solid Saree For Women, Yellow",
    category: "WOMENS_FASHION",
    categoryName: "Women's Sarees & Ethnic",
    description: "Elegant lightweight Jimmy Choo silk fabric saree with designer border and matching unstitched blouse piece.",
    price: 473,
    originalPrice: 799,
    mrp: 799,
    discountPercentage: 41,
    unit: "1 Pcs",
    imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=500&q=80"],
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 30,
    sellerName: "Pooja Sarees Varanasi",
    brand: "Ethnic Weaves",
    offerTitle: "% Off up to ₹150",
    couponCode: "PREPAID_12",
    offerDescription: "Valid on prepaid orders • Tap for details",
    badgeText: "₹326 OFF",
  },
  {
    id: "prod_acc_wallet",
    name: "Leather Wallet for Men (Multicolor)",
    category: "MOBILE_ACCESSORIES",
    categoryName: "Accessories & Wallets",
    description: "Premium handcrafted bifold leather wallet with RFID blocking, multiple card slots and coin pocket.",
    price: 177,
    originalPrice: 899,
    mrp: 899,
    discountPercentage: 80,
    unit: "1 Pcs",
    imageUrl: "https://images.unsplash.com/photo-1627123424574-724758594e93?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1627123424574-724758594e93?w=500&q=80"],
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 20,
    sellerName: "Bansal Trading Co.",
    brand: "Urban Leather",
    offerTitle: "% Off up to ₹150",
    couponCode: "PREPAID_12",
    offerDescription: "Valid on prepaid orders • Tap for details",
    badgeText: "₹722 OFF",
  },
  {
    id: "prod_saree_2",
    name: "Georgette Solid Saree For Women, Purple",
    category: "WOMENS_FASHION",
    categoryName: "Women's Sarees & Ethnic",
    description: "Rich party wear georgette saree featuring intricate silver lace work and contrasting blouse.",
    price: 473,
    originalPrice: 799,
    mrp: 799,
    discountPercentage: 41,
    unit: "1 Pcs",
    imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?w=500&q=80"],
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 30,
    sellerName: "Kashi Textiles",
    brand: "Varanasi Silk Hub",
    badgeText: "₹326 OFF",
  },
  {
    id: "prod_mens_socks",
    name: "Cotton Socks for Men (Multicolor, Set of 6)",
    category: "MENS_FASHION",
    categoryName: "Men's Fashion",
    description: "Breathable combed cotton ankle socks with cushioned sole and anti-sweat mesh weave.",
    price: 160,
    originalPrice: 599,
    mrp: 599,
    discountPercentage: 73,
    unit: "Set of 6",
    imageUrl: "https://images.unsplash.com/photo-1586350977771-b3b0abd50c82?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1586350977771-b3b0abd50c82?w=500&q=80"],
    inStock: true,
    rating: 4.7,
    deliveryTimeMins: 20,
    sellerName: "Bansal Trading Co.",
    brand: "ComfyFeet",
    badgeText: "₹439 OFF",
  },
  {
    id: "prod_saree_3",
    name: "Organza Embellished Saree For Women, Pink",
    category: "WOMENS_FASHION",
    categoryName: "Women's Sarees & Ethnic",
    description: "Soft organza floral printed festive saree with scalloped hand-embroidered border.",
    price: 474,
    originalPrice: 799,
    mrp: 799,
    discountPercentage: 41,
    unit: "1 Pcs",
    imageUrl: "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?w=500&q=80"],
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 30,
    sellerName: "Kashi Textiles",
    brand: "Shubhika Sarees",
    badgeText: "₹325 OFF",
  },
  {
    id: "prod_beauty_serum",
    name: "Turmeric Dark Spot Corrector Face Serum",
    category: "BEAUTY_PARLOUR",
    categoryName: "Beauty & Personal Care",
    description: "Natural turmeric and vitamin C oil glow serum for fading dark spots, pigmentation and brightening skin tone.",
    price: 256,
    originalPrice: 499,
    mrp: 499,
    discountPercentage: 49,
    unit: "30ml Dropper Bottle",
    imageUrl: "https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=500&q=80"],
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 20,
    sellerName: "PureAura Wellness",
    brand: "Glow Botanicals",
    offerTitle: "% Off up to ₹150",
    couponCode: "PREPAID_12",
    offerDescription: "Valid on prepaid orders • Tap for details",
    badgeText: "₹243 OFF",
  },
  {
    id: "prod_foot_2",
    name: "Casual Comfort Men's Sandals (Tan Brown)",
    category: "FOOTWEAR",
    categoryName: "Footwear & Slippers",
    description: "Durable adjustable strap outdoor walking sandals with contoured arch support footbed.",
    price: 349,
    originalPrice: 899,
    mrp: 899,
    discountPercentage: 61,
    unit: "1 Pair",
    imageUrl: "https://images.unsplash.com/photo-1549298916-b41d501d3772?w=500&q=80",
    images: ["https://images.unsplash.com/photo-1549298916-b41d501d3772?w=500&q=80"],
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 25,
    sellerName: "Bansal Trading Co.",
    brand: "Walkmate",
    badgeText: "₹550 OFF",
  },
  // 🛒 Grocery & Instant Essentials (10-Min Delivery)
  {
    id: "prod_groc_1",
    name: "Fortune Premium Kachi Ghani Pure Mustard Oil (1L)",
    category: "GROCERY",
    categoryName: "Grocery & Staples",
    description: "Cold pressed rich aroma authentic mustard oil for healthy everyday Indian cooking.",
    price: 145,
    originalPrice: 175,
    discountPercentage: 17,
    unit: "1 Litre Pouch",
    imageUrl: "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 10,
  },
  {
    id: "prod_groc_2",
    name: "Aashirvaad Shudh Chakki Fresh Atta (10kg)",
    category: "GROCERY",
    categoryName: "Grocery & Staples",
    description: "100% whole wheat grain flour, high dietary fiber for ultra soft rotis.",
    price: 435,
    originalPrice: 490,
    discountPercentage: 11,
    unit: "10 kg Bag",
    imageUrl: "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 15,
  },
  {
    id: "prod_groc_3",
    name: "India Gate Super Basmati Rice (5kg)",
    category: "GROCERY",
    categoryName: "Grocery & Staples",
    description: "Aged long grain aromatic basmati rice for royal biryani, pulao and daily meals.",
    price: 520,
    originalPrice: 650,
    discountPercentage: 20,
    unit: "5 kg Bag",
    imageUrl: "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=500&q=80",
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 15,
  },
  {
    id: "prod_groc_4",
    name: "Amul Pasteurised Pure Salted Butter (500g)",
    category: "GROCERY",
    categoryName: "Dairy & Breakfast",
    description: "The classic Utterly Butterly Delicious taste of pure cow & buffalo milk butter.",
    price: 275,
    originalPrice: 295,
    discountPercentage: 7,
    unit: "500g Block",
    imageUrl: "https://images.unsplash.com/photo-1589985270826-4b7bb135bc9d?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 10,
  },
  {
    id: "prod_groc_5",
    name: "Amul Taaza Homogenised Toned Milk (1 Litre Tetra Pack)",
    category: "GROCERY",
    categoryName: "Dairy & Breakfast",
    description: "Fresh toned milk, rich in calcium and protein, zero preservatives.",
    price: 72,
    originalPrice: 76,
    discountPercentage: 5,
    unit: "1 Litre",
    imageUrl: "https://images.unsplash.com/photo-1550583724-b2692b85b150?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 10,
  },
  {
    id: "prod_groc_6",
    name: "Maggi 2-Minute Masala Instant Noodles (Pack of 12)",
    category: "GROCERY",
    categoryName: "Snacks & Instant Food",
    description: "India's favorite noodle with goodness of iron and signature aromatic spice mix.",
    price: 168,
    originalPrice: 192,
    discountPercentage: 12,
    unit: "840g (12 x 70g)",
    imageUrl: "https://images.unsplash.com/photo-1612927601601-6638404737ce?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 10,
  },
  {
    id: "prod_groc_7",
    name: "Tata Salt Vacuum Evaporated Iodised Salt (1kg)",
    category: "GROCERY",
    categoryName: "Grocery & Staples",
    description: "Desh ka namak, vacuum evaporated pure white salt enriched with iodine.",
    price: 28,
    originalPrice: 30,
    discountPercentage: 7,
    unit: "1 kg Pouch",
    imageUrl: "https://images.unsplash.com/photo-1518110925495-5fe2fda0442c?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 10,
  },

  // 📱 Mobile Phones & Devices
  {
    id: "prod_mob_1",
    name: "Apple iPhone 15 (128GB - Blue)",
    category: "MOBILE_PHONES",
    categoryName: "Mobile Phones",
    description: "Dynamic Island, 48MP Main Camera, A16 Bionic Chip, USB-C Charging with 1 Year Apple Warranty.",
    price: 65999,
    originalPrice: 79900,
    discountPercentage: 17,
    unit: "1 Unit",
    imageUrl: "https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 30,
    brand: "Apple",
  },
  {
    id: "prod_mob_2",
    name: "Samsung Galaxy S24 5G (8GB / 256GB)",
    category: "MOBILE_PHONES",
    categoryName: "Mobile Phones",
    description: "Galaxy AI, Circle to Search, 50MP Pro-visual Engine, Armor Aluminum with Gorilla Armor.",
    price: 74999,
    originalPrice: 84999,
    discountPercentage: 12,
    unit: "1 Unit",
    imageUrl: "https://images.unsplash.com/photo-1610945415295-d9bbf067e59c?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 30,
    brand: "Samsung",
  },
  {
    id: "prod_mob_3",
    name: "OnePlus 12R 5G (16GB RAM / 256GB)",
    category: "MOBILE_PHONES",
    categoryName: "Mobile Phones",
    description: "Snapdragon 8 Gen 2, 4th Gen LTPO 120Hz ProXDR Display, 5500mAh Battery with 100W SUPERVOOC.",
    price: 42999,
    originalPrice: 45999,
    discountPercentage: 7,
    unit: "1 Unit",
    imageUrl: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=500&q=80",
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 30,
    brand: "OnePlus",
  },
  {
    id: "prod_mob_4",
    name: "Redmi Note 13 Pro 5G (8GB / 128GB)",
    category: "MOBILE_PHONES",
    categoryName: "Mobile Phones",
    description: "200MP OIS Camera, 1.5K 120Hz Curved AMOLED, 67W Turbo Charge with 1 Year Warranty.",
    price: 18999,
    originalPrice: 23999,
    discountPercentage: 21,
    unit: "1 Unit",
    imageUrl: "https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?w=500&q=80",
    inStock: true,
    rating: 4.7,
    deliveryTimeMins: 30,
    brand: "Xiaomi / Redmi",
  },

  // 🔌 Mobile Accessories & Peripherals
  {
    id: "prod_acc_1",
    name: "65W SuperVOOC / Dash Fast Charger with Type-C Cable",
    category: "MOBILE_ACCESSORIES",
    categoryName: "Mobile Accessories",
    description: "Ultra-fast charging for OnePlus, Realme, Oppo, Samsung, Xiaomi with multi-layer surge protection.",
    price: 699,
    originalPrice: 1499,
    discountPercentage: 53,
    unit: "1 Pack",
    imageUrl: "https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 15,
  },
  {
    id: "prod_acc_2",
    name: "9D Edge-to-Edge Tempered Glass (All Models)",
    category: "MOBILE_ACCESSORIES",
    categoryName: "Mobile Accessories",
    description: "Oleophobic coating, anti-fingerprint, scratch resistant, high touch sensitivity.",
    price: 199,
    originalPrice: 499,
    discountPercentage: 60,
    unit: "1 Piece",
    imageUrl: "https://images.unsplash.com/photo-1601784551446-20c9e07cdbdb?w=500&q=80",
    inStock: true,
    rating: 4.7,
    deliveryTimeMins: 15,
  },
  {
    id: "prod_acc_3",
    name: "Shockproof Airbag Silicon Back Cover (Clear Anti-Yellow)",
    category: "MOBILE_ACCESSORIES",
    categoryName: "Mobile Accessories",
    description: "Military grade drop protection with raised camera bumper and crystal transparency.",
    price: 149,
    originalPrice: 399,
    discountPercentage: 63,
    unit: "1 Piece",
    imageUrl: "https://images.unsplash.com/photo-1580910051074-3eb694886505?w=500&q=80",
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 15,
  },

  // 💄 Beauty & Parlour Kits
  {
    id: "prod_beau_1",
    name: "VLCC Natural Science Gold Facial Kit (Salon Glow)",
    category: "BEAUTY_PARLOUR",
    categoryName: "Beauty & Parlour",
    description: "6-step gold radiance facial kit enriched with 24k gold bhasma for instant wedding glow.",
    price: 299,
    originalPrice: 375,
    discountPercentage: 20,
    unit: "60g Single Use Kit",
    imageUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&q=80",
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 20,
  },
  {
    id: "prod_beau_2",
    name: "L'Oreal Paris Mythic Oil Hair Spa Nourishing Cream (500ml)",
    category: "BEAUTY_PARLOUR",
    categoryName: "Beauty & Parlour",
    description: "Deep conditioning argan oil spa cream for silky smooth frizz-free salon hair at home.",
    price: 649,
    originalPrice: 850,
    discountPercentage: 24,
    unit: "500ml Tub",
    imageUrl: "https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388?w=500&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 20,
  },

  // 🏠 Home Needs & Appliances Spares
  {
    id: "prod_2",
    name: "Universal Split AC Copper Coil Jet Spray",
    category: "HOME_NEEDS",
    categoryName: "AC Spares",
    description: "Deep foam coil cleaner bottle with jet nozzle for instant cooling improvement.",
    price: 450,
    originalPrice: 699,
    discountPercentage: 35,
    unit: "500ml",
    imageUrl: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=400&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 30,
  },
  {
    id: "prod_3",
    name: "RO Sediment & Carbon Filter Membrane Kit",
    category: "HOME_NEEDS",
    categoryName: "Home Spares",
    description: "100 GPD high TDS filtration membrane set for pure drinking water.",
    price: 899,
    originalPrice: 1499,
    discountPercentage: 40,
    unit: "1 Set",
    imageUrl: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=400&q=80",
    inStock: true,
    rating: 4.7,
    deliveryTimeMins: 30,
  },

  // 🎧 Electronics & Electrical
  {
    id: "prod_4",
    name: "Heavy Duty 16A Modular Switch & Socket Box",
    category: "ELECTRONICS",
    categoryName: "Electrical",
    description: "Polycarbonate fire-resistant modular switch board with LED surge indicator.",
    price: 220,
    originalPrice: 350,
    discountPercentage: 37,
    unit: "1 Unit",
    imageUrl: "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&q=80",
    inStock: true,
    rating: 4.9,
    deliveryTimeMins: 30,
  },
  {
    id: "prod_elec_2",
    name: "Syska 12W B22 LED Cool White Light Bulb (Pack of 4)",
    category: "ELECTRONICS",
    categoryName: "Electrical",
    description: "6500K bright white daylight, 90% energy saving with 2 years warranty.",
    price: 349,
    originalPrice: 799,
    discountPercentage: 56,
    unit: "Pack of 4",
    imageUrl: "https://images.unsplash.com/photo-1550985616-10810253b84d?w=500&q=80",
    inStock: true,
    rating: 4.8,
    deliveryTimeMins: 20,
  },
];

// Auto-seed initial catalog products if they do not exist
let isCatalogSeeded = false;
const seedInitialCatalog = async () => {
  if (!isLocalTestDatabase(process.env.TEST_MONGODB_URI || process.env.MONGODB_URI)) {
    return;
  }
  if (isCatalogSeeded) return;
  try {
    for (const p of DEFAULT_PRODUCTS) {
      await Product.updateOne({ id: p.id }, { $setOnInsert: p }, { upsert: true });
    }
    // Automatically rectify mushroom category to GROCERY in database
    await Product.updateMany(
      { $or: [{ name: /mashroom/i }, { name: /mushroom/i }] },
      { $set: { category: "GROCERY", categoryName: "Grocery & Fresh Vegetables" } }
    );
    isCatalogSeeded = true;
    console.log("✅ [E-Commerce Seeder]: Multi-category live catalog seeded successfully in MongoDB Atlas.");
  } catch (err: any) {
    console.warn("⚠️ Catalog seed notice:", err.message);
  }
};
seedInitialCatalog();

// GET /api/ecommerce/products and GET /api/products - Get all products with optional category filter
const getProductsHandler = async (req: Request, res: Response) => {
  try {
    const { category, search } = req.query;
    const query: any = {
      price: { $gt: 0 },
    };

    if (category && category !== "ALL" && category !== "all") {
      const catStr = String(category).trim();
      const catEscaped = catStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const catRegex = new RegExp(catEscaped, "i");

      const orConditions: any[] = [
        { category: catRegex },
        { categoryName: catRegex },
      ];

      const normalized = normalizeProductCategory(catStr);
      if (normalized) {
        orConditions.push({ category: normalized });
      }

      query.$or = orConditions;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [
        ...(query.$or || []),
        { name: searchRegex },
        { description: searchRegex },
        { brand: searchRegex },
      ];
    }

    const baseUrl = getPublicBaseUrl(req);
    const products = await Product.aggregate([
      { $match: query },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "products"),
          images: compactImagesArrayExpr(baseUrl),
        },
      },
      { $sort: { createdAt: -1 } },
    ]);
    return res.status(200).json(products);
  } catch (error) {
    console.error("Error fetching products:", error);
    return res.status(503).json({ success: false, message: "Unable to load products from the database" });
  }
};

// GET /api/ecommerce/products/:id and GET /api/products/:id - Get single product details
const getProductByIdHandler = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const baseUrl = getPublicBaseUrl(req);
    const matches = await Product.aggregate([
      { $match: buildProductQuery(id) },
      { $limit: 1 },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "products"),
          images: compactImagesArrayExpr(baseUrl),
        },
      },
    ]);
    const product = matches[0];
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }
    return res.status(200).json(product);
  } catch (error) {
    console.error("Error fetching product details:", error);
    return res.status(500).json({ success: false, message: "Failed to load product details" });
  }
};

router.get("/products", getProductsHandler);
router.get("/products/:id", getProductByIdHandler);

export const productsRouter = Router();
productsRouter.get("/", getProductsHandler);
productsRouter.get("/:id", getProductByIdHandler);

// POST /api/ecommerce/products - Admin create product
router.post("/products", requireAdmin, async (req: Request, res: Response) => {
  try {
    const cleanBody: any = { ...(req.body || {}) };
    delete cleanBody._id;
    delete cleanBody.__v;
    delete cleanBody.createdAt;
    delete cleanBody.updatedAt;

    const cleanShopId = String(cleanBody.shopId || "").trim();
    if (!cleanShopId || cleanShopId.toLowerCase() === "inisha_official") {
      return res.status(400).json({
        success: false,
        error: "Please select a real valid shop before creating a product.",
      });
    }
    const linkedShop = await Shop.findOne({ shopId: cleanShopId }).select("shopId name").lean<any>();
    if (!linkedShop) {
      return res.status(400).json({
        success: false,
        error: "Selected shop does not exist.",
      });
    }

    const prodId = cleanBody.id || `prod_${Date.now()}`;
    const images = Array.isArray(cleanBody.images) && cleanBody.images.length > 0
      ? cleanBody.images.filter((img: any) => typeof img === "string" && img.trim().length > 0)
      : cleanBody.imageUrl ? [cleanBody.imageUrl] : [];
    const primaryImage = images[0] || cleanBody.imageUrl || "";
    const price = Number(cleanBody.price || 0);
    const originalPrice = Number(cleanBody.originalPrice || cleanBody.mrp || cleanBody.price || 0);
    const discount = originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;

    const product = await Product.findOneAndUpdate(
      { id: prodId },
      {
        ...cleanBody,
        id: prodId,
        shopId: linkedShop.shopId,
        shopName: linkedShop.name,
        sellerName: linkedShop.name,
        imageUrl: primaryImage,
        images: images.length > 0 ? images : primaryImage ? [primaryImage] : [],
        inStock: cleanBody.inStock ?? true,
        isActive: cleanBody.isActive !== undefined ? Boolean(cleanBody.isActive) : true,
        stock: cleanBody.stock !== undefined ? Number(cleanBody.stock) : 100,
        category: normalizeProductCategory(cleanBody.category || cleanBody.categoryName),
        categoryName: cleanBody.categoryName || cleanBody.category || "General",
        price,
        originalPrice,
        mrp: originalPrice,
        discountPercentage: discount,
        variants: sanitizeVariants(cleanBody.variants),
        specifications: sanitizeSpecifications(cleanBody.specifications),
        brand: cleanBody.brand || "",
      },
      { upsert: true, new: true }
    );

    const io = req.app.get("io");
    if (io) {
      const event = { action: "CREATE", id: prodId, product, timestamp: Date.now() };
      io.emit("product:change", event);
      io.emit("product:updated", { ...event, action: "CREATED" });
      io.emit("catalog_updated", { type: "PRODUCT_CREATED", ...event });
    }

    return res.status(201).json(product);
  } catch (error: any) {
    console.error("Error creating product:", error);
    return res.status(500).json({ error: error.message || "Failed to create product" });
  }
});

// PUT /api/ecommerce/products/:id - Admin update product
router.put("/products/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const productData: any = { ...(req.body || {}) };
    delete productData._id;
    delete productData.__v;
    delete productData.createdAt;
    delete productData.updatedAt;

    const productQuery = buildProductQuery(id);
    const existing = await Product.findOne(productQuery);

    const images = Array.isArray(productData.images) && productData.images.length > 0
      ? productData.images.filter((img: any) => typeof img === "string" && img.trim().length > 0)
      : productData.imageUrl ? [productData.imageUrl] : undefined;
    const primaryImage = images ? images[0] : productData.imageUrl;

    // Check if any old images were removed in this update and clean up Cloudinary storage
    if (existing && Array.isArray(existing.images) && images) {
      const removedImages = existing.images.filter((oldImg: string) => !images.includes(oldImg));
      if (removedImages.length > 0) {
        deleteCloudinaryAssets(removedImages).catch((err) =>
          console.warn("Background asset cleanup warning:", err)
        );
      }
    }

    const price = productData.price !== undefined ? Number(productData.price) : undefined;
    const originalPrice = productData.mrp !== undefined
      ? Number(productData.mrp)
      : productData.originalPrice !== undefined
      ? Number(productData.originalPrice)
      : undefined;

    const updatePayload: any = {
      ...productData,
      ...(productData.category !== undefined || productData.categoryName !== undefined
        ? {
            category: normalizeProductCategory(productData.category || productData.categoryName),
            categoryName: productData.categoryName || productData.category || "General",
          }
        : {}),
      ...(price !== undefined && Number.isFinite(price) ? { price } : {}),
      ...(originalPrice !== undefined && Number.isFinite(originalPrice)
        ? { originalPrice, mrp: originalPrice }
        : {}),
      ...(productData.stock !== undefined && Number.isFinite(Number(productData.stock))
        ? { stock: Number(productData.stock) }
        : {}),
      ...(productData.isActive !== undefined ? { isActive: Boolean(productData.isActive) } : {}),
      ...(productData.variants !== undefined ? { variants: sanitizeVariants(productData.variants) } : {}),
      ...(productData.specifications !== undefined
        ? { specifications: sanitizeSpecifications(productData.specifications) }
        : {}),
    };

    if (typeof productData.shopId === "string" && productData.shopId.trim()) {
      const targetShop = await Shop.findOne({ shopId: productData.shopId.trim() }).select("shopId name").lean<any>();
      if (!targetShop) {
        return res.status(400).json({ success: false, error: "Selected shop does not exist." });
      }
      updatePayload.shopId = targetShop.shopId;
      updatePayload.shopName = targetShop.name;
      updatePayload.sellerName = targetShop.name;
    }

    if (images) {
      updatePayload.images = images;
      if (primaryImage) updatePayload.imageUrl = primaryImage;
    } else if (productData.imageUrl) {
      updatePayload.imageUrl = productData.imageUrl;
    }

    if (
      price !== undefined &&
      Number.isFinite(price) &&
      originalPrice !== undefined &&
      Number.isFinite(originalPrice) &&
      originalPrice > 0
    ) {
      updatePayload.discountPercentage =
        originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;
    }

    if (!existing && !updatePayload.id && !mongoose.Types.ObjectId.isValid(id)) {
      updatePayload.id = id;
    }

    Object.keys(updatePayload).forEach((key) => {
      if (updatePayload[key] === undefined) {
        delete updatePayload[key];
      }
    });

    const updated = await Product.findOneAndUpdate(
      productQuery,
      { $set: updatePayload },
      { upsert: true, new: true }
    );

    const io = req.app.get("io");
    if (io) {
      const event = { action: "UPDATE", id, product: updated, timestamp: Date.now() };
      io.emit("product:change", event);
      io.emit("product:updated", { ...event, action: "UPDATED" });
      io.emit("catalog_updated", { type: "PRODUCT_UPDATED", ...event });
    }

    return res.status(200).json(updated);
  } catch (error: any) {
    console.error("Error updating product:", error);
    return res.status(500).json({ error: error.message || "Failed to update product" });
  }
});

// POST /api/ecommerce/products/bulk - Admin bulk assign shop or hide/show (no deletes)
router.post("/products/bulk", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { productIds, action, shopId } = req.body || {};
    if (!Array.isArray(productIds) || productIds.length === 0) {
      return res.status(400).json({ success: false, message: "Select at least one product." });
    }
    const cleanIds = productIds.map((v: any) => String(v || "").trim()).filter(Boolean);
    if (cleanIds.length === 0) {
      return res.status(400).json({ success: false, message: "No valid product IDs provided." });
    }
    const objectIds = cleanIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    const filter: any =
      objectIds.length > 0
        ? { $or: [{ id: { $in: cleanIds } }, { _id: { $in: objectIds } }] }
        : { id: { $in: cleanIds } };

    if (action === "ASSIGN_SHOP") {
      const cleanShopId = String(shopId || "").trim();
      if (!cleanShopId || cleanShopId.toLowerCase() === "inisha_official") {
        return res.status(400).json({
          success: false,
          message: "Please select a real approved shop.",
        });
      }
      const targetShop = await Shop.findOne({ shopId: cleanShopId }).lean<any>();
      if (
        !targetShop ||
        targetShop.isActive === false ||
        !targetShop.isApproved ||
        targetShop.isBlocked ||
        String(targetShop.kycStatus || "").toUpperCase() !== "APPROVED"
      ) {
        return res.status(400).json({
          success: false,
          message: "Target shop must exist and be active, approved & KYC verified.",
        });
      }
      const result = await Product.updateMany(filter, {
        $set: {
          shopId: targetShop.shopId,
          shopName: targetShop.name,
          sellerName: targetShop.name,
        },
      });
      const io = req.app.get("io");
      if (io) {
        io.emit("catalog_updated", { type: "PRODUCTS_BULK_ASSIGNED", shopId: targetShop.shopId, timestamp: Date.now() });
      }
      return res.status(200).json({
        success: true,
        action,
        shopId: targetShop.shopId,
        shopName: targetShop.name,
        matchedCount: result.matchedCount,
        modifiedCount: result.modifiedCount,
      });
    }

    if (action === "HIDE" || action === "SHOW") {
      const nextActive = action === "SHOW";
      const result = await Product.updateMany(filter, { $set: { isActive: nextActive } });
      const io = req.app.get("io");
      if (io) {
        io.emit("catalog_updated", { type: "PRODUCTS_BULK_VISIBILITY", isActive: nextActive, timestamp: Date.now() });
      }
      return res.status(200).json({
        success: true,
        action,
        isActive: nextActive,
        matchedCount: result.matchedCount,
        modifiedCount: result.modifiedCount,
      });
    }

    return res.status(400).json({ success: false, message: "Unsupported bulk action." });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Bulk update failed." });
  }
});

// DELETE /api/ecommerce/products/:id - Admin delete product
router.delete("/products/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await Product.findOne(buildProductQuery(id));

    if (existing) {
      const allImages = [
        ...(Array.isArray(existing.images) ? existing.images : []),
        existing.imageUrl,
      ].filter((img): img is string => typeof img === "string" && Boolean(img));

      if (allImages.length > 0) {
        deleteCloudinaryAssets(allImages).catch((err) =>
          console.warn("Background asset cleanup warning:", err)
        );
      }
    }

    await Product.findOneAndDelete(buildProductQuery(id));

    const io = req.app.get("io");
    if (io) {
      const event = { action: "DELETE", id, timestamp: Date.now() };
      io.emit("product:change", event);
      io.emit("product:updated", { ...event, action: "DELETED" });
      io.emit("catalog_updated", { type: "PRODUCT_DELETED", ...event });
    }

    return res.status(200).json({ success: true, message: "Product deleted successfully" });
  } catch (error: any) {
    console.error("Error deleting product:", error);
    return res.status(500).json({ error: error.message || "Failed to delete product" });
  }
});

// GET /api/ecommerce/coupons - List active, non-expired coupons for mobile checkout
router.get("/coupons", async (_req: Request, res: Response) => {
  try {
    const now = new Date();
    const coupons = await Coupon.find({
      isActive: true,
      expiresAt: { $gte: now },
    })
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({
      success: true,
      coupons: coupons.map((c: any) => ({
        id: String(c._id),
        code: c.code,
        title: c.title || `${c.code} Offer`,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderValue: c.minOrderValue || 0,
        maxDiscount: c.maxDiscount,
        expiresAt: c.expiresAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to fetch coupons" });
  }
});

// POST /api/ecommerce/coupons/apply - Validate and calculate discount
router.post("/coupons/apply", async (req: Request, res: Response) => {
  try {
    const { code, orderAmount } = req.body;
    if (!code) {
      return res.status(400).json({ error: "Coupon code is required" });
    }

    const coupon = await Coupon.findOne({ code: code.toUpperCase(), isActive: true });
    if (!coupon) {
      return res.status(404).json({ error: "Invalid coupon code" });
    }

    if (new Date() > coupon.expiresAt) {
      return res.status(400).json({ error: "Coupon has expired" });
    }

    if (orderAmount < coupon.minOrderValue) {
      return res.status(400).json({
        error: `Minimum order value for this coupon is ₹${coupon.minOrderValue}`,
      });
    }

    let discount = 0;
    if (coupon.discountType === "PERCENTAGE") {
      discount = Math.round((orderAmount * coupon.discountValue) / 100);
      if (coupon.maxDiscount) {
        discount = Math.min(discount, coupon.maxDiscount);
      }
    } else {
      discount = coupon.discountValue;
    }

    return res.status(200).json({
      valid: true,
      code: coupon.code,
      discountAmount: discount,
      finalAmount: Math.max(0, orderAmount - discount),
      description: coupon.description,
    });
  } catch (error) {
    console.error("Error applying coupon:", error);
    return res.status(500).json({ error: "Failed to apply coupon" });
  }
});

export default router;
