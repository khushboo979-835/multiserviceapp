import mongoose from "mongoose";
import { Request, Response } from "express";
import { Booking } from "../models/Booking";
import { User } from "../models/User";
import { Transaction } from "../models/Transaction";
import { AdminSettings } from "../models/AdminSettings";
import { ProviderProfile } from "../models/ProviderProfile";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import { dispatchNotification } from "../services/notification.service";
import { buildExactPhoneVariants, normalizePhoneLast10 } from "../utils/bookingLifecycle";

const isBookingOwnerOrAdmin = (req: AuthenticatedRequest, booking: any): boolean => {
  if (req.user?.role === "ADMIN") return true;
  const rawUserId = String(req.user?.id || req.user?.userId || "");
  const cleanPhone = String(req.user?.phoneNumber || req.user?.phone || "").replace(/\D/g, "").slice(-10);
  const bookingPhone = String(booking?.customerPhone || "").replace(/\D/g, "").slice(-10);
  if (rawUserId && (String(booking?.userId) === rawUserId || booking?.customerId === rawUserId)) return true;
  if (cleanPhone && bookingPhone === cleanPhone) return true;
  return false;
};

const DEFAULT_UPI_ID = "7352082614-3@ybl";
const DEFAULT_MERCHANT_NAME = "Inisha City Service";
const DEFAULT_BANK_NAME = "Punjab National Bank";
const DEFAULT_COMMISSION_RATE = 15; // 15% platform commission

/**
 * 1. Create UPI Payment Intent & Dynamic QR Details
 * POST /api/payment/create-intent
 */
export const createPaymentIntent = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { bookingId, amount } = req.body;

    if (!bookingId || !amount) {
      return res.status(400).json({
        success: false,
        error: "Booking ID and Amount are required.",
      });
    }

    const bookingQuery = String(bookingId).match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: bookingId }, { bookingId }] }
      : { bookingId };
    const booking = await Booking.findOne(bookingQuery).catch(() => null);
    if (booking && !isBookingOwnerOrAdmin(req, booking)) {
      return res.status(403).json({
        success: false,
        error: "Unauthorized to initiate payment for this booking.",
      });
    }

    const numericAmount = Number(booking?.pricing?.finalAmount || amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: "Invalid payment amount.",
      });
    }

    // Fetch dynamic UPI ID from AdminSettings or fallback to default
    let upiId = DEFAULT_UPI_ID;
    let merchantName = DEFAULT_MERCHANT_NAME;

    try {
      const settings = await AdminSettings.findOne();
      if (settings?.companyUpiId) {
        upiId = settings.companyUpiId;
      }
      if (settings?.merchantName) {
        merchantName = settings.merchantName;
      }
    } catch {
      // Use defaults
    }

    // Clean encoded merchant name
    const encodedMerchant = encodeURIComponent(merchantName);
    const transactionNote = encodeURIComponent(`Booking_${bookingId.slice(-8)}`);

    // Standard NPCI UPI Deep Link format
    const upiIntent = `upi://pay?pa=${upiId}&pn=${encodedMerchant}&am=${numericAmount.toFixed(2)}&cu=INR&tn=${transactionNote}`;

    return res.status(200).json({
      success: true,
      bookingId,
      amount: numericAmount,
      currency: "INR",
      upiId,
      merchantName,
      bankName: DEFAULT_BANK_NAME,
      upiIntent,
      supportedApps: ["Google Pay", "PhonePe", "Paytm", "BHIM", "Cred", "Amazon Pay"],
      instructions: [
        "1. Tap 'Pay via UPI App' or scan the QR code using any UPI App (GPay/PhonePe/Paytm).",
        `2. Confirm payment of ₹${numericAmount.toFixed(2)} to ${merchantName} (${upiId}).`,
        "3. Copy the 12-digit UTR / Bank Reference Number from the payment receipt.",
        "4. Paste the 12-digit UTR below to confirm doorstep settlement.",
      ],
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to create payment intent.",
    });
  }
};

/**
 * 2. Customer Submits 12-Digit Banking UTR / Reference Number
 * POST /api/payment/submit-utr
 */
