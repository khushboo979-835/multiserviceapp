import { Request, Response } from "express";
import mongoose from "mongoose";
import Shop, { IShop, ShopVerticalType } from "../models/Shop";
import Product from "../models/Product";
import Order from "../models/Order";
import { User } from "../models/User";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import { generateTemporaryPassword, hashPasswordSalted } from "../utils/password";

const resolveShopVertical = (vertical?: string, category?: string): ShopVerticalType => {
  const v = String(vertical || "").trim().toUpperCase();
  if (v === "FOOD" || v === "GROCERY" || v === "STORE") return v;
  const c = String(category || "").trim().toUpperCase();
  if (c === "RESTAURANT" || c === "SWEETS_BAKERY" || c === "FOOD") return "FOOD";
  if (c === "GROCERY") return "GROCERY";
  return "STORE";
};

const isShopAuthorized = (req: AuthenticatedRequest, shopId: string): boolean => {
  if (req.user?.role === "ADMIN") return true;
  if (req.user?.role === "SHOP_OWNER" && req.user?.shopId === shopId) return true;
  return false;
};

// Default seed shops if database has zero shops yet
const INITIAL_SHOPS = [
  {
    shopId: "shop_bihar_sweets_101",
    name: "Patna Special Sweets & Chaat",
    legalName: "Patna Special Sweets Private Limited",
    category: "SWEETS_BAKERY",
    subCategories: ["Sweets", "Snacks", "Bakery", "Chaat"],
    description: "Famous authentic Bihari sweets, hot Khaja, Gulab Jamun, Samosa and fresh daily bakery.",
    logoUrl: "https://images.unsplash.com/photo-1541832676-9b763b0239ab?w=400&q=80",
    coverImageUrl: "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1000&q=80",
    phone: "+91 95078 60048",
    email: "sweets@inishacityservice.com",
    address: {
      street: "Main Market, Kidwaipuri",
      landmark: "Near Boring Road Crossing",
      city: "Patna",
      state: "Bihar",
      pincode: "800001",
    },
    location: {
      type: "Point",
      coordinates: [85.1376, 25.5941],
    },
    openingHours: {
      openTime: "08:00 AM",
      closeTime: "10:30 PM",
      isOpen: true,
      daysOpen: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    deliverySettings: {
      deliveryModel: "INISHA_DELIVERY",
      radiusKm: 12,
      minOrderAmount: 99,
      baseDeliveryFee: 25,
      freeDeliveryThreshold: 399,
      estimatedPrepMins: 15,
    },
    commissionRate: 8,
    rating: 4.9,
    ratingsCount: 240,
    ownerName: "Partner Merchant",
    fssaiLicenseNumber: "10423001000842",
    gstNumber: "10AAECP9824Q1ZP",
    isApproved: true,
    kycStatus: "APPROVED",
    isVerified: true,
    isActive: true,
    featured: true,
  },
  {
    shopId: "shop_royal_biryani_102",
    name: "Royal Darbar Restaurant & Biryani",
    legalName: "Royal Darbar Foods & Hospitality",
    category: "RESTAURANT",
    subCategories: ["Biryani", "North Indian", "Mughlai", "Rolls"],
    description: "Authentic Dum Biryani, Paneer Tikka, Tandoori delicacies and rapid doorstep delivery.",
    logoUrl: "https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=400&q=80",
    coverImageUrl: "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=1000&q=80",
    phone: "+91 73520 82614",
    email: "royaldarbar@inishacityservice.com",
    address: {
      street: "Kankarbagh Main Road",
      landmark: "Opposite Domino's Pizza",
      city: "Patna",
      state: "Bihar",
      pincode: "800020",
    },
    location: {
      type: "Point",
      coordinates: [85.1585, 25.6022],
    },
    openingHours: {
      openTime: "11:00 AM",
      closeTime: "11:00 PM",
      isOpen: true,
      daysOpen: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    deliverySettings: {
      deliveryModel: "HYBRID",
      radiusKm: 15,
      minOrderAmount: 149,
      baseDeliveryFee: 30,
      freeDeliveryThreshold: 499,
      estimatedPrepMins: 25,
    },
    commissionRate: 10,
    rating: 4.8,
    ratingsCount: 412,
    ownerName: "Md. Farhan Akhtar",
    fssaiLicenseNumber: "10422003001190",
    gstNumber: "10AABCR7712M1Z5",
    isApproved: true,
    kycStatus: "APPROVED",
    isVerified: true,
    isActive: true,
    featured: true,
  },
  {
    shopId: "shop_apna_grocery_103",
    name: "Apna Super Mart & Fresh Grocery",
    legalName: "Apna Retail Supermart LLP",
    category: "GROCERY",
    subCategories: ["Atta & Dal", "Oils & Ghee", "Spices", "Snacks", "Dairy"],
    description: "Daily fresh kitchen essentials, premium spices, dairy, packaged foods delivered in 20 minutes.",
    logoUrl: "https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&q=80",
    coverImageUrl: "https://images.unsplash.com/photo-1604719312566-8912e9227c6a?w=1000&q=80",
    phone: "+91 95078 60048",
    email: "apnagrocery@inishacityservice.com",
    address: {
      street: "Bailey Road, Saguna More",
      landmark: "Near Indian Oil Petrol Pump",
      city: "Danapur",
      state: "Bihar",
      pincode: "801503",
    },
    location: {
      type: "Point",
      coordinates: [85.0432, 25.6174],
    },
    openingHours: {
      openTime: "07:30 AM",
      closeTime: "10:30 PM",
      isOpen: true,
      daysOpen: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    deliverySettings: {
      deliveryModel: "INISHA_DELIVERY",
      radiusKm: 10,
      minOrderAmount: 99,
      baseDeliveryFee: 20,
      freeDeliveryThreshold: 299,
      estimatedPrepMins: 15,
    },
    commissionRate: 6,
    rating: 4.8,
    ratingsCount: 180,
    ownerName: "Anil Kumar Gupta",
    fssaiLicenseNumber: "10424002000543",
    gstNumber: "10AAQCA4419E1ZN",
    isApproved: true,
    kycStatus: "APPROVED",
    isVerified: true,
    isActive: true,
    featured: true,
  },
  {
    shopId: "shop_chhotu_mobile_104",
    name: "Chhotu Mobile & Electronics Hub",
    legalName: "Chhotu Mobile / Inisha App Online Service",
    category: "MOBILE_ELECTRONICS",
    subCategories: ["Smartphones", "Chargers & Cables", "Audio & Neckbands", "Tempered Glass & Covers"],
    description: "Original branded smartphones, high-speed SuperVOOC chargers, Bluetooth neckbands, display repair parts and verified warranty.",
    logoUrl: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=400&q=80",
    coverImageUrl: "https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=1000&q=80",
    phone: "+91 73520 82614",
    email: "chhotumobile@inishacityservice.com",
    address: {
      street: "Upper Road, Suruchi Complex",
      landmark: "Near ICICI Bank",
      city: "Sultanganj",
      state: "Bihar",
      pincode: "813213",
    },
    location: {
      type: "Point",
      coordinates: [86.7386, 25.2425],
    },
    openingHours: {
      openTime: "09:00 AM",
      closeTime: "09:00 PM",
      isOpen: true,
      daysOpen: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    },
    deliverySettings: {
      deliveryModel: "HYBRID",
      radiusKm: 20,
      minOrderAmount: 99,
      baseDeliveryFee: 30,
      freeDeliveryThreshold: 499,
      estimatedPrepMins: 20,
    },
    commissionRate: 5,
    rating: 5.0,
    ratingsCount: 520,
    ownerName: "Md. Chhotu",
    gstNumber: "10BZXPM9910D1ZZ",
    isApproved: true,
    kycStatus: "APPROVED",
    isVerified: true,
    isActive: true,
    featured: true,
  },
];

/**
 * Seed helper to guarantee initial real shops exist
 */
const ensureShopsSeeded = async () => {
  if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") return;
  const dbName = mongoose.connection?.db?.databaseName || "";
  if (["multiserviceapp", "test", "production"].includes(dbName)) return;
  try {
    const count = await Shop.countDocuments();
    if (count === 0) {
      await Shop.insertMany(INITIAL_SHOPS);
    }
  } catch (err: any) {
    console.warn("Shop seed check notice:", err.message);
  }
};

/**
 * GET /api/shops
 * Get list of shops with optional filters (category, query, isActive)
 */
export const getShops = async (req: Request, res: Response) => {
  try {
    await ensureShopsSeeded();

    const { category, vertical, search, activeOnly = "true", kycStatus } = req.query;
    const filter: any = {};

    if (activeOnly === "true") {
      filter.isActive = true;
      filter.isApproved = true;
      filter.isBlocked = { $ne: true };
      filter.kycStatus = "APPROVED";
    }

    if (vertical && vertical !== "ALL") {
      const vUpper = String(vertical).trim().toUpperCase();
      if (vUpper === "FOOD") {
        filter.$or = [{ vertical: "FOOD" }, { category: { $in: ["RESTAURANT", "SWEETS_BAKERY"] } }];
      } else if (vUpper === "GROCERY") {
        filter.$or = [{ vertical: "GROCERY" }, { category: "GROCERY" }];
      } else if (vUpper === "STORE") {
        filter.$or = [
          { vertical: "STORE" },
          { category: { $in: ["MOBILE_ELECTRONICS", "BEAUTY_WELLNESS", "GENERAL"] } },
        ];
      }
    }

    if (kycStatus && kycStatus !== "ALL") {
      filter.kycStatus = String(kycStatus).toUpperCase();
    }

    if (category && category !== "ALL") {
      const catStr = String(category).trim();
      const catRegex = new RegExp(catStr, "i");
      if (/food|restaurant|biryani|dining|sweets/i.test(catStr)) {
        filter.$or = [
          { category: "RESTAURANT" },
          { category: "SWEETS_BAKERY" },
          { category: catRegex },
          { subCategories: catRegex },
        ];
      } else if (/grocery|mart|vegetable|daily/i.test(catStr)) {
        filter.$or = [
          { category: "GROCERY" },
          { category: catRegex },
          { subCategories: catRegex },
        ];
      } else {
        filter.$or = [
          { category: catStr.toUpperCase() },
          { category: catRegex },
          { subCategories: catRegex },
        ];
      }
    }

    if (search) {
      const regex = new RegExp(String(search), "i");
      filter.$or = [
        { name: regex },
        { description: regex },
        { subCategories: regex },
        { "address.city": regex },
        { ownerName: regex },
        { fssaiLicenseNumber: regex },
        { gstNumber: regex },
      ];
    }

    const shops = await Shop.find(filter)
      .select("-ownerPasswordHash")
      .sort({ featured: -1, rating: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: shops.length,
      shops,
    });
  } catch (error: any) {
    console.error("getShops error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve shops",
      error: error?.message,
    });
  }
};

/**
 * GET /api/shops/nearby
 * Geospatial lookup: Find shops within radiusKm from [lng, lat]
 */
export const getNearbyShops = async (req: Request, res: Response) => {
  try {
    await ensureShopsSeeded();

    const lat = parseFloat(req.query.lat as string) || 25.5941;
    const lng = parseFloat(req.query.lng as string) || 85.1376;
    const maxDistanceKm = parseFloat(req.query.radius as string) || 25; // 25 km search radius default
    const category = req.query.category as string;

    const query: any = {
      isActive: true,
      location: {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [lng, lat],
          },
          $maxDistance: maxDistanceKm * 1000, // convert km to meters
        },
      },
    };

    if (category && category !== "ALL") {
      query.category = category.toUpperCase();
    }

    let shops: any[] = [];
    try {
      shops = await Shop.find(query).select("-ownerPasswordHash");
    } catch {
      const fallbackFilter: any = { isActive: true, isBlocked: { $ne: true } };
      if (category && category !== "ALL") fallbackFilter.category = category.toUpperCase();
      shops = await Shop.find(fallbackFilter).select("-ownerPasswordHash").limit(20);
    }

    return res.status(200).json({
      success: true,
      userLocation: { lat, lng },
      radiusKm: maxDistanceKm,
      count: shops.length,
      shops,
    });
  } catch (error: any) {
    console.error("getNearbyShops error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch nearby shops",
      error: error?.message,
    });
  }
};

