import { Router, Request, Response } from "express";
import mongoose from "mongoose";
import { CategoryModel } from "../models/Category";
import { Service } from "../models/Service";
import Shop from "../models/Shop";
import Product from "../models/Product";
import { MobileRepair } from "../models/MobileRepair";
import {
  compactImageExpr,
  compactImagesArrayExpr,
  compactSubcategoriesExpr,
  getPublicBaseUrl,
} from "../utils/inlineMediaProxy";

const router = Router();

const LIVE_SHOP_FILTER = {
  isActive: true,
  isApproved: true,
  isBlocked: { $ne: true },
  kycStatus: "APPROVED",
};

/**
 * GET /api/catalog/categories
 * Active categories directly from CategoryModel (single source of truth with Admin).
 */
router.get("/categories", async (req: Request, res: Response) => {
  try {
    const baseUrl = getPublicBaseUrl(req);
    const categories = await CategoryModel.aggregate([
      { $match: { isActive: { $ne: false } } },
      { $sort: { orderIndex: 1, name: 1 } },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "categories"),
          subcategories: compactSubcategoriesExpr(baseUrl),
        },
      },
    ]);

    const result = categories.map((c: any) => ({
      id: c.categoryId || c._id?.toString(),
      name: c.name?.toLowerCase() === "salon" ? "Beauty Parlour" : c.name,
      slug: c.slug,
      description: c.description || "",
      imageUrl: c.imageUrl || "",
      basePrice: Number(c.basePrice || c.subcategories?.[0]?.basePrice || 0),
      subcategories: Array.isArray(c.subcategories) ? c.subcategories : [],
      isActive: c.isActive !== false,
    }));

    return res.status(200).json({
      success: true,
      count: result.length,
      categories: result,
    });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load live categories.",
    });
  }
});

/**
 * GET /api/catalog/services
 * Active Sub-Services directly from MongoDB Service model (Admin Services/Sub-Services single source of truth).
 */
router.get("/services", async (req: Request, res: Response) => {
  try {
    const baseUrl = getPublicBaseUrl(req);
    const categoryFilter = String(req.query.category || "").trim();

    const inactiveCategories = await CategoryModel.find({ isActive: false })
      .select("name slug")
      .lean<any[]>();
    const inactiveCategoryNames = new Set(
      inactiveCategories.flatMap((c) => [
        String(c.name || "").trim().toLowerCase(),
        String(c.slug || "").trim().toLowerCase(),
      ]).filter(Boolean)
    );

    const match: Record<string, any> = { isActive: { $ne: false } };
    if (categoryFilter) {
      match.category = { $regex: categoryFilter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    }

    const docs = await Service.aggregate([
      { $match: match },
      { $sort: { category: 1, subCategory: 1, price: 1 } },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "services"),
        },
      },
      { $project: { mediaUrls: 0, __v: 0 } },
    ]);

    const services = docs
      .filter((s: any) => !inactiveCategoryNames.has(String(s.category || "").trim().toLowerCase()))
      .map((s: any) => ({
        _id: s._id?.toString(),
        id: s.serviceId || s._id?.toString(),
        serviceId: s.serviceId || s._id?.toString(),
        serviceName: s.serviceName || s.title || "Service",
        title: s.title || s.serviceName || "Service",
        category: s.category || "General",
        subCategory: s.subCategory || "Standard",
        description: s.description || "",
        price: Number(s.price) || 0,
        discountedPrice: Number(s.discountedPrice) || 0,
        duration: s.duration || "30 min",
        imageUrl: s.imageUrl || "",
        isActive: s.isActive !== false,
        rating: Number(s.rating) || 0,
        reviewCount: Number(s.reviewCount) || 0,
        brands: Array.isArray(s.brands) ? s.brands : undefined,
      }));

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load live services.",
    });
  }
});

/**
 * GET /api/catalog/shops
 * Active, approved, non-blocked, KYC-verified shops only.
 */
router.get("/shops", async (req: Request, res: Response) => {
  try {
    const { category, vertical, search } = req.query;
    const filter: any = { ...LIVE_SHOP_FILTER };

    const andConditions: any[] = [];
    if (vertical && vertical !== "ALL") {
      const vUpper = String(vertical).trim().toUpperCase();
      if (vUpper === "FOOD") {
        andConditions.push({ $or: [{ vertical: "FOOD" }, { category: { $in: ["RESTAURANT", "SWEETS_BAKERY"] } }] });
      } else if (vUpper === "GROCERY") {
        andConditions.push({ $or: [{ vertical: "GROCERY" }, { category: "GROCERY" }] });
      } else if (vUpper === "STORE") {
        andConditions.push({
          $or: [{ vertical: "STORE" }, { category: { $in: ["MOBILE_ELECTRONICS", "BEAUTY_WELLNESS", "GENERAL"] } }],
        });
      }
    }

    if (category && category !== "ALL") {
      const catStr = String(category).trim();
      const catRegex = new RegExp(catStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      if (/food|restaurant|biryani|dining|sweets/i.test(catStr)) {
        andConditions.push({
          $or: [{ category: "RESTAURANT" }, { category: "SWEETS_BAKERY" }, { category: catRegex }, { subCategories: catRegex }],
        });
      } else if (/grocery|mart|vegetable|daily/i.test(catStr)) {
        andConditions.push({ $or: [{ category: "GROCERY" }, { category: catRegex }, { subCategories: catRegex }] });
      } else {
        andConditions.push({ $or: [{ category: catStr.toUpperCase() }, { category: catRegex }, { subCategories: catRegex }] });
      }
    }

    if (search) {
      const regex = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      andConditions.push({
        $or: [
          { name: regex },
          { description: regex },
          { subCategories: regex },
          { "address.city": regex },
        ],
      });
    }

    if (andConditions.length > 0) {
      filter.$and = andConditions;
    }

    const shops = await Shop.find(filter)
      .select("-ownerPasswordHash")
      .sort({ featured: -1, rating: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: shops.length,
      shops,
    });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load live shops.",
    });
  }
});

