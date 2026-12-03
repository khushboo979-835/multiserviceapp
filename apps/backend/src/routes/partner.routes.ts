import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.middleware";
import { Booking } from "../models/Booking";
import Order from "../models/Order";
import Shop from "../models/Shop";
import { Partner } from "../models/Partner";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { User } from "../models/User";
import { PayoutRequest } from "../models/PayoutRequest";
import { dispatchNotification } from "../services/notification.service";
import { buildExactPhoneVariants, formatHumanServiceLabel, normalizePhoneLast10 } from "../utils/bookingLifecycle";
import {
  expireTimedOutOffers,
  haversineDistanceKm,
  isFakeOrDefaultCoordinate,
  reconcilePartnerActiveJobs,
  resolveOrHydratePartner,
} from "../services/partnerDispatch.service";

const router = Router();

const sanitizeBookingForPartner = (b: any, partnerCoords?: { lat: number; lng: number } | null) => {
  const obj = { ...b };
  // Partners must NEVER see the customer's verification OTP
  delete obj.otp;
  delete obj.startServiceOtp;
  const lat = Number(obj.selectedAddress?.latitude);
  const lng = Number(obj.selectedAddress?.longitude);
  const liveDistanceKm =
    partnerCoords && Number.isFinite(lat) && Number.isFinite(lng) && !isFakeOrDefaultCoordinate(lat, lng)
      ? haversineDistanceKm(partnerCoords.lat, partnerCoords.lng, lat, lng)
      : null;

  return {
    ...obj,
    kind: "BOOKING" as const,
    id: obj.bookingId || String(obj._id),
    bookingId: obj.bookingId || String(obj._id),
    readableTitle: formatHumanServiceLabel(obj.serviceTitle || obj.serviceName || obj.categoryName || obj.categoryId) || "Service Job",
    liveDistanceKm,
    remainingOfferSeconds: obj.offerExpiresAt
      ? Math.max(0, Math.ceil((new Date(obj.offerExpiresAt).getTime() - Date.now()) / 1000))
      : null,
  };
};

const sanitizeOrderForPartner = (
  o: any,
  shopMap: Map<string, any>,
  partnerCoords?: { lat: number; lng: number } | null
) => {
  const obj = { ...o };
  if (obj.deliveryInfo) {
    obj.deliveryInfo = { ...obj.deliveryInfo };
    // Riders must NEVER see the customer's delivery OTP
    delete obj.deliveryInfo.deliveryOtp;
  }
  const shop = shopMap.get(obj.shopId);
  const shopCoords = shop?.location?.coordinates?.length === 2 ? shop.location.coordinates : null;
  const dropCoords = obj.deliveryAddress?.coordinates?.length === 2 ? obj.deliveryAddress.coordinates : null;
  const pickupDistanceKm =
    partnerCoords && shopCoords
      ? haversineDistanceKm(partnerCoords.lat, partnerCoords.lng, Number(shopCoords[1]), Number(shopCoords[0]))
      : null;

  return {
    ...obj,
    kind: "ORDER" as const,
    id: obj.orderId || obj.orderNumber || String(obj._id),
    orderId: obj.orderId || String(obj._id),
    orderNumber: obj.orderNumber || obj.orderId || String(obj._id),
    pickupShop: shop
      ? {
          shopId: shop.shopId,
          name: shop.name,
          phone: shop.phone || "",
          address: [shop.address?.street, shop.address?.city, shop.address?.pincode].filter(Boolean).join(", "),
          latitude: shopCoords ? Number(shopCoords[1]) : null,
          longitude: shopCoords ? Number(shopCoords[0]) : null,
        }
      : {
          shopId: obj.shopId,
          name: obj.shopName || "Partner Shop",
          phone: "",
          address: "",
          latitude: null,
          longitude: null,
        },
    dropLocation: {
      customerName: obj.customerName || "Customer",
      customerPhone: obj.customerPhone || obj.deliveryAddress?.phone || "",
      address: [obj.deliveryAddress?.street, obj.deliveryAddress?.landmark, obj.deliveryAddress?.city, obj.deliveryAddress?.pincode]
        .filter(Boolean)
        .join(", "),
      latitude: dropCoords ? Number(dropCoords[1]) : null,
      longitude: dropCoords ? Number(dropCoords[0]) : null,
    },
    pickupDistanceKm,
    riderEarning: 35,
    codAmountToCollect: obj.paymentMethod === "COD" && obj.paymentStatus !== "COMPLETED" ? Number(obj.pricing?.total || 0) : 0,
    remainingOfferSeconds: obj.offerExpiresAt
      ? Math.max(0, Math.ceil((new Date(obj.offerExpiresAt).getTime() - Date.now()) / 1000))
      : null,
  };
};