/**
 * GET /api/shops/:id
 * Get single shop details + its active product catalog
 */
export const getShopById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const queryConditions: any[] = [{ shopId: id }];
    if (id && mongoose.Types.ObjectId.isValid(id)) {
      queryConditions.push({ _id: id });
    }
    const shop = await Shop.findOne({ $or: queryConditions }).select("-ownerPasswordHash");

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "Shop not found.",
      });
    }

    // Fetch products belonging to this shop
    const products = await Product.find({
      $or: [
        { shopId: shop.shopId },
        { sellerName: shop.name },
      ],
      inStock: true,
      price: { $gt: 0 },
    }).sort({ rating: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      shop,
      products,
    });
  } catch (error: any) {
    console.error("getShopById error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch shop details",
      error: error?.message,
    });
  }
};

/**
 * POST /api/shops
 * Onboard / create new shop (Admin or Registered Merchant)
 */
export const createShop = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = req.body;
    const generatedId =
      body.shopId || `shop_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
    const resolvedVertical = resolveShopVertical(body.vertical, body.category);
    const cleanPhone = String(body.phone || "").replace(/\D/g, "").slice(-10);
    const formattedPhone = cleanPhone.length === 10 ? `+91${cleanPhone}` : body.phone || "";
    const ownerLoginId =
      String(body.ownerLoginId || "").trim() ||
      `SHP-${cleanPhone ? cleanPhone.slice(-4) : generatedId.slice(-4).toUpperCase()}`;
    const rawTempPassword =
      String(body.ownerPassword || body.password || "").trim() || generateTemporaryPassword(8);
    const saltedHash = hashPasswordSalted(rawTempPassword);

    const newShop = await Shop.create({
      ...body,
      shopId: generatedId,
      vertical: resolvedVertical,
      phone: formattedPhone || body.phone,
      ownerLoginId,
      ownerPasswordHash: saltedHash,
      mustChangePassword: true,
      isBlocked: false,
      ownerId: req.user?.id || body.ownerId || "",
      location: body.location?.coordinates
        ? { type: "Point", coordinates: body.location.coordinates }
        : { type: "Point", coordinates: [85.1376, 25.5941] },
      isApproved: body.isApproved !== undefined ? body.isApproved : true,
      kycStatus: body.kycStatus || "APPROVED",
      isActive: body.isActive !== undefined ? body.isActive : true,
      isVerified: body.isVerified !== undefined ? body.isVerified : true,
    });

    if (formattedPhone) {
      await User.findOneAndUpdate(
        {
          $or: [
            { shopId: generatedId },
            { phoneNumber: formattedPhone },
          ],
        },
        {
          $set: {
            phoneNumber: formattedPhone,
            role: "SHOP_OWNER",
            shopId: generatedId,
            loginId: ownerLoginId,
            passwordHash: saltedHash,
            mustChangePassword: true,
            isBlocked: false,
            isVerified: true,
            name: body.ownerName || `${newShop.name} Owner`,
          },
        },
        { upsert: true, new: true }
      ).catch(() => {});
    }

    const sanitized = newShop.toObject();
    delete (sanitized as any).ownerPasswordHash;

    return res.status(201).json({
      success: true,
      message: "Shop registered cleanly with owner credentials.",
      shop: sanitized,
      credentials: {
        loginId: ownerLoginId,
        phone: formattedPhone,
        temporaryPassword: rawTempPassword,
        mustChangePassword: true,
      },
    });
  } catch (error: any) {
    console.error("createShop error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to create shop",
      error: error?.message,
    });
  }
};

/**
 * PUT /api/shops/:id
 * Update shop details, opening status, delivery rules
 */
export const updateShop = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    const shop = await Shop.findOneAndUpdate(
      { $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }] },
      { $set: updates },
      { new: true }
    );

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "Shop not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Shop updated successfully.",
      shop,
    });
  } catch (error: any) {
    console.error("updateShop error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update shop",
      error: error?.message,
    });
  }
};

/**
 * DELETE /api/shops/:id
 * Delete a shop and clean up its items (Admin Only)
 */
export const deleteShop = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const filter = isObjectId ? { $or: [{ shopId: id }, { _id: id }] } : { shopId: id };

    const shop = await Shop.findOneAndDelete(filter);

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "Shop not found",
      });
    }

    try {
      await Product.deleteMany({ shopId: shop.shopId });
    } catch (prodErr: any) {
      console.warn("Notice: product cleanup on shop deletion:", prodErr.message);
    }

    return res.status(200).json({
      success: true,
      message: `Shop "${shop.name}" deleted successfully.`,
      shopId: shop.shopId,
    });
  } catch (error: any) {
    console.error("deleteShop error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete shop",
      error: error?.message,
    });
  }
};

/**
 * GET /api/shops/:id/dashboard
 * Merchant dashboard analytics: today revenue, active orders count, total catalog items
 */
export const getShopDashboardStats = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    }).select("-ownerPasswordHash");

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "Shop not found",
      });
    }

    if (!isShopAuthorized(req, shop.shopId)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized shop access." });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [todayOrders, pendingOrders, totalProducts] = await Promise.all([
      Order.find({
        shopId: shop.shopId,
        createdAt: { $gte: startOfToday },
      }),
      Order.countDocuments({
        shopId: shop.shopId,
        status: { $in: ["PLACED", "PENDING", "SHOP_ACCEPTED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED"] },
      }),
      Product.countDocuments({
        $or: [{ shopId: shop.shopId }, { sellerName: shop.name }],
      }),
    ]);

    const todaySales = todayOrders
      .filter((o) => o.status !== "CANCELLED")
      .reduce((sum, o) => sum + (o.pricing?.total || 0), 0);

    return res.status(200).json({
      success: true,
      shop: {
        id: shop.shopId,
        shopId: shop.shopId,
        name: shop.name,
        vertical: shop.vertical || resolveShopVertical(undefined, shop.category),
        category: shop.category,
        isOpen: shop.openingHours?.isOpen ?? true,
      },
      stats: {
        todayOrdersCount: todayOrders.length,
        todaySales,
        pendingOrdersCount: pendingOrders,
        totalProductsCount: totalProducts,
      },
    });
  } catch (error: any) {
    console.error("getShopDashboardStats error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch merchant stats",
      error: error?.message,
    });
  }
};

/**
 * PUT /api/shops/:id/toggle-open
 * Shop owner toggles Open / Closed state
 */
export const toggleShopOpen = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }
    if (!isShopAuthorized(req, shop.shopId)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized." });
    }
    const nextOpen =
      req.body?.isOpen !== undefined ? Boolean(req.body.isOpen) : !(shop.openingHours?.isOpen ?? true);
    shop.openingHours = {
      ...(shop.openingHours || { openTime: "09:00 AM", closeTime: "10:00 PM" }),
      isOpen: nextOpen,
    };
    await shop.save();
    return res.status(200).json({ success: true, isOpen: nextOpen, shop });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to toggle shop open status" });
  }
};

/**
 * POST /api/shops/:id/items
 * Merchant adds a product or food dish to their shop
 */
export const addShopItem = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }
    if (!isShopAuthorized(req, shop.shopId)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized to modify this shop's catalog." });
    }

    const body = req.body;
    const generatedId = body.id || `prod_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
    const isFoodShop = shop.vertical === "FOOD" || ["RESTAURANT", "SWEETS_BAKERY"].includes(shop.category);

    const product = await Product.create({
      ...body,
      id: generatedId,
      shopId: shop.shopId,
      shopName: shop.name,
      sellerName: shop.name,
      originalPrice: Number(body.originalPrice ?? body.mrp ?? body.price ?? 0),
      imageUrl:
        body.imageUrl ||
        body.image ||
        (Array.isArray(body.images) ? body.images[0] : undefined) ||
        shop.logoUrl ||
        "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&q=80",
      description: body.description || `${body.name || "Item"} from ${shop.name}`,
      productType: body.productType || (isFoodShop ? "FOOD" : shop.category === "GROCERY" ? "GROCERY" : "RETAIL"),
      category: body.category || shop.category,
      categoryName: body.categoryName || shop.name,
      foodAttributes: isFoodShop
        ? {
            isVeg: body.isVeg !== undefined ? Boolean(body.isVeg) : body.foodAttributes?.isVeg !== false,
            spiceLevel: body.spiceLevel || body.foodAttributes?.spiceLevel || "Medium",
          }
        : body.foodAttributes,
      inStock: body.inStock !== undefined ? Boolean(body.inStock) : true,
    });

    return res.status(201).json({
      success: true,
      message: "Item added to catalog successfully.",
      product,
    });
  } catch (error: any) {
    console.error("addShopItem error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to add item to shop",
      error: error?.message,
    });
  }
};

