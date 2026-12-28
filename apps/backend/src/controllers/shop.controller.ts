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

const emitShopUpdate = (req: Request, action: string, shopId?: string) => {
  const io = req.app.get("io");
  if (io) {
    const event = { action, shopId, timestamp: Date.now() };
    io.emit("shop:updated", event);
    io.emit("catalog_updated", { type: `SHOP_${action}`, shopId, timestamp: event.timestamp });
  }
};

const normalizePhoneDigits = (val?: string) => String(val || "").replace(/\D/g, "").slice(-10);

const verifyShopAccess = async (req: AuthenticatedRequest, shop: any): Promise<boolean> => {
  if (!req.user) return false;
  if (req.user.role === "ADMIN") return true;
  const targetShopId = String(shop?.shopId || "").trim();
  if (!targetShopId) return false;

  if (
    req.user.role === "SHOP_OWNER" &&
    String(req.user.shopId || "").trim() === targetShopId
  ) {
    return true;
  }

  // Cross-check DB User / Shop ownership in case a phone logged in earlier with a cached token
  const userId = String(req.user.userId || req.user.id || "").trim();
  if (shop?.ownerId && userId && String(shop.ownerId) === userId) {
    return true;
  }

  const cleanUserPhone = normalizePhoneDigits(req.user.phoneNumber);
  const cleanShopPhone = normalizePhoneDigits(shop?.phone);

  if (userId && mongoose.Types.ObjectId.isValid(userId)) {
    const dbUser = await User.findById(userId).select("role shopId phoneNumber").lean<any>().catch(() => null);
    if (
      dbUser &&
      ((dbUser.role === "SHOP_OWNER" && String(dbUser.shopId || "").trim() === targetShopId) ||
        (cleanShopPhone && normalizePhoneDigits(dbUser.phoneNumber) === cleanShopPhone && String(dbUser.shopId || "").trim() === targetShopId))
    ) {
      return true;
    }
  }

  if (cleanUserPhone && cleanShopPhone && cleanUserPhone === cleanShopPhone && String(req.user.shopId || "").trim() === targetShopId) {
    return true;
  }

  return false;
};

const buildShopLookup = (id: string) =>
  mongoose.Types.ObjectId.isValid(id) ? { $or: [{ shopId: id }, { _id: id }] } : { shopId: id };

const buildShopItemLookup = (shopId: string, itemId: string) => ({
  shopId,
  ...(mongoose.Types.ObjectId.isValid(itemId)
    ? { $or: [{ id: itemId }, { _id: itemId }] }
    : { id: itemId }),
});

const isValidCoordinatePair = (coordinates: unknown): coordinates is [number, number] => {
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return false;
  const [lng, lat] = coordinates.map(Number);
  return Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    Math.abs(lng) <= 180 &&
    Math.abs(lat) <= 90 &&
    !(Math.abs(lng) < 0.001 && Math.abs(lat) < 0.001);
};

/**
 * GET /api/shops
 * Get list of shops with optional filters (category, query, isActive)
 */