async function loadPartnerDashboardData(req: AuthenticatedRequest) {
  const role = String(req.user?.role || "").toUpperCase();
  const userId = String(req.user?.id || req.user?.userId || "");
  const partnerIdClaim = String(req.user?.assignedPartnerId || req.user?.providerId || "");
  const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
  const phoneVariants = buildExactPhoneVariants(cleanPhone);

  // Best-effort sweep expired offers before reading active/offered queues
  await expireTimedOutOffers(req.app.get("io")).catch(() => {});

  const partnerDoc = await resolveOrHydratePartner(partnerIdClaim || userId, cleanPhone);
  if (partnerDoc?.partnerId) {
    await reconcilePartnerActiveJobs(partnerDoc.partnerId);
  }
  const freshPartner = partnerDoc?.partnerId
    ? await Partner.findOne({ partnerId: partnerDoc.partnerId, isDeleted: { $ne: true } }).lean<any>()
    : null;

  const effectivePartnerId = freshPartner?.partnerId || partnerIdClaim || userId;
  const isRider = freshPartner ? freshPartner.type === "DELIVERY_RIDER" : role === "INISHA_DELIVERY" || role === "SHOP_DELIVERY";
  const matchIds = Array.from(
    new Set([effectivePartnerId, freshPartner?._id?.toString(), partnerDoc?.legacyProviderProfileId, partnerDoc?.legacyDeliveryPartnerId, userId].filter(Boolean))
  );

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [bookings, orders, payouts, user] = await Promise.all([
    Booking.find({
      $or: [
        { providerId: { $in: matchIds } },
        { providerProfileId: { $in: matchIds } },
        { "assignedPartner.partnerId": { $in: matchIds } },
        { "assignedPartner.id": { $in: matchIds } },
        ...(phoneVariants.length ? [{ providerPhone: { $in: phoneVariants } }] : []),
      ],
    })
      .sort({ scheduledDate: 1, createdAt: 1 })
      .limit(100)
      .lean<any[]>(),
    Order.find({
      $or: [
        { "deliveryInfo.partnerId": { $in: matchIds } },
        { "assignedPartner.partnerId": { $in: matchIds } },
        { "assignedPartner.id": { $in: matchIds } },
        ...(phoneVariants.length ? [{ "deliveryInfo.partnerPhone": { $in: phoneVariants } }] : []),
      ],
    })
      .sort({ createdAt: 1 })
      .limit(100)
      .lean<any[]>(),
    PayoutRequest.find({
      $or: [{ recipientId: effectivePartnerId }, ...(userId ? [{ userId }] : [])],
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean<any[]>(),
    userId && /^[0-9a-fA-F]{24}$/.test(userId) ? User.findById(userId).lean<any>() : Promise.resolve(null),
  ]);

  const shopIds = Array.from(new Set(orders.map((o) => o.shopId).filter(Boolean)));
  const shops = shopIds.length > 0 ? await Shop.find({ shopId: { $in: shopIds } }).lean<any[]>() : [];
  const shopMap = new Map<string, any>(shops.map((s) => [s.shopId, s]));

  const pCoordsArr = freshPartner?.currentLocation?.coordinates;
  const partnerCoords =
    Array.isArray(pCoordsArr) && pCoordsArr.length === 2 && !isFakeOrDefaultCoordinate(Number(pCoordsArr[1]), Number(pCoordsArr[0]))
      ? { lat: Number(pCoordsArr[1]), lng: Number(pCoordsArr[0]) }
      : null;

  const offeredBookings = bookings
    .filter((b) => String(b.status).toUpperCase() === "ASSIGNED")
    .map((b) => sanitizeBookingForPartner(b, partnerCoords));

  const offeredOrders = orders
    .filter((o) => String(o.status).toUpperCase() === "RIDER_ASSIGNED")
    .map((o) => sanitizeOrderForPartner(o, shopMap, partnerCoords));

  const activeBookings = bookings
    .filter((b) => ["ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"].includes(String(b.status).toUpperCase()))
    .map((b) => sanitizeBookingForPartner(b, partnerCoords));

  const activeOrders = orders
    .filter((o) => ["RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(String(o.status).toUpperCase()))
    .map((o) => sanitizeOrderForPartner(o, shopMap, partnerCoords));

  const completedBookings = bookings.filter((b) => String(b.status).toUpperCase() === "COMPLETED");
  const deliveredOrders = orders.filter((o) => String(o.status).toUpperCase() === "DELIVERED");

  const todayBookingsEarnings = completedBookings
    .filter((b) => new Date(b.updatedAt || b.createdAt) >= startOfToday)
    .reduce((sum, b) => sum + Number(b.pricing?.providerEarnings ?? 0), 0);

  const todayDeliveriesEarnings =
    deliveredOrders.filter((o) => new Date(o.deliveryInfo?.deliveredAt || o.updatedAt || o.createdAt) >= startOfToday).length * 35;

  const history = [
    ...completedBookings.map((b) => ({
      kind: "BOOKING",
      id: b.bookingId || String(b._id),
      title: formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryName) || "Service Job",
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
      id: o.orderNumber || o.orderId || String(o._id),
      title: `Delivery: ${o.shopName} (${(o.items || []).length} items)`,
      customerName: o.customerName,
      amount: o.pricing?.total || 0,
      earning: 35,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      status: o.status,
      date: o.deliveryInfo?.deliveredAt || o.updatedAt || o.createdAt,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const totalTrips = Number(freshPartner?.completedJobs ?? 0) || completedBookings.length + deliveredOrders.length;

  return {
    role,
    isRider,
    partner: {
      partnerId: effectivePartnerId,
      type: freshPartner?.type || (isRider ? "DELIVERY_RIDER" : "TECHNICIAN"),
      name: freshPartner?.name || user?.name || "Partner",
      phone: freshPartner?.formattedPhone || (freshPartner?.phone ? `+91${freshPartner.phone}` : user?.phoneNumber || ""),
      isOnline: Boolean(freshPartner?.isOnline),
      isVerified: Boolean(freshPartner?.isVerified ?? true),
      isBlocked: Boolean(freshPartner?.isBlocked),
      rating: Number(freshPartner?.rating ?? 5.0),
      walletBalance: Number(freshPartner?.walletBalance ?? user?.walletBalance ?? 0),
      totalTrips,
      todayEarnings: todayBookingsEarnings + todayDeliveriesEarnings,
      activeJobCount: Number(freshPartner?.activeJobCount ?? activeBookings.length + activeOrders.length + offeredBookings.length + offeredOrders.length),
      maxActiveJobs: Number(freshPartner?.maxActiveJobs ?? (isRider ? 3 : 1)),
      serviceCategories: freshPartner?.serviceCategories || [],
      skills: freshPartner?.skills || [],
      vehicleType: freshPartner?.vehicleType || "",
      vehicleNumber: freshPartner?.vehicleNumber || "",
      locationUpdatedAt: freshPartner?.currentLocation?.updatedAt || null,
    },
    offeredJobs: [...offeredBookings, ...offeredOrders],
    activeJobs: [...activeBookings, ...activeOrders],
    activeBooking: activeBookings[0] || offeredBookings[0] || null,
    activeDelivery: activeOrders[0] || offeredOrders[0] || null,
    history,
    payouts,
  };
}

/**
 * GET /api/partner/me
 */
router.get("/me", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = String(req.user?.role || "").toUpperCase();
    if (!["PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY", "ADMIN"].includes(role)) {
      return res.status(403).json({ success: false, message: "Partner or Rider role required." });
    }
    const data = await loadPartnerDashboardData(req);
    return res.status(200).json({ success: true, ...data });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load partner dashboard" });
  }
});

/**
 * GET /api/partner/jobs?status=offered|active|history
 */
router.get("/jobs", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = String(req.user?.role || "").toUpperCase();
    if (!["PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY", "ADMIN"].includes(role)) {
      return res.status(403).json({ success: false, message: "Partner or Rider role required." });
    }
    const data = await loadPartnerDashboardData(req);
    const filterStatus = String(req.query.status || "all").toLowerCase();

    let jobs: any[] = [];
    if (filterStatus === "offered") jobs = data.offeredJobs;
    else if (filterStatus === "active") jobs = data.activeJobs;
    else if (filterStatus === "history") jobs = data.history;
    else jobs = [...data.offeredJobs, ...data.activeJobs];

    return res.status(200).json({
      success: true,
      partner: data.partner,
      offeredJobs: data.offeredJobs,
      activeJobs: data.activeJobs,
      jobs,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load partner jobs" });
  }
});

/**
 * PUT /api/partner/availability
 */
router.put("/availability", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const isOnline = Boolean(req.body?.isOnline ?? req.body?.isAvailable);
    const confirmActiveOffline = Boolean(req.body?.confirmActiveOffline);
    const partnerId = String(req.user?.assignedPartnerId || req.user?.providerId || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
    const partner = await resolveOrHydratePartner(partnerId, cleanPhone);

    if (!isOnline && partner && Number(partner.activeJobCount || 0) > 0 && !confirmActiveOffline) {
      return res.status(409).json({
        success: false,
        code: "ACTIVE_JOBS_EXIST",
        activeJobCount: partner.activeJobCount,
        message: `You currently have ${partner.activeJobCount} active/offered job(s). Complete or reject them before going offline.`,
      });
    }

    if (partner) {
      await Partner.updateOne({ _id: partner._id }, { $set: { isOnline } });
    }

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
 * POST /api/partner/location
 * Saves partner's live GPS on Partner record (no broadcast; active job fanout happens on telemetry endpoints)
 */
router.post("/location", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const lat = Number(req.body?.latitude);
    const lng = Number(req.body?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || isFakeOrDefaultCoordinate(lat, lng)) {
      return res.status(400).json({ success: false, message: "Valid non-placeholder latitude and longitude required." });
    }

    const partnerId = String(req.user?.assignedPartnerId || req.user?.providerId || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
    const partner = await resolveOrHydratePartner(partnerId, cleanPhone);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner profile not found." });
    }

    const now = new Date();
    await Partner.updateOne(
      { _id: partner._id },
      { $set: { currentLocation: { type: "Point", coordinates: [lng, lat], updatedAt: now } } }
    );
    return res.status(200).json({ success: true, updatedAt: now.toISOString() });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update location" });
  }
});

/**
 * POST /api/partner/payouts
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

    const partner = await resolveOrHydratePartner(partnerId, cleanPhone);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner profile not found." });
    }

    // Atomic wallet balance deduction to prevent concurrent overdrafts
    const updatedPartner = await Partner.findOneAndUpdate(
      { _id: partner._id, walletBalance: { $gte: amount } },
      { $inc: { walletBalance: -amount } },
      { new: true }
    );
    if (!updatedPartner) {
      return res.status(400).json({
        success: false,
        message: `Insufficient wallet balance (₹${partner.walletBalance || 0}).`,
      });
    }

    const entityName = updatedPartner.name || req.user?.name || "Partner";
    const requestId = `PAY-${Date.now().toString().slice(-6)}`;
    const payout = await PayoutRequest.create({
      requestId,
      recipientRole,
      recipientId: updatedPartner.partnerId || partnerId || userId,
      userId,
      name: entityName,
      phone: req.user?.phoneNumber || updatedPartner.formattedPhone || "",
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
      remainingBalance: updatedPartner.walletBalance,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to request payout" });
  }
});

export default router;