export const submitUtr = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      bookingId,
      utrNumber,
      amount,
      customerId,
      customerName,
      customerPhone,
      providerId,
      providerName,
      paymentMethod = "UPI",
    } = req.body;

    if (!bookingId || !utrNumber) {
      return res.status(400).json({
        success: false,
        error: "Booking ID and 12-digit UTR number are required.",
      });
    }

    const cleanUtr = String(utrNumber).trim().replace(/\D/g, "");
    if (cleanUtr.length !== 12) {
      return res.status(400).json({
        success: false,
        error: "Invalid UTR format. UTR must be exactly 12 numeric digits (e.g., 402812345678).",
      });
    }

    // Check if booking exists and belongs to the authenticated user
    const bookingQuery = String(bookingId).match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: bookingId }, { bookingId }] }
      : { bookingId };
    const booking = await Booking.findOne(bookingQuery).catch(() => null);
    if (!booking) {
      return res.status(404).json({ success: false, error: "Booking not found." });
    }
    if (!isBookingOwnerOrAdmin(req, booking)) {
      return res.status(403).json({ success: false, error: "Unauthorized to submit payment for this booking." });
    }

    const parsedAmount = Number(booking?.pricing?.finalAmount || amount || 0);

    // Calculate Platform Commission & Provider Payout
    const commissionRate = DEFAULT_COMMISSION_RATE;
    const commissionAmount = Math.round((parsedAmount * commissionRate) / 100);
    const providerPayout = parsedAmount - commissionAmount;

    const transactionId = `txn_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    const cleanBookingRef = booking.bookingId || booking._id.toString();
    // Create or update Transaction in DB
    const transaction = await Transaction.findOneAndUpdate(
      { bookingId: cleanBookingRef },
      {
        transactionId,
        bookingId: cleanBookingRef,
        customerId: booking.customerId || customerId || "",
        customerName: booking.customerName || customerName || "Customer",
        customerPhone: booking.customerPhone || customerPhone || "",
        providerId: booking.providerId || providerId || "",
        providerName: booking.providerName || providerName || "",
        amount: parsedAmount,
        upiId: DEFAULT_UPI_ID,
        merchantName: DEFAULT_MERCHANT_NAME,
        utrNumber: cleanUtr,
        status: "PENDING",
        paymentMethod,
        commissionRate,
        commissionAmount,
        providerPayout,
        notes: `Customer submitted 12-digit UTR ${cleanUtr} for bank verification.`,
      },
      { upsert: true, new: true }
    );

    // Update Booking status to UNDER_REVIEW
    booking.paymentStatus = "UNDER_REVIEW";
    booking.paymentMethod = "UPI";
    booking.utrNumber = cleanUtr;
    booking.transactionId = transactionId;
    booking.timeline.push({
      status: "PAYMENT_UNDER_REVIEW",
      timestamp: new Date(),
      note: `UPI Payment submitted. 12-digit UTR: ${cleanUtr}. Pending admin bank verification.`,
    });
    await booking.save();

    return res.status(200).json({
      success: true,
      message: "UTR submitted successfully. Payment is under verification.",
      transaction,
      bookingStatus: "UNDER_REVIEW",
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      error: error.message || "Failed to process UTR submission.",
    });
  }
};

/**
 * 3. Fetch Transaction / Payment Status for a Booking
 * GET /api/payment/booking/:bookingId/status
 */
export const getBookingPaymentStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { bookingId } = req.params;
    const bookingQuery = String(bookingId).match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: bookingId }, { bookingId }] }
      : { bookingId };
    const booking = await Booking.findOne(bookingQuery).catch(() => null);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }
    if (!isBookingOwnerOrAdmin(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: cannot access another user's payment status" });
    }
    const ref = booking.bookingId || booking._id.toString();
    const transaction = await Transaction.findOne({ $or: [{ bookingId: ref }, { bookingId }] }).catch(() => null);

    return res.status(200).json({
      success: true,
      bookingId: ref,
      paymentStatus: booking.paymentStatus || (transaction ? transaction.status : "PENDING"),
      utrNumber: transaction?.utrNumber || booking.utrNumber || null,
      amount: transaction?.amount || booking.pricing?.finalAmount || 0,
      transaction,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * 4. List All Transactions for Admin Ledger
 * GET /api/payment/admin/transactions & GET /api/admin/payments
 */
export const getAdminTransactions = async (req: Request, res: Response) => {
  try {
    const { status, search } = req.query;

    const query: any = {};
    if (status && status !== "ALL") {
      query.status = status;
    }
    if (search) {
      const searchRegex = new RegExp(String(search), "i");
      query.$or = [
        { utrNumber: searchRegex },
        { transactionId: searchRegex },
        { bookingId: searchRegex },
        { customerName: searchRegex },
        { providerName: searchRegex },
      ];
    }

    const transactions = await Transaction.find(query).sort({ createdAt: -1 }).catch(() => []);

    // Calculate Summary KPIs
    const totalGmv = transactions.reduce((sum, t) => sum + (t.amount || 0), 0);
    const verifiedRevenue = transactions
      .filter((t) => t.status === "VERIFIED")
      .reduce((sum, t) => sum + (t.amount || 0), 0);
    const platformCommission = transactions
      .filter((t) => t.status === "VERIFIED")
      .reduce((sum, t) => sum + (t.commissionAmount || 0), 0);
    const pendingCount = transactions.filter((t) => t.status === "PENDING").length;

    return res.status(200).json({
      success: true,
      stats: {
        totalGmv,
        verifiedRevenue,
        platformCommission,
        pendingSettlements: pendingCount,
        totalTransactions: transactions.length,
      },
      transactions,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * 5. Admin Verifies UTR & Settles Provider Wallet
 * PATCH /api/payment/admin/transactions/:id/verify & PUT /api/admin/payments/:id/verify
 */
export const verifyTransactionAndSettle = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    let transaction = await Transaction.findById(id).catch(() => null);
    if (!transaction) {
      transaction = await Transaction.findOne({ transactionId: id }).catch(() => null);
    }

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Transaction not found.",
      });
    }

    if (transaction.status === "VERIFIED") {
      return res.status(200).json({
        success: true,
        alreadyVerified: true,
        message: "Transaction was already verified.",
        transaction,
      });
    }

    transaction.status = "VERIFIED";
    transaction.verifiedAt = new Date();
    transaction.verifiedBy = "Admin";
    if (notes) transaction.notes = notes;
    await transaction.save();

    const isWalletTopUp = String(transaction.bookingId || "").startsWith("WALLET_TOPUP_");
    if (isWalletTopUp && transaction.customerId) {
      const custFilter = mongoose.Types.ObjectId.isValid(transaction.customerId)
        ? { _id: transaction.customerId }
        : { phoneNumber: transaction.customerPhone };
      const updatedUser = await User.findOneAndUpdate(
        custFilter,
        { $inc: { walletBalance: Number(transaction.amount || 0) } },
        { new: true }
      ).catch(() => null);

      const io = req.app.get("io");
      if (io && updatedUser) {
        const cleanPhone = normalizePhoneLast10(updatedUser.phoneNumber || "");
        io.to(`user:${updatedUser._id.toString()}`).emit("wallet:updated", {
          walletBalance: updatedUser.walletBalance,
          creditedAmount: Number(transaction.amount || 0),
          transactionId: transaction.transactionId,
        });
        if (cleanPhone) {
          io.to(`user:${cleanPhone}`).emit("wallet:updated", {
            walletBalance: updatedUser.walletBalance,
            creditedAmount: Number(transaction.amount || 0),
            transactionId: transaction.transactionId,
          });
        }
      }

      return res.status(200).json({
        success: true,
        message: `Wallet top-up verified. Customer wallet credited ₹${transaction.amount}.`,
        transaction,
        walletBalance: updatedUser?.walletBalance,
      });
    }

    // Update associated booking paymentStatus (without bypassing service lifecycle state)
    if (transaction.bookingId) {
      const bQuery = String(transaction.bookingId).match(/^[0-9a-fA-F]{24}$/)
        ? { $or: [{ _id: transaction.bookingId }, { bookingId: transaction.bookingId }] }
        : { bookingId: transaction.bookingId };
      const booking = await Booking.findOne(bQuery).catch(() => null);
      if (booking) {
        booking.paymentStatus = "SUCCESS";
        booking.timeline.push({
          status: "PAYMENT_VERIFIED",
          timestamp: new Date(),
          by: { role: "ADMIN", id: "admin", name: "Super Admin" },
          note: `UPI Payment verified by Admin via UTR ${transaction.utrNumber}.`,
        } as any);
        await booking.save().catch(() => null);
      }
    }

    // Credit Provider Wallet
    if (transaction.providerId) {
      const provider = await ProviderProfile.findOne({
        $or: [{ partnerId: transaction.providerId }, { userId: transaction.providerId }],
      }).catch(() => null);

      if (provider) {
        provider.walletBalance = (provider.walletBalance || 0) + transaction.providerPayout;
        await provider.save().catch(() => null);
      }
    }

    return res.status(200).json({
      success: true,
      message: `Transaction verified. Provider wallet credited ₹${transaction.providerPayout}.`,
      transaction,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

/**
 * 5b. Customer Submits 12-Digit UTR for Wallet Top-Up (Pending Admin Verification — zero direct credit)
 * POST /api/payment/wallet/request-topup
 */
export const requestWalletTopUp = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const numAmount = Number(req.body?.amount);
    const cleanUtr = String(req.body?.utrNumber || "").trim().replace(/\D/g, "");

    if (!rawUserId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }
    if (!Number.isFinite(numAmount) || numAmount < 10 || numAmount > 50000) {
      return res.status(400).json({ success: false, message: "Top-up amount must be between ₹10 and ₹50,000." });
    }
    if (cleanUtr.length !== 12) {
      return res.status(400).json({ success: false, message: "Valid 12-digit numeric UTR is required." });
    }

    let user: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      user = await User.findById(rawUserId).catch(() => null);
    }
    if (!user && req.user?.phoneNumber) {
      const variants = buildExactPhoneVariants(req.user.phoneNumber);
      if (variants.length > 0) {
        user = await User.findOne({ phoneNumber: { $in: variants } }).catch(() => null);
      }
    }
    if (!user) {
      return res.status(404).json({ success: false, message: "Customer account not found." });
    }

    const dupUtr = await Transaction.findOne({ utrNumber: cleanUtr }).lean().catch(() => null);
    if (dupUtr) {
      return res.status(409).json({
        success: false,
        message: "This UTR number has already been submitted.",
      });
    }

    const settings = await AdminSettings.findOne().lean().catch(() => null);
    const upiId = settings?.companyUpiId || DEFAULT_UPI_ID;
    const merchantName = settings?.merchantName || DEFAULT_MERCHANT_NAME;
    const transactionId = `txn_w_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
    const topupRef = `WALLET_TOPUP_${user._id.toString()}_${Date.now()}`;

    const transaction = await Transaction.create({
      transactionId,
      bookingId: topupRef,
      customerId: user._id.toString(),
      customerName: user.name || "Customer",
      customerPhone: user.phoneNumber || "",
      providerId: "",
      providerName: "",
      amount: numAmount,
      upiId,
      merchantName,
      utrNumber: cleanUtr,
      status: "PENDING",
      paymentMethod: "UPI",
      commissionRate: 0,
      commissionAmount: 0,
      providerPayout: 0,
      notes: `Customer wallet top-up request ₹${numAmount} via UTR ${cleanUtr}. Pending Admin verification.`,
    });

    await dispatchNotification({
      io: req.app.get("io"),
      kind: "SYSTEM",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "SYSTEM",
      title: "Wallet Top-Up Verification Needed",
      message: `${user.name || "Customer"} submitted ₹${numAmount} wallet top-up UTR ${cleanUtr}. Verify in UPI Ledger before credit.`,
      referenceId: transactionId,
      entityId: transaction._id.toString(),
      link: `/payments?search=${encodeURIComponent(cleanUtr)}`,
      customerName: user.name || "Customer",
      customerPhone: user.phoneNumber || "",
      amount: numAmount,
      socketEvent: "admin:notification",
      socketPayload: { transactionId, utrNumber: cleanUtr, amount: numAmount },
    });

    return res.status(201).json({
      success: true,
      message: `Top-up request of ₹${numAmount} submitted for Admin verification. Wallet will credit once UTR ${cleanUtr} is verified.`,
      status: "PENDING_VERIFICATION",
      transaction,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to submit wallet top-up request." });
  }
};