/**
 * PUT /api/shops/:id/items/:itemId
 * Shop owner or Admin updates price, photo, stock availability, veg/non-veg
 */
export const updateShopItem = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, itemId } = req.params;
    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found" });
    if (!isShopAuthorized(req, shop.shopId)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized." });
    }

    const updates: any = { ...req.body };
    if (req.body?.isVeg !== undefined) {
      updates["foodAttributes.isVeg"] = Boolean(req.body.isVeg);
      delete updates.isVeg;
    }

    const product = await Product.findOneAndUpdate(
      {
        shopId: shop.shopId,
        $or: [{ id: itemId }, { _id: itemId.match(/^[0-9a-fA-F]{24}$/) ? itemId : undefined }],
      },
      { $set: updates },
      { new: true }
    );
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found in this shop." });
    }
    return res.status(200).json({ success: true, product });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update shop item" });
  }
};

/**
 * DELETE /api/shops/:id/items/:itemId
 */
export const deleteShopItem = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, itemId } = req.params;
    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found" });
    if (!isShopAuthorized(req, shop.shopId)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized." });
    }

    const product = await Product.findOneAndDelete({
      shopId: shop.shopId,
      $or: [{ id: itemId }, { _id: itemId.match(/^[0-9a-fA-F]{24}$/) ? itemId : undefined }],
    });
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });
    return res.status(200).json({ success: true, message: "Item deleted cleanly." });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to delete shop item" });
  }
};

