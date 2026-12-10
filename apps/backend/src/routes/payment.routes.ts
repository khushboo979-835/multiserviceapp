import { Router } from "express";
import {
  createPaymentIntent,
  submitUtr,
  getBookingPaymentStatus,
  getAdminTransactions,
  verifyTransactionAndSettle,
  walletRecharge,
  walletDeduct,
  getPublicPaymentConfig,
} from "../controllers/payment.controller";
import { requireAuth } from "../middleware/auth.middleware";
import { requireAdmin } from "../middleware/adminAuth";

const router = Router();

// Public Platform Payment & Support Config (Synced from Admin Settings)
router.get("/config", getPublicPaymentConfig);

// Direct UPI Payment Collection & UTR Submission (Authenticated)
router.post("/create-intent", requireAuth, createPaymentIntent);
router.post("/submit-utr", requireAuth, submitUtr);
router.get("/booking/:bookingId/status", requireAuth, getBookingPaymentStatus);

// Admin Ledger & Settlement Routes (Strict Admin Auth)
router.get("/admin/transactions", requireAdmin, getAdminTransactions);
router.patch("/admin/transactions/:id/verify", requireAdmin, verifyTransactionAndSettle);
router.put("/admin/transactions/:id/verify", requireAdmin, verifyTransactionAndSettle);

// Legacy checkout fallback routes (Authenticated)
router.post("/checkout/initiate", requireAuth, createPaymentIntent);
router.post("/checkout/verify", requireAuth, submitUtr);

// Wallet actions (Strict Auth / Admin only recharge)
router.post("/wallet/recharge", requireAdmin, walletRecharge);
router.post("/wallet/deduct", requireAuth, walletDeduct);

export default router;

