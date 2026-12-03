import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.middleware";
import { Booking } from "../models/Booking";
import Order from "../models/Order";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { User } from "../models/User";
import { PayoutRequest } from "../models/PayoutRequest";
import { dispatchNotification } from "../services/notification.service";
import { buildExactPhoneVariants, normalizePhoneLast10 } from "../utils/bookingLifecycle";

const router = Router();

/**
 * GET /api/partner/me
 * Unified live dashboard stats, active job (booking or delivery), completed history & payouts
 * for Service Partners (PROVIDER/TECHNICIAN) and Delivery Riders (INISHA_DELIVERY/SHOP_DELIVERY).
 */
router.get("/me", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = String(req.user?.role || "").toUpperCase();
    if (!["PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY", "ADMIN"].includes(role)) {
      return res.status(403).json({ success: false, message: "Partner or Rider role required." });
    }

    const userId = String(req.user?.id || req.user?.userId || "");
    const partnerId = String(req.user?.assignedPartnerId || req.user?.providerId || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
    const phoneVariants = buildExactPhoneVariants(cleanPhone);

    const isRider = role === "INISHA_DELIVERY" || role === "SHOP_DELIVERY";

    const [provider, deliveryPartner, user] = await Promise.all([
      ProviderProfile.findOne({
        $or: [
          ...(partnerId ? [{ partnerId }] : []),
          ...(phoneVariants.length ? [{ phone: { $in: phoneVariants } }] : []),
        ],
      }).lean<any>(),
      DeliveryPartner.findOne({
        $or: [
          ...(partnerId ? [{ partnerId }] : []),
          ...(phoneVariants.length ? [{ phone: { $in: phoneVariants } }] : []),
        ],
      }).lean<any>(),
      userId && /^[0-9a-fA-F]{24}$/.test(userId) ? User.findById(userId).lean<any>() : Promise.resolve(null),
    ]);

    const effectivePartnerId = deliveryPartner?.partnerId || provider?.partnerId || partnerId || userId;
    const matchIds = [effectivePartnerId, provider?._id?.toString(), deliveryPartner?._id?.toString(), userId].filter(Boolean);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [bookings, orders, payouts] = await Promise.all([
      Booking.find({
        $or: [
          { providerId: { $in: matchIds } },
          { providerProfileId: { $in: matchIds } },
          { "assignedPartner.id": { $in: matchIds } },
          ...(phoneVariants.length ? [{ providerPhone: { $in: phoneVariants } }] : []),
        ],
      })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean<any[]>(),
      Order.find({
        $or: [
          { "deliveryInfo.partnerId": { $in: matchIds } },
          { "assignedPartner.id": { $in: matchIds } },
          { "assignedPartner.partnerId": { $in: matchIds } },
          ...(phoneVariants.length ? [{ "deliveryInfo.partnerPhone": { $in: phoneVariants } }] : []),
        ],
      })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean<any[]>(),
      PayoutRequest.find({
        $or: [{ recipientId: effectivePartnerId }, { userId }],
      })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean<any[]>(),
    ]);

    const completedBookings = bookings.filter((b) => String(b.status).toUpperCase() === "COMPLETED");
    const deliveredOrders = orders.filter((o) => String(o.status).toUpperCase() === "DELIVERED");

    const todayBookingsEarnings = completedBookings
      .filter((b) => new Date(b.updatedAt || b.createdAt) >= startOfToday)
      .reduce((sum, b) => sum + Number(b.pricing?.providerEarnings ?? Math.round((b.pricing?.finalAmount || 0) * 0.85)), 0);

    const todayDeliveriesEarnings = deliveredOrders
      .filter((o) => new Date(o.deliveryInfo?.deliveredAt || o.updatedAt || o.createdAt) >= startOfToday)
      .length * 35;

    const pendingJob =
      bookings.find((b) => ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"].includes(String(b.status).toUpperCase())) ||
      null;

    const pendingDelivery =
      orders.find((o) =>
        ["RIDER_ASSIGNED", "ASSIGNED", "RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(
          String(o.status).toUpperCase()
        )
      ) || null;

    const totalTrips =
      (deliveryPartner?.totalDeliveries ?? 0) +
      (provider?.completedJobs ?? 0) ||
      completedBookings.length + deliveredOrders.length;

    return res.status(200).json({
      success: true,
      role,
      isRider,
      partner: {
        partnerId: effectivePartnerId,
        name: deliveryPartner?.name || provider?.name || user?.name || "Partner",
        phone: deliveryPartner?.phone || provider?.phone || user?.phoneNumber || "",
        isOnline: isRider ? Boolean(deliveryPartner?.isAvailable) : Boolean(provider?.isOnline),
        rating: Number(deliveryPartner?.rating ?? provider?.rating ?? 5.0),
        walletBalance: Number(deliveryPartner?.walletBalance ?? provider?.walletBalance ?? user?.walletBalance ?? 0),
        totalTrips,
        todayEarnings: todayBookingsEarnings + todayDeliveriesEarnings,
        skills: provider?.skills || [],
        vehicleType: deliveryPartner?.vehicleType || "",
        vehicleNumber: deliveryPartner?.vehicleNumber || "",
      },
      activeBooking: pendingJob,
      activeDelivery: pendingDelivery,
      history: [
        ...completedBookings.map((b) => ({
          kind: "BOOKING",
          id: b.bookingId || b._id,
          title: b.serviceTitle || b.serviceName || "Service Job",
          customerName: b.customerName,
          amount: b.pricing?.finalAmount || 0,
          earning: b.pricing?.providerEarnings ?? 0,
          paymentMethod: b.paymentMethod,
          paymentStatus: b.paymentStatus,
          status: b.status,
          date: b.updatedAt || b.createdAt,
        })),
        ...deliveredOrders.map((o) => ({
          kind: "DELIVERY",
          id: o.orderNumber || o.orderId || o._id,
          title: `Delivery: ${o.shopName} (${(o.items || []).length} items)`,
          customerName: o.customerName,
          amount: o.pricing?.total || 0,
          earning: 35,
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus,
          status: o.status,
          date: o.deliveryInfo?.deliveredAt || o.updatedAt || o.createdAt,
        })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
      payouts,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load partner dashboard" });
  }
});

/**
 * PUT /api/partner/availability
 * Persists Partner/Rider Online/Offline duty status to MongoDB
 */
router.put("/availability", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const isOnline = Boolean(req.body?.isOnline ?? req.body?.isAvailable);
    const partnerId = String(req.user?.assignedPartnerId || req.user?.providerId || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
    const variants = buildExactPhoneVariants(cleanPhone);

    const filter: any = {
      $or: [
        ...(partnerId ? [{ partnerId }] : []),
        ...(variants.length ? [{ phone: { $in: variants } }] : []),
      ],
    };

    if (filter.$or.length > 0) {
      await Promise.all([
        ProviderProfile.updateMany(filter, { $set: { isOnline } }).catch(() => {}),
        DeliveryPartner.updateMany(filter, { $set: { isAvailable: isOnline } }).catch(() => {}),
      ]);
    }
    if (req.user?.userId && /^[0-9a-fA-F]{24}$/.test(String(req.user.userId))) {
      await User.findByIdAndUpdate(req.user.userId, { $set: { isOnline } }).catch(() => {});
    }

    return res.status(200).json({ success: true, isOnline, message: isOnline ? "You are now ONLINE" : "You are now OFFLINE" });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update availability" });
  }
});

/**
 * POST /api/partner/payouts
 * Partner/Rider/Shop Owner submits a withdrawal / payout request
 */
router.post("/payouts", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const amount = Number(req.body?.amount);
    const { accountNumber, ifscCode, upiId, bankName, note } = req.body;

    if (!Number.isFinite(amount) || amount < 50) {
      return res.status(400).json({ success: false, message: "Minimum payout request amount is ₹50." });
    }

    const roleUpper = String(req.user?.role || "").toUpperCase();
    const recipientRole: "PROVIDER" | "RIDER" | "SHOP_OWNER" =
      roleUpper === "SHOP_OWNER"
        ? "SHOP_OWNER"
        : roleUpper === "INISHA_DELIVERY" || roleUpper === "SHOP_DELIVERY"
        ? "RIDER"
        : "PROVIDER";

    const partnerId = String(req.user?.assignedPartnerId || req.user?.providerId || req.user?.shopId || "");
    const userId = String(req.user?.userId || req.user?.id || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || "");
    const variants = buildExactPhoneVariants(cleanPhone);

    // Verify real wallet balance before creating payout request
    let currentBal = 0;
    let entityName = req.user?.name || "Partner";
    if (recipientRole === "RIDER") {
      const dp = await DeliveryPartner.findOne({
        $or: [...(partnerId ? [{ partnerId }] : []), ...(variants.length ? [{ phone: { $in: variants } }] : [])],
      });
      if (!dp) return res.status(404).json({ success: false, message: "Rider profile not found." });
      currentBal = dp.walletBalance || 0;
      entityName = dp.name;
      if (amount > currentBal) {
        return res.status(400).json({ success: false, message: `Insufficient wallet balance (₹${currentBal}).` });
      }
      dp.walletBalance = currentBal - amount;
      await dp.save();
    } else if (recipientRole === "PROVIDER") {
      const prov = await ProviderProfile.findOne({
        $or: [...(partnerId ? [{ partnerId }] : []), ...(variants.length ? [{ phone: { $in: variants } }] : [])],
      });
      if (!prov) return res.status(404).json({ success: false, message: "Partner profile not found." });
      currentBal = prov.walletBalance || 0;
      entityName = prov.name;
      if (amount > currentBal) {
        return res.status(400).json({ success: false, message: `Insufficient wallet balance (₹${currentBal}).` });
      }
      prov.walletBalance = currentBal - amount;
      await prov.save();
    }

    const requestId = `PAY-${Date.now().toString().slice(-6)}`;
    const payout = await PayoutRequest.create({
      requestId,
      recipientRole,
      recipientId: partnerId || userId,
      userId,
      name: entityName,
      phone: req.user?.phoneNumber || "",
      amount,
      bankDetails: {
        accountNumber: accountNumber || "",
        ifscCode: ifscCode || "",
        upiId: upiId || "",
        bankName: bankName || "",
      },
      status: "PENDING",
      note: note || "",
    });

    const io = req.app.get("io");
    await dispatchNotification({
      io,
      kind: "SYSTEM",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "PAYOUT_REQUEST",
      title: "New Partner Payout Request",
      message: `${entityName} requested a payout of ₹${amount} (${requestId}).`,
      referenceId: requestId,
      entityId: requestId,
      link: "/wallets",
      customerName: entityName,
      customerPhone: req.user?.phoneNumber || "",
      amount,
    });

    return res.status(201).json({
      success: true,
      message: `Payout request ${requestId} submitted for ₹${amount}.`,
      payout,
      remainingBalance: Math.max(0, currentBal - amount),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to request payout" });
  }
});

export default router;