export const getShops = async (req: Request, res: Response) => {
  try {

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

    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({ success: false, message: "Valid latitude and longitude are required." });
    }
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
    const shopCoordinates = body.location?.coordinates ||
      [body.longitude, body.latitude].map(Number);
    if (!isValidCoordinatePair(shopCoordinates)) {
      return res.status(400).json({ success: false, message: "A verified shop latitude and longitude are required." });
    }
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
      location: { type: "Point", coordinates: shopCoordinates },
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
    emitShopUpdate(req, "CREATED", newShop.shopId);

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

    emitShopUpdate(req, "UPDATED", shop.shopId);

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

    emitShopUpdate(req, "DELETED", shop.shopId);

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

    if (!(await verifyShopAccess(req, shop))) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Please log in using Shop Partner Portal (Shop Login ID & Password) to manage this shop.",
      });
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
        status: { $in: ["PLACED", "PENDING_ADMIN_APPROVAL", "PENDING", "SHOP_ACCEPTED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED"] },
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
    if (!(await verifyShopAccess(req, shop))) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Please log in using Shop Partner Portal (Shop Login ID & Password) to manage this shop.",
      });
    }
    const nextOpen =
      req.body?.isOpen !== undefined ? Boolean(req.body.isOpen) : !(shop.openingHours?.isOpen ?? true);
    shop.openingHours = {
      ...(shop.openingHours || { openTime: "09:00 AM", closeTime: "10:00 PM" }),
      isOpen: nextOpen,
    };
    await shop.save();
    emitShopUpdate(req, "TOGGLE_OPEN", shop.shopId);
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
    const shop = await Shop.findOne(buildShopLookup(id));
    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }
    if (!(await verifyShopAccess(req, shop))) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Please log in using Shop Partner Portal (Shop Login ID & Password) to manage this shop.",
      });
    }

    const body: any = { ...(req.body || {}) };
    delete body._id;
    delete body.__v;

    const generatedId = body.id || `prod_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
    const isFoodShop = shop.vertical === "FOOD" || ["RESTAURANT", "SWEETS_BAKERY"].includes(shop.category);
    const resolvedImg =
      String(body.imageUrl || body.image || "").trim() ||
      (Array.isArray(body.images) && typeof body.images[0] === "string" ? body.images[0].trim() : "") ||
      shop.logoUrl ||
      "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&q=80";
    const resolvedImages =
      Array.isArray(body.images) && body.images.length > 0
        ? body.images.filter((u: any) => typeof u === "string" && u.trim().length > 0)
        : [resolvedImg];
    const rawSpicy = String(body.spicyLevel || body.spiceLevel || body.foodAttributes?.spicyLevel || "MILD").toUpperCase();
    const spicyLevel = ["MILD", "MEDIUM", "SPICY"].includes(rawSpicy) ? rawSpicy : "MILD";
    const numPrice = Number(body.price);
    if (!String(body.name || "").trim() || !Number.isFinite(numPrice) || numPrice <= 0) {
      return res.status(400).json({ success: false, message: "Valid item name and price greater than 0 are required." });
    }

    const product = await Product.create({
      ...body,
      id: generatedId,
      name: String(body.name).trim(),
      price: numPrice,
      shopId: shop.shopId,
      shopName: shop.name,
      sellerName: shop.name,
      originalPrice: Number(body.originalPrice ?? body.mrp ?? numPrice) || numPrice,
      mrp: Number(body.mrp ?? body.originalPrice ?? numPrice) || numPrice,
      imageUrl: resolvedImg,
      images: resolvedImages.length > 0 ? resolvedImages : [resolvedImg],
      description: String(body.description || "").trim() || `${String(body.name).trim()} from ${shop.name}`,
      productType: body.productType || (isFoodShop ? "FOOD" : shop.category === "GROCERY" ? "GROCERY" : "RETAIL"),
      category: body.category || shop.category || "GENERAL",
      categoryName: body.categoryName || shop.name,
      foodAttributes: isFoodShop
        ? {
            isVeg: body.isVeg !== undefined ? Boolean(body.isVeg) : body.foodAttributes?.isVeg !== false,
            spicyLevel,
            prepTimeMins: Number(body.foodAttributes?.prepTimeMins || 20),
          }
        : body.foodAttributes,
      inStock: body.inStock !== undefined ? Boolean(body.inStock) : true,
    });

    const io = req.app.get("io");
    if (io) {
      const event = { action: "CREATE", id: generatedId, shopId: shop.shopId, product, timestamp: Date.now() };
      io.emit("product:change", event);
      io.emit("product:updated", { ...event, action: "CREATED" });
      io.emit("catalog_updated", { type: "PRODUCT_CREATED", ...event });
    }

    return res.status(201).json({
      success: true,
      message: "Item added to catalog successfully.",
      product,
    });
  } catch (error: any) {
    console.error("addShopItem error:", error);
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to add item to shop",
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
    const shop = await Shop.findOne(buildShopLookup(id));
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found" });
    if (!(await verifyShopAccess(req, shop))) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Please log in using Shop Partner Portal (Shop Login ID & Password) to manage this shop.",
      });
    }

    const updates: any = { ...(req.body || {}) };
    delete updates._id;
    delete updates.__v;
    if (req.body?.isVeg !== undefined) {
      updates["foodAttributes.isVeg"] = Boolean(req.body.isVeg);
      delete updates.isVeg;
    }
    const nextImg = String(updates.imageUrl || updates.image || "").trim();
    if (nextImg) {
      updates.imageUrl = nextImg;
      if (!Array.isArray(updates.images) || updates.images.length === 0) {
        updates.images = [nextImg];
      }
      delete updates.image;
    }

    const product = await Product.findOneAndUpdate(
      buildShopItemLookup(shop.shopId, itemId),
      { $set: updates },
      { new: true }
    );
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found in this shop." });
    }

    const io = req.app.get("io");
    if (io) {
      const event = { action: "UPDATE", id: product.id || itemId, shopId: shop.shopId, product, timestamp: Date.now() };
      io.emit("product:change", event);
      io.emit("product:updated", { ...event, action: "UPDATED" });
      io.emit("catalog_updated", { type: "PRODUCT_UPDATED", ...event });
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
    const shop = await Shop.findOne(buildShopLookup(id));
    if (!shop) return res.status(404).json({ success: false, message: "Shop not found" });
    if (!(await verifyShopAccess(req, shop))) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Please log in using Shop Partner Portal (Shop Login ID & Password) to manage this shop.",
      });
    }

    const product = await Product.findOneAndDelete(buildShopItemLookup(shop.shopId, itemId));
    if (!product) return res.status(404).json({ success: false, message: "Product not found." });

    const io = req.app.get("io");
    if (io) {
      const event = { action: "DELETE", id: product.id || itemId, shopId: shop.shopId, timestamp: Date.now() };
      io.emit("product:change", event);
      io.emit("product:updated", { ...event, action: "DELETED" });
      io.emit("catalog_updated", { type: "PRODUCT_DELETED", ...event });
    }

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
    const shop = await Shop.findOne(buildShopLookup(id)).select("-ownerPasswordHash");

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
    const shopCoordinates = body.location?.coordinates;
    if (!isValidCoordinatePair(shopCoordinates)) {
      return res.status(400).json({ success: false, message: "A verified shop latitude and longitude are required." });
    }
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
      logoUrl: body.logoUrl || body.shopLogo || "",
      shopLogo: body.shopLogo || body.logoUrl || "",
      coverImageUrl: body.coverImageUrl || body.shopBanner || "",
      shopBanner: body.shopBanner || body.coverImageUrl || "",
      phone: body.phone,
      email: body.email || "",
      address: {
        street: body.address?.street || body.street || body.fullAddress || "",
        landmark: body.address?.landmark || body.landmark || "",
        city: body.address?.city || body.city || "",
        state: body.address?.state || body.state || "",
        pincode: body.address?.pincode || body.pincode || "",
      },
      location: { type: "Point", coordinates: shopCoordinates },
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
      rating: 0,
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

    const cleanPhone = normalizePhoneDigits(shop.phone);
    if (cleanPhone) {
      await User.updateMany(
        {
          role: { $ne: "ADMIN" },
          $or: [{ shopId: shop.shopId }, { phoneNumber: `+91${cleanPhone}` }, { phoneNumber: cleanPhone }],
        },
        { $set: { role: "SHOP_OWNER", shopId: shop.shopId } }
      ).catch(() => {});
    }

    emitShopUpdate(req, "APPROVED", shop.shopId);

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

    emitShopUpdate(req, "REJECTED", shop.shopId);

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
