import { Router } from "express";
import {
  createOrder,
  getOrderQuote,
  getMyOrders,
  getShopOrders,
  getOrderById,
  updateOrderStatus,
  verifyDeliveryOtp,
  assignDeliveryPartner,
  unassignDeliveryPartner,
  approveOrder,
  cancelOrder,
  shopOrderResponse,
  riderOrderResponse,
  updateOrderTelemetry,
  createOrderInvoiceToken,
  downloadOrderInvoicePdf,
} from "../controllers/order.controller";
import { requireAuth, requireRole } from "../middleware/auth.middleware";

const router = Router();

// Customer checkout, quote & orders
router.post("/quote", getOrderQuote);
router.post("/checkout", requireAuth, createOrder);
router.post("/", requireAuth, createOrder);
router.get("/my-orders", requireAuth, getMyOrders);

// Shop Orders (Shop Owner or Admin)
router.get("/shop/:shopId", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), getShopOrders);

// Order Invoice PDF & lookup & status
router.post("/:id/invoice-token", requireAuth, createOrderInvoiceToken);
router.get("/:id/invoice.pdf", downloadOrderInvoicePdf);
router.get("/:id", requireAuth, getOrderById);
router.put("/:id/approve", requireAuth, requireRole("ADMIN"), approveOrder);
router.put("/:id/shop-response", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), shopOrderResponse);
router.put(
  "/:id/rider-response",
  requireAuth,
  requireRole("INISHA_DELIVERY", "SHOP_DELIVERY", "PROVIDER", "TECHNICIAN"),
  riderOrderResponse
);
router.put("/:id/status", requireAuth, updateOrderStatus);
router.put("/:id/cancel", requireAuth, cancelOrder);
router.delete("/:id", requireAuth, cancelOrder);

// OTP Verification & Rider Assignment
router.post(
  "/:id/verify-otp",
  requireAuth,
  requireRole("PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY"),
  verifyDeliveryOtp
);
router.post(
  "/:id/telemetry",
  requireAuth,
  requireRole("INISHA_DELIVERY", "SHOP_DELIVERY", "PROVIDER", "TECHNICIAN", "ADMIN"),
  updateOrderTelemetry
);
router.post("/:id/assign-partner", requireAuth, requireRole("ADMIN"), assignDeliveryPartner);
router.post("/:id/unassign-partner", requireAuth, requireRole("ADMIN"), unassignDeliveryPartner);

export default router;