/**
 * GET /api/shops/:id/products
 * Get all active products / menu items for this shop (?includeOutOfStock=true for shop dashboard)
 */
export const getShopProducts = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const includeAll = req.query.includeOutOfStock === "true";
    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    }).select("-ownerPasswordHash");

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "Shop not found",
      });
    }

    const prodFilter: any = {
      $or: [{ shopId: shop.shopId }, { sellerName: shop.name }],
    };
    if (!includeAll) {
      prodFilter.inStock = true;
    }

    const products = await Product.find(prodFilter).sort({ rating: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      shop: {
        shopId: shop.shopId,
        name: shop.name,
        category: shop.category,
        rating: shop.rating,
        ratingsCount: shop.ratingsCount,
        openingHours: shop.openingHours,
        deliverySettings: shop.deliverySettings,
        address: shop.address,
        logoUrl: shop.logoUrl || shop.shopLogo,
        coverImageUrl: shop.coverImageUrl || shop.shopBanner,
      },
      count: products.length,
      products,
    });
  } catch (error: any) {
    console.error("getShopProducts error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch shop products",
      error: error?.message,
    });
  }
};

/**
 * POST /api/shops/register
 * Partner / merchant onboard application with full KYC
 */
export const registerPartnerShop = async (req: Request, res: Response) => {
  try {
    const body = req.body;
    const shopName = body.name || body.shopName;
    if (!shopName || !body.phone) {
      return res.status(400).json({
        success: false,
        message: "Shop name and phone number are required.",
      });
    }

    const category = (body.category || "GENERAL").toUpperCase();
    if (
      ["RESTAURANT", "GROCERY", "SWEETS_BAKERY"].includes(category) &&
      !body.fssaiLicenseNumber &&
      !body.fssaiNumber
    ) {
      return res.status(400).json({
        success: false,
        message: "FSSAI License number is mandatory for Food, Grocery & Sweets partners.",
      });
    }

    const generatedId =
      body.shopId || `shop_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;

    const newShop = await Shop.create({
      shopId: generatedId,
      name: shopName,
      shopName: shopName,
      ownerName: body.ownerName || "",
      legalName: body.legalName || shopName,
      category,
      subCategories: body.subCategories || [category.replace("_", " ")],
      description: body.description || "",
      logoUrl:
        body.logoUrl ||
        body.shopLogo ||
        "https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&q=80",
      shopLogo:
        body.shopLogo ||
        body.logoUrl ||
        "https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&q=80",
      coverImageUrl:
        body.coverImageUrl ||
        body.shopBanner ||
        "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1000&q=80",
      shopBanner:
        body.shopBanner ||
        body.coverImageUrl ||
        "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=1000&q=80",
      phone: body.phone,
      email: body.email || "",
      address: {
        street: body.address?.street || body.street || body.fullAddress || "Main Market",
        landmark: body.address?.landmark || body.landmark || "",
        city: body.address?.city || body.city || "Patna",
        state: body.address?.state || body.state || "Bihar",
        pincode: body.address?.pincode || body.pincode || "800001",
      },
      location: body.location?.coordinates
        ? { type: "Point", coordinates: body.location.coordinates }
        : { type: "Point", coordinates: [body.longitude || 85.1376, body.latitude || 25.5941] },
      openingHours: body.openingHours || {
        openTime: "08:00 AM",
        closeTime: "10:00 PM",
        isOpen: true,
        daysOpen: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      },
      deliverySettings: body.deliverySettings || {
        deliveryModel: body.deliveryModel || "INISHA_DELIVERY",
        radiusKm: 10,
        minOrderAmount: 99,
        baseDeliveryFee: 25,
        freeDeliveryThreshold: 499,
        estimatedPrepMins: parseInt(body.prepTime, 10) || 20,
      },
      gstNumber: body.gstNumber || body.gstin || "",
      gstin: body.gstNumber || body.gstin || "",
      fssaiLicenseNumber: body.fssaiLicenseNumber || body.fssaiNumber || "",
      fssaiNumber: body.fssaiLicenseNumber || body.fssaiNumber || "",
      panNumber: body.panNumber || "",
      aadhaarNumber: body.aadhaarNumber || "",
      bankAccountNumber: body.bankAccountNumber || "",
      ifscCode: body.ifscCode || "",
      licenseDocumentUrl: body.licenseDocumentUrl || "",
      isApproved: false, // Under admin review
      kycStatus: "PENDING",
      isVerified: false,
      isActive: true,
      rating: 4.8,
      ratingsCount: 0,
    });

    return res.status(201).json({
      success: true,
      message: "Shop registration submitted successfully. Your KYC is under review by Inisha Admin.",
      shop: newShop,
    });
  } catch (error: any) {
    console.error("registerPartnerShop error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to submit shop registration",
      error: error?.message,
    });
  }
};

/**
 * PUT /api/shops/:id/approve
 * Admin approves a shop and activates its listing
 */
export const approveShop = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const shop = await Shop.findOneAndUpdate(
      { $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }] },
      {
        $set: {
          isApproved: true,
          kycStatus: "APPROVED",
          isActive: true,
          isVerified: true,
          rejectionReason: "",
          approvedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }

    return res.status(200).json({
      success: true,
      message: `Shop "${shop.name}" has been approved and KYC verified!`,
      shop,
    });
  } catch (error: any) {
    console.error("approveShop error:", error);
    return res.status(500).json({ success: false, message: error?.message });
  }
};

/**
 * PUT /api/shops/:id/reject
 * Admin rejects shop application with reason
 */
export const rejectShop = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { reason = "KYC documents could not be verified" } = req.body;

    const shop = await Shop.findOneAndUpdate(
      { $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }] },
      {
        $set: {
          isApproved: false,
          kycStatus: "REJECTED",
          isActive: false,
          rejectionReason: reason,
        },
      },
      { new: true }
    );

    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }

    return res.status(200).json({
      success: true,
      message: `Shop "${shop.name}" application rejected.`,
      shop,
    });
  } catch (error: any) {
    console.error("rejectShop error:", error);
    return res.status(500).json({ success: false, message: error?.message });
  }
};