/**
 * 5c. Fetch Authenticated Customer's Live Wallet Balance & Real Transactions
 * GET /api/payment/wallet/transactions
 */
export const getMyWalletTransactions = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = String(req.user?.id || req.user?.userId || "");
    if (!rawUserId) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    let user: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      user = await User.findById(rawUserId).select("walletBalance phoneNumber name").lean().catch(() => null);
    }
    if (!user && req.user?.phoneNumber) {
      const variants = buildExactPhoneVariants(req.user.phoneNumber);
      if (variants.length > 0) {
        user = await User.findOne({ phoneNumber: { $in: variants } }).select("walletBalance phoneNumber name").lean().catch(() => null);
      }
    }
    if (!user) {
      return res.status(404).json({ success: false, message: "User account not found." });
    }

    const txConditions: any[] = [{ customerId: user._id.toString() }];
    if (user.phoneNumber) {
      txConditions.push({ customerPhone: user.phoneNumber });
    }
    const transactions = await Transaction.find({ $or: txConditions })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json({
      success: true,
      walletBalance: Number(user.walletBalance || 0),
      transactions: transactions.map((t: any) => ({
        id: t.transactionId || t._id?.toString(),
        title: String(t.bookingId || "").startsWith("WALLET_TOPUP_")
          ? "Wallet Top-Up Request (UPI)"
          : `Payment for ${t.bookingId}`,
        subtitle: `UTR: ${t.utrNumber || "N/A"} • ${t.status === "VERIFIED" ? "Verified & Settled" : t.status}`,
        amount: Number(t.amount || 0),
        type: String(t.bookingId || "").startsWith("WALLET_TOPUP_") ? "CREDIT" : "DEBIT",
        status: t.status || "PENDING",
        date: t.createdAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load wallet ledger." });
  }
};

/**
 * 6. Admin Recharge user Wallet balances
 * POST /api/payment/wallet/recharge
 */
export const walletRecharge = async (req: Request, res: Response) => {
  const { userId, amount } = req.body;
  const numAmount = Number(amount);

  if (!userId || !Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ success: false, error: "Invalid user or positive amount specified." });
  }

  try {
    const user = await User.findByIdAndUpdate(
      userId,
      { $inc: { walletBalance: numAmount } },
      { new: true }
    );
    if (!user) {
      return res.status(404).json({ success: false, error: "User profile not found." });
    }

    return res.status(200).json({
      success: true,
      balance: user.walletBalance,
      message: `Successfully topped up ₹${numAmount} in wallet.`,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: "Wallet recharge process failed." });
  }
};

/**
 * 7. Deduct wallet balances for bookings checkout
 * POST /api/payment/wallet/deduct
 */
export const walletDeduct = async (req: AuthenticatedRequest, res: Response) => {
  const { userId, bookingId } = req.body;
  const callerId = String(req.user?.id || req.user?.userId || "");
  if (req.user?.role !== "ADMIN" && (!callerId || callerId !== String(userId || ""))) {
    return res.status(403).json({ success: false, error: "Forbidden: cannot deduct from another user's wallet." });
  }

  if (!userId || !bookingId) {
    return res.status(400).json({ success: false, error: "userId and bookingId are required." });
  }

  try {
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, error: "User account not found." });
    }

    const bQuery = String(bookingId).match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: bookingId }, { bookingId }] }
      : { bookingId };
    const booking = await Booking.findOne(bQuery);
    if (!booking) {
      return res.status(404).json({ success: false, error: "Booking not found." });
    }
    if (!isBookingOwnerOrAdmin(req, booking)) {
      return res.status(403).json({ success: false, error: "Forbidden: cannot pay for another user's booking." });
    }

    const serverAmount = Number(booking.pricing?.finalAmount);
    if (!Number.isFinite(serverAmount) || serverAmount <= 0) {
      return res.status(400).json({ success: false, error: "Booking does not have a valid server-verified payable amount." });
    }
    const currentBalance = user.walletBalance || 0;
    if (currentBalance < serverAmount) {
      return res.status(400).json({ error: "Insufficient wallet balance." });
    }

    user.walletBalance = currentBalance - serverAmount;
    await user.save();

    booking.paymentStatus = "SUCCESS";
    booking.paymentMethod = "WALLET";
    booking.timeline.push({
      status: "PAID",
      timestamp: new Date(),
      by: { role: req.user?.role || "CUSTOMER", id: callerId, name: user.name || "Customer" },
      note: `Payment completed via Wallet deduction. Amount: ₹${serverAmount}`,
    } as any);
    await booking.save();

    return res.status(200).json({
      success: true,
      balance: user.walletBalance,
      message: `Payment of ₹${serverAmount} deducted from wallet.`,
    });
  } catch (error) {
    return res.status(500).json({ error: "Wallet transaction deduction failed." });
  }
};

/**
 * Public Runtime Platform Config for Apps (UPI, Merchant, Commission, Support Contacts)
 * GET /api/payment/config
 */
export const getPublicPaymentConfig = async (_req: Request, res: Response) => {
  try {
    const settings = await AdminSettings.findOne().lean();
    return res.status(200).json({
      success: true,
      config: {
        companyUpiId: settings?.companyUpiId || DEFAULT_UPI_ID,
        merchantName: settings?.merchantName || DEFAULT_MERCHANT_NAME,
        bankName: DEFAULT_BANK_NAME,
        commissionRate: Number(settings?.commissionRate ?? DEFAULT_COMMISSION_RATE),
        convenienceFee: Number(settings?.convenienceFee ?? 29),
        gstPercentage: Number(settings?.gstPercentage ?? 18),
        supportContact: settings?.supportContact || "+91 95078 60048",
        supportEmail: settings?.supportEmail || "support@inishacityservice.com",
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load config" });
  }
};

