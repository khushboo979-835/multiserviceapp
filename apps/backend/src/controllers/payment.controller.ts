import { Request, Response } from "express";
import { Booking } from "../models/Booking";
import { User } from "../models/User";
import { Transaction } from "../models/Transaction";
import { AdminSettings } from "../models/AdminSettings";
import { ProviderProfile } from "../models/ProviderProfile";
import { AuthenticatedRequest } from "../middleware/auth.middleware";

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

    transaction.status = "VERIFIED";
    transaction.verifiedAt = new Date();
    transaction.verifiedBy = "Admin";
    if (notes) transaction.notes = notes;
    await transaction.save();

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
 * 6. Recharge user Wallet balances
 * POST /api/payment/wallet/recharge
 */
export const walletRecharge = async (req: Request, res: Response) => {
  const { userId, amount } = req.body;

  if (!userId || amount <= 0) {
    return res.status(400).json({ error: "Invalid user or amount specified." });
  }

  try {
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: "User profile not found." });
    }

    const currentBalance = user.walletBalance || 0;
    user.walletBalance = currentBalance + amount;
    await user.save();

    return res.status(200).json({
      success: true,
      balance: user.walletBalance,
      message: `Successfully topped up ₹${amount} in your wallet.`,
    });
  } catch (error) {
    return res.status(500).json({ error: "Wallet recharge process failed." });
  }
};

/**
 * 7. Deduct wallet balances for bookings checkout
 * POST /api/payment/wallet/deduct
 */
export const walletDeduct = async (req: AuthenticatedRequest, res: Response) => {
  const { userId, bookingId, amount } = req.body;
  const callerId = String(req.user?.id || req.user?.userId || "");
  if (req.user?.role !== "ADMIN" && (!callerId || callerId !== String(userId || ""))) {
    return res.status(403).json({ success: false, error: "Forbidden: cannot deduct from another user's wallet." });
  }

  if (!userId || !bookingId || Number(amount) <= 0) {
    return res.status(400).json({ error: "Invalid payment parameters." });
  }

  try {
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ error: "User account not found." });
    }

    const bQuery = String(bookingId).match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: bookingId }, { bookingId }] }
      : { bookingId };
    const booking = await Booking.findOne(bQuery);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found." });
    }
    if (!isBookingOwnerOrAdmin(req, booking)) {
      return res.status(403).json({ error: "Forbidden: cannot pay for another user's booking." });
    }

    const serverAmount = booking.pricing?.finalAmount || Number(amount);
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

