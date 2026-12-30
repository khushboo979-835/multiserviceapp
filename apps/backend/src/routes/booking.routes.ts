import { Router } from "express";
import {
  createBooking,
  createRepairBooking,
  getMyBookings,
  getBookingById,
  getAllBookings,
  updateTelemetry,
  verifyStartOtp,
  updateStatus,
  assignPartnerToBooking,
  unassignPartnerFromBooking,
  partnerResponse,
  approveBooking,
  cancelBooking,
  assignRepairShopToBooking,
  updateRepairLogisticsStage,
  getShopRepairBookings,
  createBookingInvoiceToken,
  downloadBookingInvoicePdf,
} from "../controllers/booking.controller";
import { requireAuth, requireRole } from "../middleware/auth.middleware";

const router = Router();

router.post("/", requireAuth, createBooking);
router.post("/repair", requireAuth, createRepairBooking);
router.get("/my-bookings", requireAuth, getMyBookings);
router.get("/admin/all", requireAuth, requireRole("ADMIN"), getAllBookings);
router.get("/all", requireAuth, requireRole("ADMIN"), getAllBookings);
router.get("/shop/:shopId", requireAuth, requireRole("SHOP_OWNER", "ADMIN"), getShopRepairBookings);
router.post("/:id/invoice-token", requireAuth, createBookingInvoiceToken);
router.get("/:id/invoice.pdf", downloadBookingInvoicePdf);
router.get("/:id", requireAuth, getBookingById);
router.post(
  "/:id/telemetry",
  requireAuth,
  requireRole("PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY"),
  updateTelemetry
);
router.post(
  "/:id/verify-start-otp",
  requireAuth,
  requireRole("PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY"),
  verifyStartOtp
);
router.put("/:id/approve", requireAuth, requireRole("ADMIN"), approveBooking);
router.put("/:id/repair-shop", requireAuth, requireRole("ADMIN"), assignRepairShopToBooking);
router.put(
  "/:id/repair-stage",
  requireAuth,
  requireRole("PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY", "SHOP_OWNER", "ADMIN"),
  updateRepairLogisticsStage
);
router.post("/:id/assign-partner", requireAuth, requireRole("ADMIN"), assignPartnerToBooking);
router.post("/:id/unassign-partner", requireAuth, requireRole("ADMIN"), unassignPartnerFromBooking);
router.put(
  "/:id/partner-response",
  requireAuth,
  requireRole("PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY"),
  partnerResponse
);
router.post(
  "/:id/partner-response",
  requireAuth,
  requireRole("PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY"),
  partnerResponse
);
router.put("/:id/status", requireAuth, updateStatus);
router.put("/:id/cancel", requireAuth, cancelBooking);
router.delete("/:id", requireAuth, cancelBooking);

export default router;