/**
 * GET /api/catalog/shops/:id/products
 * Products for an active & approved shop only (only isActive !== false and inStock === true).
 */
router.get("/shops/:id/products", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const baseUrl = getPublicBaseUrl(req);
    const idConditions: any[] = [{ shopId: id }];
    if (mongoose.Types.ObjectId.isValid(id)) {
      idConditions.push({ _id: id });
    }

    const shop = await Shop.findOne({
      $and: [{ $or: idConditions }, LIVE_SHOP_FILTER],
    })
      .select("-ownerPasswordHash")
      .lean();

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "Shop not found or currently unavailable.",
      });
    }

    const products = await Product.aggregate([
      {
        $match: {
          shopId: shop.shopId,
          isActive: { $ne: false },
          inStock: true,
          price: { $gt: 0 },
        },
      },
      { $sort: { rating: -1, createdAt: -1 } },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "products"),
          images: compactImagesArrayExpr(baseUrl),
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      shop,
      count: products.length,
      products,
    });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load shop products.",
    });
  }
});

/**
 * GET /api/catalog/products
 * Public live retail catalog — only active + inStock products belonging to active, approved shops.
 */
router.get("/products", async (req: Request, res: Response) => {
  try {
    const { category, search } = req.query;
    const baseUrl = getPublicBaseUrl(req);

    const activeShopIds = await Shop.find(LIVE_SHOP_FILTER).distinct("shopId");
    if (activeShopIds.length === 0) {
      return res.status(200).json({ success: true, count: 0, products: [] });
    }

    const query: any = {
      shopId: { $in: activeShopIds },
      isActive: { $ne: false },
      inStock: true,
      price: { $gt: 0 },
    };

    const andConditions: any[] = [];
    if (category && category !== "ALL" && category !== "all") {
      const catStr = String(category).trim();
      const catRegex = new RegExp(catStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      andConditions.push({ $or: [{ category: catRegex }, { categoryName: catRegex }] });
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      andConditions.push({
        $or: [{ name: searchRegex }, { description: searchRegex }, { brand: searchRegex }],
      });
    }
    if (andConditions.length > 0) {
      query.$and = andConditions;
    }

    const products = await Product.aggregate([
      { $match: query },
      { $sort: { createdAt: -1 } },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "products"),
          images: compactImagesArrayExpr(baseUrl),
        },
      },
    ]);

    return res.status(200).json({
      success: true,
      count: products.length,
      products,
    });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load live catalog products.",
    });
  }
});

/**
 * GET /api/catalog/products/:id
 */
router.get("/products/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const baseUrl = getPublicBaseUrl(req);
    const activeShopIds = await Shop.find(LIVE_SHOP_FILTER).distinct("shopId");
    const idMatch = mongoose.Types.ObjectId.isValid(id) ? { $or: [{ id }, { _id: id }] } : { id };

    const matches = await Product.aggregate([
      {
        $match: {
          ...idMatch,
          shopId: { $in: activeShopIds },
          isActive: { $ne: false },
          inStock: true,
          price: { $gt: 0 },
        },
      },
      { $limit: 1 },
      {
        $addFields: {
          imageUrl: compactImageExpr("$imageUrl", baseUrl, "products"),
          images: compactImagesArrayExpr(baseUrl),
        },
      },
    ]);

    if (!matches[0]) {
      return res.status(404).json({ success: false, message: "Product not found or currently unavailable." });
    }
    return res.status(200).json({ success: true, product: matches[0] });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load product details.",
    });
  }
});

/**
 * GET /api/catalog/mobile-repairs
 */
router.get("/mobile-repairs", async (_req: Request, res: Response) => {
  try {
    const list = await MobileRepair.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();
    return res.status(200).json({
      success: true,
      repairs: list,
      brands: list,
    });
  } catch (error: any) {
    return res.status(503).json({
      success: false,
      message: error?.message || "Unable to load mobile repairs catalog.",
    });
  }
});

export default router;
