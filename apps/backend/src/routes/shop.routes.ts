import { Router } from "express";
import {
  getShops,
  getNearbyShops,
  getShopById,
  getShopProducts,
  createShop,
  registerPartnerShop,
  updateShop,
  deleteShop,
  approveShop,
  rejectShop,
  getShopDashboardStats,
  addShopItem,
  updateShopItem,
  deleteShopItem,
  toggleShopOpen,
} from "../controllers/shop.controller";
import { requireAuth, requireRole } from "../middleware/auth.middleware";
import { requireAdmin } from "../middleware/adminAuth";

const router = Router();

// Public routes for customers
router.get("/nearby", getNearbyShops);
router.get("/", getShops);
router.get("/:id", getShopById);
router.get("/:id/products", getShopProducts);

// Partner registration with KYC verification (Public Onboarding)
router.post("/register", registerPartnerShop);

// Shop Approval & KYC Management (Admin Only)
router.put("/:id/approve", requireAdmin, approveShop);
router.put("/:id/reject", requireAdmin, rejectShop);

// Merchant / Admin dashboard analytics & open/close toggle
router.get("/:id/dashboard", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), getShopDashboardStats);
router.put("/:id/toggle-open", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), toggleShopOpen);

// Shop Creation & Management (Admin Only from Web Admin Panel)
router.post("/", requireAdmin, createShop);
router.put("/:id", requireAdmin, updateShop);
router.delete("/:id", requireAdmin, deleteShop);

// Shop Item / Product CRUD (Shop Owner for own shop, or Admin)
router.post("/:id/items", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), addShopItem);
router.put("/:id/items/:itemId", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), updateShopItem);
router.delete("/:id/items/:itemId", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), deleteShopItem);

export default router;
