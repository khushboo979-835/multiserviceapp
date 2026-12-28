import { Router } from "express";
import {
  createPaymentIntent,
  submitUtr,
  getBookingPaymentStatus,
  getAdminTransactions,
  verifyTransactionAndSettle,
  walletRecharge,
  walletDeduct,
  requestWalletTopUp,
  getMyWalletTransactions,
  getPublicPaymentConfig,
} from "../controllers/payment.controller";
import { requireAuth, requireRole } from "../middleware/auth.middleware";
import { requireAdmin } from "../middleware/adminAuth";

const router = Router();

// Public Platform Payment & Support Config (Synced from Admin Settings)
router.get("/config", getPublicPaymentConfig);

// Direct UPI Payment Collection & UTR Submission (Authenticated)
router.post("/create-intent", requireAuth, createPaymentIntent);
router.post("/submit-utr", requireAuth, submitUtr);
router.get("/booking/:bookingId/status", requireAuth, getBookingPaymentStatus);

// Customer Wallet Read & UTR-Verified Top-Up Request (Credits ONLY after Admin UTR verification)
router.post("/wallet/request-topup", requireAuth, requestWalletTopUp);
router.get("/wallet/transactions", requireAuth, getMyWalletTransactions);

// Admin Ledger & Settlement Routes (Strict Admin Auth + Role Check)
router.get("/admin/transactions", requireAdmin, requireRole("ADMIN"), getAdminTransactions);
router.patch("/admin/transactions/:id/verify", requireAdmin, requireRole("ADMIN"), verifyTransactionAndSettle);
router.put("/admin/transactions/:id/verify", requireAdmin, requireRole("ADMIN"), verifyTransactionAndSettle);

// Legacy checkout routes (Authenticated)
router.post("/checkout/initiate", requireAuth, createPaymentIntent);
router.post("/checkout/verify", requireAuth, submitUtr);

// Wallet actions (Strict Auth / Admin only recharge)
router.post("/wallet/recharge", requireAdmin, requireRole("ADMIN"), walletRecharge);
router.post("/wallet/deduct", requireAuth, walletDeduct);

export default router;

