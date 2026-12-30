import { Router, Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { User } from "../models/User";
import { ProviderProfile } from "../models/ProviderProfile";
import { Booking } from "../models/Booking";
import { Service } from "../models/Service";
import { CategoryModel } from "../models/Category";
import Product from "../models/Product";
import { BannerModel } from "../models/Banner";
import { AdBannerModel } from "../models/AdBanner";
import { Dispute } from "../models/Dispute";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { AdminSettings } from "../models/AdminSettings";
import { MobileRepair, DEFAULT_MOBILE_REPAIRS, ensureDefaultMobileRepairs } from "../models/MobileRepair";
import { Notification } from "../models/Notification";
import Shop from "../models/Shop";
import Order from "../models/Order";
import { approveOrder, assignDeliveryPartner, unassignDeliveryPartner } from "../controllers/order.controller";
import { approveBooking, assignPartnerToBooking, unassignPartnerFromBooking, getAllBookings } from "../controllers/booking.controller";
import { Partner } from "../models/Partner";
import adminPartnerRoutes from "./adminPartner.routes";
import {
  estimateEtaMinutes,
  getValidPartnerLocation,
  haversineDistanceKm,
  isFakeOrDefaultCoordinate,
  isRecentLocation,
} from "../services/partnerDispatch.service";
import { constantTimeStringEqual, createAdminToken, requireAdmin } from "../middleware/adminAuth";
import {
  buildExactPhoneVariants,
  formatHumanServiceLabel,
  normalizePhoneLast10,
} from "../utils/bookingLifecycle";
import { hashPasswordSalted, generateTemporaryPassword } from "../utils/password";
import { PayoutRequest } from "../models/PayoutRequest";

const router = Router();

/**
 * 1. Admin Login
 * POST /api/admin/login
 */
router.post("/login", async (req: Request, res: Response) => {
  try {
    const { username, email, password } = req.body;
    const identifier = String(username || email || "").trim().toLowerCase();
    const pass = String(password || "");
    const configuredUsername = process.env.ADMIN_USERNAME?.trim().toLowerCase();
    const configuredPassword = process.env.ADMIN_PASSWORD;

    if (!configuredUsername || !configuredPassword) {
      return res.status(503).json({
        success: false,
        message: "Admin login is not configured on the server",
      });
    }

    if (
      !constantTimeStringEqual(identifier, configuredUsername) ||
      !constantTimeStringEqual(pass, configuredPassword)
    ) {
      return res.status(401).json({ success: false, message: "Invalid admin credentials" });
    }

    const token = createAdminToken();
    if (!token) {
      return res.status(503).json({
        success: false,
        message: "Admin token signing is not configured on the server",
      });
    }

    return res.status(200).json({
      success: true,
      token,
      admin: { name: "Inisha Super Admin", email: configuredUsername, role: "ADMIN" },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.use(requireAdmin);

/**
 * 2. Real-Time Overview Metrics from multiserviceapp database
 * GET /api/admin/metrics
 */
router.get("/metrics", async (req: Request, res: Response) => {
  try {
    const totalCustomers = await User.countDocuments({ role: "CUSTOMER" });
    const totalProviders = await ProviderProfile.countDocuments();
    const liveProviders = await ProviderProfile.countDocuments({ isOnline: true });
    const totalDeliveryPartners = await DeliveryPartner.countDocuments();
    const liveDeliveryPartners = await DeliveryPartner.countDocuments({ isAvailable: true });
    const totalBookings = await Booking.countDocuments();
    const activeBookings = await Booking.countDocuments({
      status: {
        $in: ["PENDING", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "APPROVED", "ASSIGNED", "PENDING_PROVIDER", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"],
      },
    });

    const totalOrders = await Order.countDocuments();
    const activeOrders = await Order.countDocuments({
      status: {
        $in: ["PENDING", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "APPROVED", "ASSIGNED", "PREPARING", "PACKED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
      },
    });

    // Real GMV Calculation from completed bookings & delivered orders
    const successfulBookings = await Booking.find({
      status: { $in: ["SUCCESS", "COMPLETED"] },
    });
    const bookingGmv = successfulBookings.reduce(
      (sum, b) => sum + (b.pricing?.finalAmount || 0),
      0
    );

    const successfulOrders = await Order.find({
      status: "DELIVERED",
    });
    const orderGmv = successfulOrders.reduce(
      (sum, o) => sum + (o.pricing?.total || 0),
      0
    );

    const totalGMV = bookingGmv + orderGmv;
    const totalPartners = totalProviders + totalDeliveryPartners;
    const onlinePartners = liveProviders + liveDeliveryPartners;

    return res.status(200).json({
      success: true,
      metrics: {
        totalCustomers,
        totalProviders: totalPartners,
        liveProviders: onlinePartners,
        totalBookings,
        activeBookings,
        totalOrders,
        activeOrders,
        totalGMV,
        platformEarnings: Math.round(totalGMV * 0.15),
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2b. Comprehensive Real Dashboard Stats
 * GET /api/admin/dashboard-stats
 */
router.get("/dashboard-stats", async (req: Request, res: Response) => {
  try {
    const totalCustomers = await User.countDocuments({ role: "CUSTOMER" });
    const totalProviders = await ProviderProfile.countDocuments();
    const liveProviders = await ProviderProfile.countDocuments({ isOnline: true });
    const totalDeliveryPartners = await DeliveryPartner.countDocuments();
    const liveDeliveryPartners = await DeliveryPartner.countDocuments({ isAvailable: true });

    const totalPartners = totalProviders + totalDeliveryPartners;
    const onlinePartners = liveProviders + liveDeliveryPartners;

    const totalBookings = await Booking.countDocuments();
    const activeBookings = await Booking.countDocuments({
      status: {
        $in: ["PENDING", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "APPROVED", "ASSIGNED", "PENDING_PROVIDER", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"],
      },
    });

    const totalOrders = await Order.countDocuments();
    const activeOrders = await Order.countDocuments({
      status: {
        $in: ["PENDING", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "APPROVED", "ASSIGNED", "PREPARING", "PACKED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"],
      },
    });

    const successfulBookings = await Booking.find({
      status: { $in: ["SUCCESS", "COMPLETED"] },
    });
    const bookingGmv = successfulBookings.reduce(
      (sum, b) => sum + (b.pricing?.finalAmount || 0),
      0
    );

    const successfulOrders = await Order.find({
      status: "DELIVERED",
    });
    const orderGmv = successfulOrders.reduce(
      (sum, o) => sum + (o.pricing?.total || 0),
      0
    );

    const totalGMV = bookingGmv + orderGmv;
    const platformEarnings = Math.round(totalGMV * 0.15);

    return res.status(200).json({
      success: true,
      metrics: {
        totalCustomers,
        totalPartners,
        onlinePartners,
        totalBookings,
        activeBookings,
        totalOrders,
        activeOrders,
        totalGMV,
        platformEarnings,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2b-2. Full Real-Time Analytics & Category Aggregations
 * GET /api/admin/analytics
 */
router.get("/analytics", async (req: Request, res: Response) => {
  try {
    const rawRange = String(req.query.range || "ALL").toUpperCase();
    let dateFilter: Record<string, any> = {};
    const now = Date.now();
    if (rawRange === "7D") dateFilter = { createdAt: { $gte: new Date(now - 7 * 86400000) } };
    else if (rawRange === "30D") dateFilter = { createdAt: { $gte: new Date(now - 30 * 86400000) } };
    else if (rawRange === "90D") dateFilter = { createdAt: { $gte: new Date(now - 90 * 86400000) } };
    else if (rawRange === "1Y") dateFilter = { createdAt: { $gte: new Date(now - 365 * 86400000) } };

    const [
      allUsers,
      allOrders,
      allBookings,
      allShops,
      totalProviders,
      liveProviders,
      totalDeliveryPartners,
      liveDeliveryPartners,
      totalProducts,
      inStockProducts,
      totalCategories,
      totalServices,
      activeCoupons,
      activeBanners,
      activeAds,
      openDisputes,
      pendingPayouts,
    ] = await Promise.all([
      User.find({}, { role: 1, isVerified: 1, city: 1 }),
      Order.find(dateFilter, { status: 1, shopId: 1, shopName: 1, pricing: 1, deliveryAddress: 1, createdAt: 1 }),
      Booking.find(dateFilter, { status: 1, categoryId: 1, subcategoryId: 1, serviceName: 1, serviceTitle: 1, pricing: 1, selectedAddress: 1, createdAt: 1 }),
      Shop.find({}, { shopId: 1, category: 1, vertical: 1, name: 1, isActive: 1, isApproved: 1, isBlocked: 1, kycStatus: 1, openingHours: 1, address: 1, totalOrders: 1, rating: 1 }),
      ProviderProfile.countDocuments(),
      ProviderProfile.countDocuments({ isOnline: true }),
      DeliveryPartner.countDocuments(),
      DeliveryPartner.countDocuments({ isAvailable: true }),
      Product.countDocuments(),
      Product.countDocuments({ inStock: true }),
      CategoryModel.countDocuments({ isActive: { $ne: false } }),
      Service.countDocuments({ isActive: { $ne: false } }),
      Coupon.countDocuments({ isActive: true, expiresAt: { $gte: new Date() } }),
      BannerModel.countDocuments({ isActive: true }),
      AdBannerModel.countDocuments({ isActive: true }),
      Dispute.countDocuments({ status: { $in: ["OPEN", "UNDER_REVIEW"] } }),
      PayoutRequest.countDocuments({ status: "PENDING" }),
    ]);

    const customerUsers = allUsers.filter((u) => u.role === "CUSTOMER");
    const verifiedUsersCount = allUsers.filter((u) => u.isVerified !== false).length;

    // Shop category map for Order classification
    const shopCategoryMap = new Map<string, string>();
    allShops.forEach((s) => {
      shopCategoryMap.set(s.shopId, s.category);
    });

    const isAwaiting = (st: string) =>
      ["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED"].includes(String(st || "").toUpperCase());
    const isApprovedActive = (st: string) =>
      ["APPROVED", "ASSIGNED", "ACCEPTED", "PREPARING", "PACKED", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"].includes(String(st || "").toUpperCase());
    const isDeliveredOrDone = (st: string) =>
      ["DELIVERED", "COMPLETED", "SUCCESS"].includes(String(st || "").toUpperCase());
    const isCancelled = (st: string) =>
      ["CANCELLED", "REJECTED"].includes(String(st || "").toUpperCase());

    let ordersAwaiting = 0;
    let ordersApprovedActive = 0;
    let ordersDelivered = 0;
    let ordersCancelled = 0;
    let orderGmv = 0;
    let foodOrdersCount = 0;
    let foodRevenue = 0;
    let groceryOrdersCount = 0;
    let groceryRevenue = 0;
    let storeOrdersCount = 0;
    let storeRevenue = 0;
    const cityCounts = new Map<string, number>();

    allOrders.forEach((o) => {
      const st = String(o.status || "");
      const amt = Number(o.pricing?.total || 0);
      if (isAwaiting(st)) ordersAwaiting++;
      else if (isApprovedActive(st)) ordersApprovedActive++;
      else if (isDeliveredOrDone(st)) ordersDelivered++;
      else if (isCancelled(st)) ordersCancelled++;

      if (!isCancelled(st)) {
        orderGmv += amt;
      }

      const shopCat = shopCategoryMap.get(o.shopId) || "";
      if (shopCat === "RESTAURANT" || shopCat === "SWEETS_BAKERY" || /sweet|biryani|restaurant|food|chaat/i.test(o.shopName || "")) {
        foodOrdersCount++;
        if (!isCancelled(st)) foodRevenue += amt;
      } else if (shopCat === "GROCERY" || /grocery|mart/i.test(o.shopName || "")) {
        groceryOrdersCount++;
        if (!isCancelled(st)) groceryRevenue += amt;
      } else {
        storeOrdersCount++;
        if (!isCancelled(st)) storeRevenue += amt;
      }

      const city = o.deliveryAddress?.city || "Bhagalpur";
      cityCounts.set(city, (cityCounts.get(city) || 0) + 1);
    });

    let bookingsAwaiting = 0;
    let bookingsApprovedActive = 0;
    let bookingsCompleted = 0;
    let bookingsCancelled = 0;
    let bookingGmv = 0;
    let beautyParlourCount = 0;
    let beautyRevenue = 0;
    let mobileRepairCount = 0;
    let mobileRevenue = 0;
    let homeServiceCount = 0;
    let homeRevenue = 0;

    allBookings.forEach((b) => {
      const st = String(b.status || "");
      const amt = Number(b.pricing?.finalAmount || 0);
      if (isAwaiting(st)) bookingsAwaiting++;
      else if (isApprovedActive(st)) bookingsApprovedActive++;
      else if (isDeliveredOrDone(st)) bookingsCompleted++;
      else if (isCancelled(st)) bookingsCancelled++;

      if (!isCancelled(st)) {
        bookingGmv += amt;
      }

      const label = `${b.categoryId || ""} ${b.subcategoryId || ""} ${b.serviceName || ""} ${b.serviceTitle || ""}`.toLowerCase();
      if (/beauty|parlour|salon|groom|facial|wax|hair|mehndi|makeup|bridal/.test(label)) {
        beautyParlourCount++;
        if (!isCancelled(st)) beautyRevenue += amt;
      } else if (/mobile|phone|screen|battery|repair/.test(label)) {
        mobileRepairCount++;
        if (!isCancelled(st)) mobileRevenue += amt;
      } else {
        homeServiceCount++;
        if (!isCancelled(st)) homeRevenue += amt;
      }
    });

    const totalGMV = orderGmv + bookingGmv;
    const platformEarnings = Math.round(totalGMV * 0.15);
    const totalCombinedOrders = allOrders.length + allBookings.length;

    const cityDistribution = Array.from(cityCounts.entries()).map(([city, orders]) => ({
      city,
      orders,
      share: totalOrdersShare(orders, allOrders.length),
    }));

    const approvedShopsList = allShops.filter((s: any) => s.kycStatus === "APPROVED" && s.isApproved !== false && !s.isBlocked);
    const openShopsList = approvedShopsList.filter((s: any) => s.isActive !== false && s.openingHours?.isOpen !== false);
    const pendingKycShopsList = allShops.filter((s: any) => s.kycStatus === "PENDING" || (!s.isApproved && s.kycStatus !== "REJECTED"));
    const blockedShopsList = allShops.filter((s: any) => s.isBlocked === true);
    const foodShopsCount = allShops.filter((s: any) => s.vertical === "FOOD" || ["RESTAURANT", "SWEETS_BAKERY"].includes(String(s.category || ""))).length;
    const groceryShopsCount = allShops.filter((s: any) => s.vertical === "GROCERY" || s.category === "GROCERY").length;
    const storeShopsCount = Math.max(0, allShops.length - foodShopsCount - groceryShopsCount);

    const shopsSummary = allShops.map((s: any) => ({
      shopId: s.shopId,
      name: s.name,
      category: s.category,
      vertical: s.vertical || (s.category === "GROCERY" ? "GROCERY" : ["RESTAURANT", "SWEETS_BAKERY"].includes(s.category) ? "FOOD" : "STORE"),
      city: s.address?.city || "",
      isOpen: s.openingHours?.isOpen !== false,
      isActive: s.isActive !== false,
      isApproved: s.isApproved !== false,
      isBlocked: s.isBlocked === true,
      kycStatus: s.kycStatus || (s.isApproved ? "APPROVED" : "PENDING"),
      totalOrders: Number(s.totalOrders || 0),
      rating: Number(s.rating || 0),
    }));

    return res.status(200).json({
      success: true,
      range: rawRange,
      analytics: {
        totalUsers: allUsers.length,
        totalCustomers: customerUsers.length,
        verifiedUsers: verifiedUsersCount,
        totalRevenue: totalGMV,
        totalGMV,
        platformEarnings,
        activePartnersCount: liveProviders + liveDeliveryPartners,
        totalPartnersCount: totalProviders + totalDeliveryPartners,
        shopsBreakdown: {
          totalShops: allShops.length,
          approvedShops: approvedShopsList.length,
          openShops: openShopsList.length,
          pendingKycShops: pendingKycShopsList.length,
          blockedShops: blockedShopsList.length,
          foodShops: foodShopsCount,
          groceryShops: groceryShopsCount,
          storeShops: storeShopsCount,
        },
        catalogBreakdown: {
          totalProducts,
          inStockProducts,
          totalCategories,
          totalServices,
          activeCoupons,
          activeBanners,
          activeAds,
          openDisputes,
          pendingPayouts,
        },
        shopsSummary,
        ordersBreakdown: {
          total: totalCombinedOrders,
          storeTotal: allOrders.length,
          bookingsTotal: allBookings.length,
          awaitingApproval: ordersAwaiting + bookingsAwaiting,
          approvedActive: ordersApprovedActive + bookingsApprovedActive,
          delivered: ordersDelivered + bookingsCompleted,
          cancelled: ordersCancelled + bookingsCancelled,
        },
        categoryBreakdown: {
          foodOrders: foodOrdersCount,
          groceryOrders: groceryOrdersCount,
          storeOrders: storeOrdersCount,
          beautyParlourBookings: beautyParlourCount,
          mobileRepairBookings: mobileRepairCount,
          homeServiceBookings: homeServiceCount,
        },
        categoryPerformance: [
          { name: "Food & Sweets Orders", orders: foodOrdersCount, revenue: foodRevenue },
          { name: "Grocery & Essentials", orders: groceryOrdersCount, revenue: groceryRevenue },
          { name: "Inisha Store & Electronics", orders: storeOrdersCount, revenue: storeRevenue },
          { name: "Beauty Parlour & Salon", orders: beautyParlourCount, revenue: beautyRevenue },
          { name: "Mobile Doorstep Repair", orders: mobileRepairCount, revenue: mobileRevenue },
          { name: "Home & Appliance Services", orders: homeServiceCount, revenue: homeRevenue },
        ],
        cityDistribution,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

function totalOrdersShare(count: number, total: number): string {
  if (!total) return "0%";
  return `${Math.round((count / total) * 100)}%`;
}

/**
 * 2c. Real-Time Admin Notifications List (Separated by BOOKING / ORDER)
 * GET /api/admin/notifications
 */
router.get("/notifications", async (req: Request, res: Response) => {
  try {
    const kindParam = String(req.query.kind || "").toUpperCase();
    const baseFilter: any = {
      $or: [{ recipientRole: "ADMIN" }, { recipientRole: { $exists: false } }],
    };
    const listFilter: any = { ...baseFilter };
    if (kindParam === "BOOKING" || kindParam === "ORDER") {
      listFilter.kind = kindParam;
    }

    const notifications = await Notification.find(listFilter).sort({ createdAt: -1 }).limit(80);
    const [unreadCount, bookingUnreadCount, orderUnreadCount] = await Promise.all([
      Notification.countDocuments({ ...baseFilter, isRead: false }),
      Notification.countDocuments({ ...baseFilter, kind: "BOOKING", isRead: false }),
      Notification.countDocuments({ ...baseFilter, kind: "ORDER", isRead: false }),
    ]);

    return res.status(200).json({
      success: true,
      unreadCount,
      bookingUnreadCount,
      orderUnreadCount,
      count: notifications.length,
      notifications,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2d. Mark single notification as read
 * PUT /api/admin/notifications/:id/read
 */
router.put("/notifications/:id/read", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await Notification.findByIdAndUpdate(id, { isRead: true });
    const baseFilter: any = {
      $or: [{ recipientRole: "ADMIN" }, { recipientRole: { $exists: false } }],
    };
    const [unreadCount, bookingUnreadCount, orderUnreadCount] = await Promise.all([
      Notification.countDocuments({ ...baseFilter, isRead: false }),
      Notification.countDocuments({ ...baseFilter, kind: "BOOKING", isRead: false }),
      Notification.countDocuments({ ...baseFilter, kind: "ORDER", isRead: false }),
    ]);
    return res.status(200).json({ success: true, unreadCount, bookingUnreadCount, orderUnreadCount });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2e. Mark all notifications (or by kind) as read
 * PUT /api/admin/notifications/mark-all-read
 */
router.put("/notifications/mark-all-read", async (req: Request, res: Response) => {
  try {
    const kindParam = String(req.query.kind || req.body?.kind || "").toUpperCase();
    const baseFilter: any = {
      $or: [{ recipientRole: "ADMIN" }, { recipientRole: { $exists: false } }],
    };
    const filter: any = { ...baseFilter, isRead: false };
    if (kindParam === "BOOKING" || kindParam === "ORDER") {
      filter.kind = kindParam;
    }
    await Notification.updateMany(filter, { isRead: true });
    const [unreadCount, bookingUnreadCount, orderUnreadCount] = await Promise.all([
      Notification.countDocuments({ ...baseFilter, isRead: false }),
      Notification.countDocuments({ ...baseFilter, kind: "BOOKING", isRead: false }),
      Notification.countDocuments({ ...baseFilter, kind: "ORDER", isRead: false }),
    ]);
    return res.status(200).json({ success: true, unreadCount, bookingUnreadCount, orderUnreadCount });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2f. All Marketplace Orders for Admin
 * GET /api/admin/orders
 */
router.get("/orders", async (req: Request, res: Response) => {
  try {
    const orders = await Order.find().sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2g. Admin Approve/Reject Order
 * PUT /api/admin/orders/:id/approve
 */
router.put("/orders/:id/approve", approveOrder);

/**
 * 2h. Admin Assign Delivery Partner to Order
 * POST /api/admin/orders/:id/assign-partner
 */
router.post("/orders/:id/assign-partner", assignDeliveryPartner);
router.post("/orders/:id/unassign-partner", unassignDeliveryPartner);

/**
 * 2i. All Bookings for Admin (Readable service titles & timelines)
 * GET /api/admin/bookings
 */
router.get("/bookings", getAllBookings);

/**
 * 2j. Admin Approve/Reject Booking
 * PUT /api/admin/bookings/:id/approve
 */
router.put("/bookings/:id/approve", approveBooking);

/**
 * 2k. Admin Assign Partner to Booking
 * POST /api/admin/bookings/:id/assign-partner
 */
router.post("/bookings/:id/assign-partner", assignPartnerToBooking);
router.post("/bookings/:id/unassign-partner", unassignPartnerFromBooking);

// Mount unified Partner, Typed Fleet, and Live Dispatch Board routes
router.use(adminPartnerRoutes);

/**
 * 3. Live Operations & Dispatch Feed
 * GET /api/admin/bookings/live
 */
router.get("/bookings/live", async (req: Request, res: Response) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(25);
    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings: bookings.map((b) => ({
        id: b._id,
        bookingId: b.bookingId || `BK-${b._id.toString().slice(-6).toUpperCase()}`,
        customerName: b.customerName,
        customerPhone: b.customerPhone,
        serviceTitle: formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryName || b.categoryId) || "Service Booking",
        category: formatHumanServiceLabel(b.categoryName || b.categoryId),
        partnerName: b.providerName || null,
        partnerId: b.providerId || null,
        amount: b.pricing?.finalAmount || 0,
        status: b.status,
        paymentMethod: b.paymentMethod,
        paymentStatus: b.paymentStatus,
        createdAt: b.createdAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Legacy provider create/list/status routes replaced cleanly by adminPartnerRoutes (mounted above).

// Removed duplicate /bookings route (handled cleanly above by getAllBookings)

/**
 * 7. Admin Settings (UPI ID, Merchant Name, Commission)
 * GET & PUT /api/admin/settings
 */
router.get("/settings", async (req: Request, res: Response) => {
  try {
    let settings = await AdminSettings.findOne();
    if (!settings) {
      settings = await AdminSettings.create({
        companyUpiId: "",
        merchantName: "Inisha City Service",
        commissionRate: 15,
        supportContact: "",
        supportEmail: "support@inishacityservice.com",
      });
    }
    return res.status(200).json({ success: true, settings });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/settings", async (req: Request, res: Response) => {
  try {
    const { companyUpiId, merchantName, commissionRate, supportContact, supportEmail } = req.body;
    let settings = await AdminSettings.findOne();
    if (!settings) {
      settings = new AdminSettings();
    }
    if (companyUpiId !== undefined) settings.companyUpiId = String(companyUpiId).trim();
    if (merchantName !== undefined) settings.merchantName = String(merchantName).trim();
    if (commissionRate !== undefined) settings.commissionRate = Number(commissionRate);
    if (supportContact !== undefined) settings.supportContact = String(supportContact).trim();
    if (supportEmail !== undefined) settings.supportEmail = String(supportEmail).trim();

    await settings.save();
    req.app.get("io")?.emit("settings:updated", { timestamp: Date.now() });
    return res.status(200).json({ success: true, message: "Settings updated", settings });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

import Coupon from "../models/Coupon";
import Withdrawal from "../models/Withdrawal";

/**
 * 8. Admin Payments Ledger & Settlement Routes
 * GET /api/admin/payments & PUT/PATCH /api/admin/payments/:id/verify
 */
router.get("/payments", async (req: Request, res: Response) => {
  const { getAdminTransactions } = require("../controllers/payment.controller");
  return getAdminTransactions(req, res);
});

router.patch("/payments/:id/verify", async (req: Request, res: Response) => {
  const { verifyTransactionAndSettle } = require("../controllers/payment.controller");
  return verifyTransactionAndSettle(req, res);
});

router.put("/payments/:id/verify", async (req: Request, res: Response) => {
  const { verifyTransactionAndSettle } = require("../controllers/payment.controller");
  return verifyTransactionAndSettle(req, res);
});

/**
 * 9. Users Management
 * GET /api/admin/users
 */
router.get("/users", async (req: Request, res: Response) => {
  try {
    const rawSearch = String(req.query.search || req.query.phone || "").trim();
    const digitsOnly = rawSearch.replace(/\D/g, "");
    let query: any = {};

    if (rawSearch) {
      if (digitsOnly.length >= 10) {
        const last10 = normalizePhoneLast10(digitsOnly);
        const variants = buildExactPhoneVariants(last10);
        query = {
          $or: [
            { phoneNumber: { $in: variants } },
            { phone: { $in: variants } },
          ],
        };
      } else {
        const safeRegex = new RegExp(rawSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        query = {
          $or: [{ name: safeRegex }, { email: safeRegex }],
        };
      }
    }

    const users = await User.find(query).sort({ createdAt: -1 }).limit(100).lean<any[]>();

    const userObjectIds = users.map((u) => u._id).filter(Boolean);
    const userIdStrings = users.map((u) => u._id.toString());
    const userPhoneVariants = Array.from(
      new Set(
        users.flatMap((u) => {
          const last10 = normalizePhoneLast10(u.phoneNumber || u.phone || "");
          return last10.length === 10 ? buildExactPhoneVariants(last10) : [];
        })
      )
    );

    const [recentOrders, recentBookings] = users.length
      ? await Promise.all([
          Order.find({
            $or: [
              { userId: { $in: userObjectIds } },
              { customerId: { $in: userIdStrings } },
              ...(userPhoneVariants.length ? [{ customerPhone: { $in: userPhoneVariants } }] : []),
            ],
          })
            .select("userId customerId customerPhone status pricing.total createdAt")
            .lean<any[]>(),
          Booking.find({
            $or: [
              { userId: { $in: userObjectIds } },
              { customerId: { $in: userIdStrings } },
              ...(userPhoneVariants.length ? [{ customerPhone: { $in: userPhoneVariants } }] : []),
            ],
          })
            .select("userId customerId customerPhone status pricing.finalAmount createdAt")
            .lean<any[]>(),
        ])
      : [[], []];

    const statsMap = new Map<string, { orders: number; bookings: number; spend: number; lastAt: number }>();
    const bumpStat = (key: string, kind: "ORDER" | "BOOKING", status: string, amt: number, createdAt: any) => {
      if (!key) return;
      const cur = statsMap.get(key) || { orders: 0, bookings: 0, spend: 0, lastAt: 0 };
      if (kind === "ORDER") cur.orders += 1;
      else cur.bookings += 1;
      if (["DELIVERED", "COMPLETED", "SUCCESS"].includes(String(status || "").toUpperCase())) {
        cur.spend += Number(amt || 0);
      }
      const ts = createdAt ? new Date(createdAt).getTime() : 0;
      if (ts > cur.lastAt) cur.lastAt = ts;
      statsMap.set(key, cur);
    };

    for (const o of recentOrders) {
      const p10 = normalizePhoneLast10(o.customerPhone || "");
      const keys = new Set([
        o.userId ? String(o.userId) : "",
        o.customerId ? String(o.customerId) : "",
        p10 ? `ph:${p10}` : "",
      ]);
      keys.forEach((k) => bumpStat(k, "ORDER", o.status, o.pricing?.total || 0, o.createdAt));
    }
    for (const b of recentBookings) {
      const p10 = normalizePhoneLast10(b.customerPhone || "");
      const keys = new Set([
        b.userId ? String(b.userId) : "",
        b.customerId ? String(b.customerId) : "",
        p10 ? `ph:${p10}` : "",
      ]);
      keys.forEach((k) => bumpStat(k, "BOOKING", b.status, b.pricing?.finalAmount || 0, b.createdAt));
    }

    const formattedUsers = users.map((u: any) => {
      const uid = u._id.toString();
      const p10 = normalizePhoneLast10(u.phoneNumber || u.phone || "");
      const byId = statsMap.get(uid);
      const byPhone = p10 ? statsMap.get(`ph:${p10}`) : undefined;
      const totalOrders = Math.max(byId?.orders || 0, byPhone?.orders || 0);
      const totalBookings = Math.max(byId?.bookings || 0, byPhone?.bookings || 0);
      const lastTs = Math.max(byId?.lastAt || 0, byPhone?.lastAt || 0);
      return {
        id: uid,
        name: u.name || "Customer",
        phone: u.phoneNumber || u.phone || "",
        email: u.email || "",
        dob: u.dob || "",
        age: u.age,
        role: (u.role || "CUSTOMER").toLowerCase(),
        walletBalance: u.walletBalance || 0,
        status: u.isBlocked ? "BLOCKED" : "ACTIVE",
        joinedDate: u.createdAt,
        createdAt: u.createdAt,
        address: u.address || "",
        city: u.city || "",
        totalOrders,
        totalBookings,
        totalSpend: Math.max(byId?.spend || 0, byPhone?.spend || 0),
        lastOrderAt: lastTs ? new Date(lastTs).toISOString() : null,
      };
    });

    return res.status(200).json({
      success: true,
      count: formattedUsers.length,
      users: formattedUsers,
      data: formattedUsers,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 9a. Create Customer Manually
 * POST /api/admin/users
 */
router.post("/users", async (req: Request, res: Response) => {
  try {
    const { name, phone, phoneNumber, email, walletBalance, initialWallet } = req.body;
    const rawPhone = String(phone || phoneNumber || "").trim();
    const cleanPhone = rawPhone.replace(/\D/g, "").slice(-10);

    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: "Valid 10-digit phone number is required" });
    }

    const formattedPhone = `+91${cleanPhone}`;
    const initialBal = Number(walletBalance ?? initialWallet ?? 0);

    let user = await User.findOne({ phoneNumber: formattedPhone });
    if (user) {
      if (name) user.name = name;
      if (email) user.email = email;
      user.walletBalance = Math.max(user.walletBalance || 0, initialBal);
      await user.save();
    } else {
      user = await User.create({
        name: name || "Customer",
        phoneNumber: formattedPhone,
        email: email || "",
        role: "CUSTOMER",
        walletBalance: initialBal,
        isVerified: true,
        isBlocked: false,
      });
    }

    const formattedUser = {
      id: user._id.toString(),
      name: user.name || "Customer",
      phone: user.phoneNumber,
      email: user.email || "",
      role: "customer",
      walletBalance: user.walletBalance || 0,
      status: user.isBlocked ? "BLOCKED" : "ACTIVE",
      joinedDate: user.createdAt,
      createdAt: user.createdAt,
      totalBookings: 0,
      city: user.city || "",
    };

    return res.status(201).json({
      success: true,
      message: "Customer created successfully",
      user: formattedUser,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 9b. Update User Block Status
 * PUT /api/admin/users/:id/status
 */
router.put("/users/:id/status", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isBlocked, status } = req.body;
    const blockedVal = isBlocked !== undefined ? Boolean(isBlocked) : status === "BLOCKED";

    let user = null;
    try {
      user = await User.findById(id);
    } catch {}
    if (!user) {
      user = await User.findOne({ phoneNumber: id });
    }
    if (user) {
      user.isBlocked = blockedVal;
      await user.save();
    }
    return res.status(200).json({ success: true, message: "User status updated", isBlocked: blockedVal });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 9c. Adjust User Wallet Balance
 * PUT /api/admin/users/:id/wallet
 */
router.put("/users/:id/wallet", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { amount, type, reason } = req.body;
    const amt = Number(amount || 0);

    let user = null;
    try {
      user = await User.findById(id);
    } catch {}
    if (!user) {
      user = await User.findOne({ phoneNumber: id });
    }
    if (user) {
      if (type === "ADD" || type === "CREDIT") {
        user.walletBalance = (user.walletBalance || 0) + amt;
      } else {
        user.walletBalance = Math.max(0, (user.walletBalance || 0) - amt);
      }
      await user.save();
      return res.status(200).json({ success: true, message: "Wallet updated", walletBalance: user.walletBalance });
    }
    return res.status(404).json({ success: false, message: "User not found" });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 9d. Customer 360 View
 * GET /api/admin/users/:id/customer-360
 */
router.get("/users/:id/customer-360", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const cleanId = id.replace(/^usr_/, "").trim();
    const cleanPhoneDigits = normalizePhoneLast10(cleanId);
    const exactPhoneVariants = cleanPhoneDigits.length === 10 ? buildExactPhoneVariants(cleanPhoneDigits) : [];
    const exactEndRegex = cleanPhoneDigits.length === 10 ? new RegExp(`(?:^|\\D)${cleanPhoneDigits}$`) : null;

    // 1. Find user by _id or exact normalized 10-digit phoneNumber
    let user: any = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      user = await User.findById(id).catch(() => null);
    }
    if (!user) {
      user = await User.findOne({
        $or: [
          { phoneNumber: id },
          ...(exactPhoneVariants.length > 0 ? [{ phoneNumber: { $in: exactPhoneVariants } }] : []),
          ...(exactEndRegex ? [{ phoneNumber: exactEndRegex }] : []),
        ],
      });
    }

    if (!user && cleanPhoneDigits.length !== 10) {
      return res.status(404).json({ success: false, message: "Customer not found" });
    }

    const userIdStr = user?._id?.toString() || id;
    const userPhone = user?.phoneNumber || (cleanPhoneDigits.length === 10 ? `+91${cleanPhoneDigits}` : "");
    const resolvedLast10 = normalizePhoneLast10(userPhone || cleanPhoneDigits);
    const allPhoneVariants = resolvedLast10.length === 10 ? buildExactPhoneVariants(resolvedLast10) : exactPhoneVariants;
    const allEndRegex = resolvedLast10.length === 10 ? new RegExp(`(?:^|\\D)${resolvedLast10}$`) : exactEndRegex;
    const userName = user?.name || "Customer";
    const userEmail = user?.email || "";

    // 2. Fetch customer bookings (strict ObjectId or exact normalized 10-digit phone)
    const bookingConditions: any[] = [];
    if (user) {
      bookingConditions.push({ customerId: userIdStr }, { userId: user._id });
    } else {
      bookingConditions.push({ customerId: id });
    }
    if (allPhoneVariants.length > 0) {
      bookingConditions.push({ customerPhone: { $in: allPhoneVariants } });
    }
    if (allEndRegex) {
      bookingConditions.push({ customerPhone: allEndRegex });
    }
    const bookings = await Booking.find({ $or: bookingConditions }).sort({ createdAt: -1 });

    // 3. Fetch customer orders (strict ObjectId or exact normalized 10-digit phone)
    const orderConditions: any[] = [];
    if (user) {
      orderConditions.push({ userId: user._id }, { customerId: userIdStr });
    } else {
      orderConditions.push({ customerId: id });
    }
    if (allPhoneVariants.length > 0) {
      orderConditions.push(
        { customerPhone: { $in: allPhoneVariants } },
        { "deliveryAddress.phone": { $in: allPhoneVariants } }
      );
    }
    if (allEndRegex) {
      orderConditions.push(
        { customerPhone: allEndRegex },
        { "deliveryAddress.phone": allEndRegex }
      );
    }
    const orders = await Order.find({ $or: orderConditions }).sort({ createdAt: -1 });

    // 4. Compute summaries
    const totalOrders = orders.length;
    const totalBookings = bookings.length;

    const bookingSpend = bookings
      .filter((b) => ["COMPLETED", "SUCCESS"].includes((b.status || "").toUpperCase()))
      .reduce((sum, b) => sum + (b.pricing?.finalAmount || 0), 0);
    const orderSpend = orders
      .filter((o) => ["DELIVERED", "COMPLETED"].includes((o.status || "").toUpperCase()))
      .reduce((sum, o) => sum + (o.pricing?.total || 0), 0);
    const totalSpend = bookingSpend + orderSpend;

    const cancelledCount =
      bookings.filter((b) => (b.status || "").toUpperCase() === "CANCELLED").length +
      orders.filter((o) => (o.status || "").toUpperCase() === "CANCELLED").length;

    // 5. Build unified history using ONLY real stored timeline entries
    const history: any[] = [];

    bookings.forEach((b: any) => {
      const readableTitle =
        formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryName || b.categoryId) ||
        "Service Booking";
      const readableCategory = formatHumanServiceLabel(b.categoryName || b.categoryId);
      history.push({
        id: b.bookingId || b._id?.toString(),
        referenceNumber: b.bookingId || b._id?.toString(),
        mongoId: b._id?.toString(),
        type: "BOOKING",
        title: readableTitle,
        category: readableCategory,
        address: b.selectedAddress?.formattedAddress || "",
        date: b.scheduledDate || (b.createdAt ? new Date(b.createdAt).toLocaleDateString("en-IN") : ""),
        timeSlot: b.scheduledTime || "",
        amount: b.pricing?.finalAmount || 0,
        paymentMethod: b.paymentMethod || "CASH_AFTER_SERVICE",
        paymentStatus: b.paymentStatus || "PENDING",
        utrNumber: b.utrNumber || "",
        transactionId: b.transactionId || "",
        partnerName: b.assignedPartner?.name || b.providerName || null,
        partnerPhone: b.assignedPartner?.phone || b.providerPhone || null,
        status: (b.status || "PLACED").toUpperCase(),
        createdAt: b.createdAt,
        timeline: Array.isArray(b.timeline) ? b.timeline : [],
      });
    });

    orders.forEach((o: any) => {
      const itemsDesc =
        o.items && o.items.length > 0
          ? o.items.map((i: any) => `${i.name} (x${i.quantity})`).join(", ")
          : "Store Order";
      history.push({
        id: o.orderId || o._id?.toString(),
        referenceNumber: o.orderNumber || o.orderId || o._id?.toString(),
        mongoId: o._id?.toString(),
        type: "ORDER",
        title: itemsDesc,
        category: o.shopName || "Inisha Store",
        address: [o.deliveryAddress?.street, o.deliveryAddress?.city].filter(Boolean).join(", "),
        date: o.createdAt ? new Date(o.createdAt).toLocaleDateString("en-IN") : "",
        timeSlot: o.estimatedDeliveryTime || "",
        amount: o.pricing?.total || 0,
        paymentMethod: o.paymentMethod || "COD",
        paymentStatus: o.paymentStatus || "PENDING",
        utrNumber: o.paymentTransactionId || "",
        transactionId: o.paymentTransactionId || "",
        partnerName: o.assignedPartner?.name || o.deliveryInfo?.partnerName || null,
        partnerPhone: o.assignedPartner?.phone || o.deliveryInfo?.partnerPhone || null,
        status: (o.status || "PLACED").toUpperCase(),
        createdAt: o.createdAt,
        timeline: Array.isArray(o.statusHistory) ? o.statusHistory : [],
      });
    });

    history.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // 6. Real payment history only (no fake UPI-UTR strings)
    const payments = history.map((h) => ({
      id: `PAY-${h.id}`,
      referenceId: h.id,
      type: h.type,
      title: h.title,
      amount: h.amount,
      method: h.paymentMethod,
      status: h.paymentStatus,
      transactionId: h.utrNumber || h.transactionId || "",
      timestamp: h.createdAt,
    }));

    return res.status(200).json({
      success: true,
      bookings: bookings.map((b: any) => ({
        bookingId: b.bookingId || b._id?.toString(),
        serviceTitle: formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryId),
        status: (b.status || "PLACED").toUpperCase(),
        selectedAddress: b.selectedAddress || null,
        createdAt: b.createdAt,
      })),
      profile: {
        id: userIdStr,
        name: userName,
        phone: userPhone,
        email: userEmail,
        dob: user?.dob || "",
        age: user?.age,
        address:
          user?.address ||
          bookings[0]?.selectedAddress?.formattedAddress ||
          orders[0]?.deliveryAddress?.street ||
          "",
        city: user?.city || orders[0]?.deliveryAddress?.city || "",
        savedAddresses: Array.isArray(user?.savedAddresses) ? user.savedAddresses : [],
        walletBalance: user?.walletBalance || 0,
        isBlocked: Boolean(user?.isBlocked),
        joinDate: user?.createdAt || bookings[0]?.createdAt || null,
        role: user?.role || "CUSTOMER",
      },
      savedAddresses: Array.isArray(user?.savedAddresses) ? user.savedAddresses : [],
      summary: {
        totalOrders,
        totalBookings,
        totalSpend,
        cancelledCount,
      },
      history,
      payments,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 10. Coupons Management
 * GET /api/admin/coupons & POST /api/admin/coupons/create
 */
router.get("/coupons", async (req: Request, res: Response) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      coupons: coupons.map((c) => ({
        id: c._id.toString(),
        code: c.code,
        title: c.title || `${c.code} Offer`,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderValue: c.minOrderValue,
        minOrderAmount: c.minOrderValue,
        maxDiscount: c.maxDiscount,
        description: c.description,
        isActive: c.isActive,
        usageCount: c.usageCount || 0,
        expiresAt: c.expiresAt,
        validTill: c.expiresAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/coupons/create", async (req: Request, res: Response) => {
  try {
    const {
      code,
      title,
      discountType,
      discountValue,
      minOrderValue,
      minOrderAmount,
      maxDiscount,
      description,
      expiresAt,
      validTill,
    } = req.body;
    const cleanCode = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!cleanCode) {
      return res.status(400).json({ success: false, message: "Coupon code is required" });
    }
    const existing = await Coupon.findOne({ code: cleanCode });
    if (existing) {
      return res.status(409).json({ success: false, message: `Coupon ${cleanCode} already exists` });
    }
    const expiryDate = expiresAt || validTill;
    const newCoupon = await Coupon.create({
      code: cleanCode,
      title: String(title || `${cleanCode} Offer`).trim(),
      discountType: discountType || "PERCENTAGE",
      discountValue: Number(discountValue) || 10,
      minOrderValue: Number(minOrderValue ?? minOrderAmount ?? 0),
      maxDiscount: maxDiscount ? Number(maxDiscount) : undefined,
      description: String(description || `Get discount on orders`).trim(),
      isActive: true,
      usageCount: 0,
      expiresAt: expiryDate ? new Date(expiryDate) : new Date(Date.now() + 30 * 86400000),
    });
    req.app.get("io")?.emit("coupon:updated", { action: "CREATED", code: cleanCode });
    return res.status(201).json({
      success: true,
      coupon: {
        id: newCoupon._id.toString(),
        code: newCoupon.code,
        title: newCoupon.title,
        discountType: newCoupon.discountType,
        discountValue: newCoupon.discountValue,
        minOrderValue: newCoupon.minOrderValue,
        minOrderAmount: newCoupon.minOrderValue,
        maxDiscount: newCoupon.maxDiscount,
        description: newCoupon.description,
        isActive: newCoupon.isActive,
        usageCount: newCoupon.usageCount || 0,
        expiresAt: newCoupon.expiresAt,
        validTill: newCoupon.expiresAt,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/coupons/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updates: Record<string, any> = {};
    if (req.body.isActive !== undefined) updates.isActive = Boolean(req.body.isActive);
    if (req.body.title !== undefined) updates.title = String(req.body.title).trim();
    if (req.body.description !== undefined) updates.description = String(req.body.description).trim();
    if (req.body.discountValue !== undefined) updates.discountValue = Number(req.body.discountValue);
    if (req.body.minOrderValue !== undefined || req.body.minOrderAmount !== undefined) {
      updates.minOrderValue = Number(req.body.minOrderValue ?? req.body.minOrderAmount);
    }
    const query = id.match(/^[0-9a-fA-F]{24}$/) ? { _id: id } : { code: id.toUpperCase() };
    const updated = await Coupon.findOneAndUpdate(query, { $set: updates }, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: "Coupon not found" });
    req.app.get("io")?.emit("coupon:updated", { action: "UPDATED", code: updated.code });
    return res.status(200).json({ success: true, coupon: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete("/coupons/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const query = id.match(/^[0-9a-fA-F]{24}$/) ? { _id: id } : { code: id.toUpperCase() };
    const deleted = await Coupon.findOneAndDelete(query);
    if (!deleted) return res.status(404).json({ success: false, message: "Coupon not found" });
    req.app.get("io")?.emit("coupon:updated", { action: "DELETED", code: deleted.code });
    return res.status(200).json({ success: true, message: `Coupon ${deleted.code} deleted` });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 11. Withdrawals & Payouts Management
 * GET /api/admin/withdrawals
 */
router.get("/withdrawals", async (req: Request, res: Response) => {
  try {
    const withdrawals = await Withdrawal.find().sort({ createdAt: -1 }).limit(50);
    return res.status(200).json({
      success: true,
      withdrawals: withdrawals.map((w) => ({
        id: w.id || w._id.toString(),
        providerId: w.providerId,
        providerName: w.providerName,
        amount: w.amount,
        payoutMethod: w.payoutMethod,
        upiId: w.upiId,
        status: w.status,
        requestedAt: w.requestedAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 12. Disputes & Refund Management (MongoDB Backed + Atomic Wallet Credit)
 * GET /api/admin/disputes, POST /api/admin/disputes, PUT /api/admin/disputes/:id
 */
router.get("/disputes", async (_req: Request, res: Response) => {
  try {
    const rows = await Dispute.find().sort({ createdAt: -1 }).limit(100).lean();
    return res.status(200).json({
      success: true,
      disputes: rows.map((d: any) => ({
        id: d.disputeId || String(d._id),
        _id: String(d._id),
        disputeId: d.disputeId,
        bookingId: d.bookingId,
        referenceKind: d.referenceKind || "BOOKING",
        customerName: d.customerName,
        customerPhone: d.customerPhone || "",
        customerUserId: d.customerUserId || "",
        serviceTitle: d.serviceTitle || "Service / Order",
        partnerName: d.partnerName || "",
        amount: Number(d.amount || 0),
        reason: d.reason,
        customerComment: d.customerComment || "",
        status: d.status || "OPEN",
        refundAmount: Number(d.refundAmount || 0),
        adminNotes: d.adminNotes || "",
        createdAt: d.createdAt,
        resolvedAt: d.resolvedAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/disputes", async (req: Request, res: Response) => {
  try {
    const { bookingId, referenceKind, customerUserId, customerName, customerPhone, serviceTitle, partnerName, amount, reason, customerComment } = req.body;
    if (!bookingId || !reason) {
      return res.status(400).json({ success: false, message: "bookingId and reason are required" });
    }
    const disputeId = `DSP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const created = await Dispute.create({
      disputeId,
      bookingId: String(bookingId).trim(),
      referenceKind: referenceKind === "ORDER" ? "ORDER" : "BOOKING",
      customerUserId: customerUserId || undefined,
      customerName: String(customerName || "Customer").trim(),
      customerPhone: customerPhone ? String(customerPhone).trim() : undefined,
      serviceTitle: String(serviceTitle || "Service / Order").trim(),
      partnerName: partnerName || undefined,
      amount: Number(amount || 0),
      reason: String(reason).trim(),
      customerComment: String(customerComment || "").trim(),
      status: "OPEN",
      refundAmount: 0,
    });
    return res.status(201).json({ success: true, dispute: { ...created.toObject(), id: created.disputeId } });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/disputes/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, refundAmount = 0, adminNotes = "" } = req.body;
    const query = id.match(/^[0-9a-fA-F]{24}$/) ? { $or: [{ _id: id }, { disputeId: id }] } : { disputeId: id };
    const existing = await Dispute.findOne(query);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Dispute ticket not found" });
    }

    const numericRefund = Math.max(0, Number(refundAmount || 0));
    const wasAlreadyRefunded = existing.status === "RESOLVED_REFUNDED";

    existing.status = status || existing.status;
    existing.refundAmount = numericRefund;
    existing.adminNotes = String(adminNotes || existing.adminNotes || "");
    if (["RESOLVED_REFUNDED", "RESOLVED_NO_REFUND", "REJECTED"].includes(existing.status)) {
      existing.resolvedAt = new Date();
    }
    await existing.save();

    if (existing.status === "RESOLVED_REFUNDED" && numericRefund > 0 && !wasAlreadyRefunded) {
      const userOr: any[] = [];
      if (existing.customerUserId && existing.customerUserId.match(/^[0-9a-fA-F]{24}$/)) {
        userOr.push({ _id: existing.customerUserId });
      }
      if (existing.customerPhone) {
        const variants = buildExactPhoneVariants(existing.customerPhone);
        if (variants.length > 0) userOr.push({ phoneNumber: { $in: variants } });
      }
      if (userOr.length > 0) {
        await User.findOneAndUpdate(
          { $or: userOr },
          { $inc: { walletBalance: numericRefund } }
        );
      }
      await Notification.create({
        kind: "SYSTEM",
        recipientRole: "CUSTOMER",
        recipientId: existing.customerUserId || existing.customerPhone || "ALL",
        type: "STATUS_UPDATE",
        title: `Refund Credited: ₹${numericRefund}`,
        referenceId: existing.bookingId,
        customerName: existing.customerName,
        customerPhone: existing.customerPhone || "",
        amount: numericRefund,
        message: adminNotes || `₹${numericRefund} refund for ${existing.bookingId} has been credited to your Inisha Wallet.`,
        isRead: false,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Dispute resolved and updated in database.",
      dispute: { ...existing.toObject(), id: existing.disputeId || String(existing._id) },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 13. Broadcast Notifications (Persisted to MongoDB + Live Socket Push)
 * POST /api/admin/notifications/broadcast
 */
router.post("/notifications/broadcast", async (req: Request, res: Response) => {
  try {
    const { title, body, recipientGroup, targetPhone, category } = req.body;
    if (!title || !body) {
      return res.status(400).json({ success: false, message: "Title and message body are required" });
    }
    const roleMap: Record<string, "CUSTOMER" | "PARTNER" | "ADMIN"> = {
      ALL_CUSTOMERS: "CUSTOMER",
      ALL_PROVIDERS: "PARTNER",
      ALL_USERS: "CUSTOMER",
      INDIVIDUAL: "CUSTOMER",
    };
    const recipientRole = roleMap[String(recipientGroup || "ALL_CUSTOMERS")] || "CUSTOMER";
    const created = await Notification.create({
      kind: "SYSTEM",
      recipientRole,
      recipientId: recipientGroup === "INDIVIDUAL" && targetPhone ? String(targetPhone).trim() : String(recipientGroup || "ALL"),
      type: "SYSTEM",
      title: String(title).trim(),
      referenceId: `BRD-${Date.now().toString().slice(-6)}`,
      customerName: String(recipientGroup || "ALL_CUSTOMERS"),
      customerPhone: targetPhone ? String(targetPhone).trim() : "",
      amount: 0,
      message: String(body).trim(),
      isRead: false,
    });
    const io = req.app.get("io");
    if (io) {
      io.emit("notification:broadcast", {
        id: created._id.toString(),
        title: created.title,
        body: created.message,
        recipientGroup,
        category: category || "OFFER",
        createdAt: created.createdAt,
      });
    }
    return res.status(200).json({
      success: true,
      message: "Broadcast notification persisted and pushed live.",
      notification: created,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 14. Commission Settings Read & Update (MongoDB AdminSettings + Live Category Rules)
 * GET /api/admin/commissions & POST /api/admin/commissions/update
 */
router.get("/commissions", async (_req: Request, res: Response) => {
  try {
    let settings = await AdminSettings.findOne().lean();
    const dbCategories = await CategoryModel.find({ isActive: { $ne: false } })
      .sort({ orderIndex: 1, name: 1 })
      .lean();
    const savedRulesMap = new Map<string, any>(
      (settings?.categoryCommissions || []).map((r: any) => [String(r.categoryId), r])
    );

    const mergedCategories = dbCategories.map((c: any) => {
      const catId = String(c.categoryId || c.slug || c._id);
      const saved = savedRulesMap.get(catId);
      return {
        categoryId: catId,
        categoryName: c.name || catId,
        commissionPercentage: Number(saved?.commissionPercentage ?? settings?.commissionRate ?? 15),
        fixedFee: Number(saved?.fixedFee ?? 0),
      };
    });

    // Preserve any saved custom category rules not currently in CategoryModel
    (settings?.categoryCommissions || []).forEach((saved: any) => {
      if (!mergedCategories.some((m) => m.categoryId === saved.categoryId)) {
        mergedCategories.push({
          categoryId: saved.categoryId,
          categoryName: saved.categoryName,
          commissionPercentage: Number(saved.commissionPercentage ?? 15),
          fixedFee: Number(saved.fixedFee ?? 0),
        });
      }
    });

    return res.status(200).json({
      success: true,
      commissions: {
        globalCommission: Number(settings?.commissionRate ?? 15),
        convenienceFee: Number(settings?.convenienceFee ?? 29),
        gstPercentage: Number(settings?.gstPercentage ?? 18),
        minWithdrawalLimit: Number(settings?.minWithdrawalLimit ?? 500),
        categories: mergedCategories,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/commissions/update", async (req: Request, res: Response) => {
  try {
    const { globalCommission, convenienceFee, gstPercentage, minWithdrawalLimit, categories } = req.body;
    let settings = await AdminSettings.findOne();
    if (!settings) settings = new AdminSettings();
    if (globalCommission !== undefined) settings.commissionRate = Number(globalCommission);
    if (convenienceFee !== undefined) settings.convenienceFee = Number(convenienceFee);
    if (gstPercentage !== undefined) settings.gstPercentage = Number(gstPercentage);
    if (minWithdrawalLimit !== undefined) settings.minWithdrawalLimit = Number(minWithdrawalLimit);
    if (Array.isArray(categories)) {
      settings.categoryCommissions = categories.map((c: any) => ({
        categoryId: String(c.categoryId),
        categoryName: String(c.categoryName || c.categoryId),
        commissionPercentage: Number(c.commissionPercentage ?? 15),
        fixedFee: Number(c.fixedFee ?? 0),
      }));
    }
    await settings.save();
    req.app.get("io")?.emit("settings:updated", { timestamp: Date.now() });
    return res.status(200).json({
      success: true,
      message: "Commission settings updated successfully",
      settings,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 15. Mobile Repairs Management (Admin Dynamic Control)
 * GET /api/admin/mobile-repairs
 */
router.get("/mobile-repairs", async (req: Request, res: Response) => {
  try {
    let list = await MobileRepair.find().sort({ sortOrder: 1, createdAt: 1 });
    if (!list || list.length === 0) {
      await ensureDefaultMobileRepairs();
      list = await MobileRepair.find().sort({ sortOrder: 1, createdAt: 1 });
    }
    return res.status(200).json({
      success: true,
      repairs: list,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/admin/mobile-repairs
 * Create or Upsert a Brand Repair Entry
 */
router.post("/mobile-repairs", async (req: Request, res: Response) => {
  try {
    const { brandId, brandName, logoUrl, models, repairs, modelPricing, isActive, sortOrder } = req.body;
    if (!brandName) {
      return res.status(400).json({ success: false, message: "Brand name is required" });
    }

    const normalizedBrandId = brandId || `brand_${brandName.toLowerCase().replace(/[^a-z0-9]/g, "_")}`;

    const updated = await MobileRepair.findOneAndUpdate(
      { brandId: normalizedBrandId },
      {
        brandId: normalizedBrandId,
        brandName,
        logoUrl: logoUrl || "https://res.cloudinary.com/gln413tb/image/upload/f_png,w_300/v1795239017/inisha/brands/apple_logo.png",
        models: Array.isArray(models) ? models : [],
        repairs: Array.isArray(repairs) ? repairs : [],
        modelPricing: Array.isArray(modelPricing) ? modelPricing : [],
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        sortOrder: sortOrder !== undefined ? Number(sortOrder) : 0,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.status(200).json({
      success: true,
      message: "Mobile repair brand saved successfully",
      brand: updated,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/admin/mobile-repairs/:id
 * Update Brand, Models, Problem Types, or Pricing
 */
router.put("/mobile-repairs/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { brandName, logoUrl, models, repairs, modelPricing, isActive, sortOrder } = req.body;

    const query = id.startsWith("brand_")
      ? { brandId: id }
      : mongoose.Types.ObjectId.isValid(id)
      ? { _id: id }
      : { brandId: id };
    const existing = await MobileRepair.findOne(query);

    if (!existing) {
      return res.status(404).json({ success: false, message: "Mobile repair brand not found" });
    }

    if (brandName) existing.brandName = brandName;
    if (logoUrl) existing.logoUrl = logoUrl;
    if (models && Array.isArray(models)) existing.models = models;
    if (repairs && Array.isArray(repairs)) existing.repairs = repairs;
    if (modelPricing && Array.isArray(modelPricing)) existing.modelPricing = modelPricing;
    if (isActive !== undefined) existing.isActive = Boolean(isActive);
    if (sortOrder !== undefined) existing.sortOrder = Number(sortOrder);

    await existing.save();

    return res.status(200).json({
      success: true,
      message: "Mobile repair brand updated successfully",
      brand: existing,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/admin/mobile-repairs/:id
 */
router.delete("/mobile-repairs/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const query = id.startsWith("brand_")
      ? { brandId: id }
      : mongoose.Types.ObjectId.isValid(id)
      ? { _id: id }
      : { brandId: id };
    await MobileRepair.deleteOne(query);
    return res.status(200).json({
      success: true,
      message: "Mobile repair brand deleted successfully",
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * -------------------------------------------------------------
 * SHOP & PARTNER KYC MANAGEMENT ENDPOINTS
 * -------------------------------------------------------------
 */

/**
 * GET /api/admin/shops
 * List all shops with optional filter for kycStatus, category, and search
 */
router.get("/shops", async (req: Request, res: Response) => {
  try {
    const { kycStatus, category, search } = req.query;
    const filter: any = {};

    if (kycStatus && kycStatus !== "ALL") {
      filter.kycStatus = String(kycStatus).toUpperCase();
    }

    if (category && category !== "ALL") {
      filter.category = String(category).toUpperCase();
    }

    if (search) {
      const regex = new RegExp(String(search), "i");
      filter.$or = [
        { name: regex },
        { ownerName: regex },
        { phone: regex },
        { "address.city": regex },
        { gstNumber: regex },
        { fssaiLicenseNumber: regex },
      ];
    }

    const shops = await Shop.find(filter).sort({ createdAt: -1 });
    const pendingKycCount = await Shop.countDocuments({ kycStatus: "PENDING" });

    return res.status(200).json({
      success: true,
      count: shops.length,
      pendingKycCount,
      shops,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/admin/shops/:id/approve
 * Approve shop application and activate verified status
 */
router.put("/shops/:id/approve", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const shop = await Shop.findOneAndUpdate(
      { $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }] },
      {
        $set: {
          isApproved: true,
          kycStatus: "APPROVED",
          isActive: true,
          isVerified: true,
          rejectionReason: "",
          approvedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }

    req.app.get("io")?.emit("shop:updated", { action: "APPROVED", shopId: shop.shopId, timestamp: Date.now() });

    return res.status(200).json({
      success: true,
      message: `Shop "${shop.name}" has been approved and KYC verified!`,
      shop,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/admin/shops/:id/reject
 * Reject shop application with reason
 */
router.put("/shops/:id/reject", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { reason = "KYC documents could not be verified" } = req.body;

    const shop = await Shop.findOneAndUpdate(
      { $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }] },
      {
        $set: {
          isApproved: false,
          kycStatus: "REJECTED",
          isActive: false,
          rejectionReason: reason,
        },
      },
      { new: true }
    );

    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }

    req.app.get("io")?.emit("shop:updated", { action: "REJECTED", shopId: shop.shopId, timestamp: Date.now() });

    return res.status(200).json({
      success: true,
      message: `Shop "${shop.name}" application rejected.`,
      shop,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/admin/shops/:id
 */
router.delete("/shops/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await Shop.deleteOne({
      $or: [{ shopId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    req.app.get("io")?.emit("shop:updated", { action: "DELETED", shopId: id, timestamp: Date.now() });
    return res.status(200).json({ success: true, message: "Shop deleted successfully" });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/orders
 * Admin views all marketplace orders
 */
router.get("/orders", async (req: Request, res: Response) => {
  try {
    const { status, search } = req.query;
    const filter: any = {};

    if (status && status !== "ALL") {
      filter.status = status;
    }

    if (search) {
      const regex = new RegExp(String(search), "i");
      filter.$or = [
        { orderNumber: regex },
        { customerName: regex },
        { customerPhone: regex },
        { shopName: regex },
      ];
    }

    const orders = await Order.find(filter).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * ========================================================
 * DELIVERY PARTNER / FLEET MANAGEMENT (PHASE 2)
 * ========================================================
 */

// Legacy /delivery-partners GET/POST/seed/PATCH/DELETE handlers replaced cleanly by adminPartnerRoutes above (no hardcoded seed data).

/**
 * ========================================================
 * SERVICE CATALOG MANAGEMENT (PHASE 2)
 * ========================================================
 */

/**
 * GET /api/admin/services
 * Get all catalog services with category & search filters
 */
router.get("/services", async (req: Request, res: Response) => {
  try {
    const { category, subCategory, search } = req.query;
    const filter: any = {};

    if (category && category !== "ALL") {
      filter.category = new RegExp(`^${category}$`, "i");
    }
    if (subCategory && subCategory !== "ALL") {
      filter.subCategory = new RegExp(`^${subCategory}$`, "i");
    }
    if (search) {
      const regex = new RegExp(String(search), "i");
      filter.$or = [
        { serviceName: regex },
        { title: regex },
        { description: regex },
        { category: regex },
        { subCategory: regex },
      ];
    }

    const services = await Service.find(filter).sort({ category: 1, subCategory: 1, price: 1 });

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error: any) {
    console.error("GET /api/admin/services error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/admin/services
 * Add a new service to catalog
 */
router.post("/services", async (req: Request, res: Response) => {
  try {
    const {
      serviceName,
      name,
      title,
      category,
      subCategory,
      price,
      discountedPrice,
      duration,
      imageUrl,
      mediaUrls,
      description,
      isActive = true,
    } = req.body;

    const resolvedName = (serviceName || name || title || "").trim();
    const resolvedCategory = (category || "").trim();

    if (!resolvedName || !resolvedCategory || price === undefined) {
      return res.status(400).json({
        success: false,
        message: "Service name, category, and price are required.",
      });
    }

    const numPrice = Number(price);
    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({
        success: false,
        message: "Valid price is required.",
      });
    }

    const serviceId = `srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const resolvedImageUrl = imageUrl || (Array.isArray(mediaUrls) && mediaUrls[0]) || "";
    const resolvedMediaUrls = Array.isArray(mediaUrls) && mediaUrls.length > 0 ? mediaUrls : (resolvedImageUrl ? [resolvedImageUrl] : []);

    const newService = await Service.create({
      serviceId,
      serviceName: resolvedName,
      title: resolvedName,
      category: resolvedCategory,
      subCategory: (subCategory || "").trim(),
      price: numPrice,
      discountedPrice: Number(discountedPrice) || 0,
      duration: duration || "30 min",
      imageUrl: resolvedImageUrl,
      mediaUrls: resolvedMediaUrls,
      description: description || "",
      isActive: isActive !== false,
      rating: 0,
      reviewCount: 0,
    });

    const io = req.app.get("io");
    const eventPayload = {
      type: "SERVICE_CREATED",
      serviceId: newService.serviceId,
      category: newService.category,
      subCategory: newService.subCategory,
      timestamp: Date.now(),
    };
    io?.emit("catalog_updated", eventPayload);
    io?.emit("service:updated", eventPayload);
    io?.emit("category:updated", eventPayload);

    return res.status(201).json({
      success: true,
      message: `Service "${resolvedName}" added successfully to ${resolvedCategory}!`,
      service: newService,
    });
  } catch (error: any) {
    console.error("POST /api/admin/services error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/admin/services/:id
 * Update an existing service
 */
router.put("/services/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const updateData: Record<string, any> = { ...req.body };
    delete updateData._id;
    delete updateData.__v;
    delete updateData.createdAt;
    delete updateData.updatedAt;

    if (updateData.name) {
      if (!updateData.serviceName) updateData.serviceName = updateData.name;
      if (!updateData.title) updateData.title = updateData.name;
    }
    if (updateData.serviceName && !updateData.title) {
      updateData.title = updateData.serviceName;
    }
    if (updateData.title && !updateData.serviceName) {
      updateData.serviceName = updateData.title;
    }
    if (updateData.price !== undefined) {
      const parsedPrice = Number(updateData.price);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ success: false, message: "Invalid service price." });
      }
      updateData.price = parsedPrice;
    }
    if (updateData.discountedPrice !== undefined) {
      const parsedDiscount = Number(updateData.discountedPrice);
      updateData.discountedPrice = Number.isFinite(parsedDiscount) && parsedDiscount >= 0 ? parsedDiscount : 0;
    }
    if (updateData.imageUrl && (!updateData.mediaUrls || updateData.mediaUrls.length === 0)) {
      updateData.mediaUrls = [updateData.imageUrl];
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { serviceId: id }] }
      : { serviceId: id };

    const service = await Service.findOneAndUpdate(query, { $set: updateData }, { new: true });
    if (!service) {
      return res.status(404).json({ success: false, message: "Service not found." });
    }

    const io = req.app.get("io");
    const eventPayload = {
      type: "SERVICE_UPDATED",
      serviceId: service.serviceId,
      category: service.category,
      subCategory: service.subCategory,
      timestamp: Date.now(),
    };
    io?.emit("catalog_updated", eventPayload);
    io?.emit("service:updated", eventPayload);
    io?.emit("category:updated", eventPayload);

    return res.status(200).json({
      success: true,
      message: "Service updated successfully.",
      service,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/admin/services/:id
 * Delete a service from catalog
 */
router.delete("/services/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { serviceId: id }] }
      : { serviceId: id };

    const service = await Service.findOneAndDelete(query);
    if (!service) {
      return res.status(404).json({ success: false, message: "Service not found." });
    }

    const io = req.app.get("io");
    const eventPayload = {
      type: "SERVICE_DELETED",
      serviceId: service.serviceId,
      category: service.category,
      subCategory: service.subCategory,
      timestamp: Date.now(),
    };
    io?.emit("catalog_updated", eventPayload);
    io?.emit("service:updated", eventPayload);
    io?.emit("category:updated", eventPayload);

    return res.status(200).json({
      success: true,
      message: `Service "${service.serviceName || service.title}" deleted successfully.`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/admin/seed-catalog
 * Manually trigger complete catalog seed (57 services: Men's, Women's, Mobile)
 */
router.post("/seed-catalog", async (req: Request, res: Response) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({
      success: false,
      message: "Seeding test catalog data is disabled in production.",
    });
  }
  try {
    const { ensureCatalogSeeded } = await import("../services/catalogSeed.service");
    const result = await ensureCatalogSeeded();
    return res.status(200).json({
      success: true,
      message: "Catalog successfully seeded with 57 services.",
      result,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/catalog-services
 * Retrieve all seeded catalog services grouped by category and subCategory
 */
router.get("/catalog-services", async (req: Request, res: Response) => {
  try {
    const services = await Service.find({ isActive: true }).sort({ category: 1, subCategory: 1, price: 1 });
    return res.status(200).json({
      success: true,
      total: services.length,
      services,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Legacy /providers/:id/reset-password, /block, and /delivery-partners/:id/* handled by adminPartnerRoutes above.

/**
 * PUT /api/admin/shops/:id/reset-password
 */
router.put("/shops/:id/reset-password", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const rawPass = String(req.body?.password || "").trim() || generateTemporaryPassword(8);
    const saltedHash = hashPasswordSalted(rawPass);

    const shop = await Shop.findOne({
      $or: [{ shopId: id }, { _id: /^[0-9a-fA-F]{24}$/.test(id) ? id : undefined }],
    });
    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found." });
    }

    const loginId = shop.ownerLoginId || shop.shopId;
    shop.ownerLoginId = loginId;
    shop.ownerPasswordHash = saltedHash;
    shop.mustChangePassword = true;
    await shop.save();

    await User.findOneAndUpdate(
      { shopId: shop.shopId },
      {
        $set: {
          role: "SHOP_OWNER",
          shopId: shop.shopId,
          loginId,
          passwordHash: saltedHash,
          mustChangePassword: true,
          name: shop.ownerName || `${shop.name} Owner`,
          phoneNumber: shop.phone,
        },
      },
      { upsert: true }
    );

    return res.status(200).json({
      success: true,
      message: "Shop owner temporary password issued cleanly.",
      loginId,
      temporaryPassword: rawPass,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/admin/shops/:id/block
 */
router.put("/shops/:id/block", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const isBlocked = Boolean(req.body?.isBlocked);
    const shop = await Shop.findOneAndUpdate(
      { $or: [{ shopId: id }, { _id: /^[0-9a-fA-F]{24}$/.test(id) ? id : undefined }] },
      { $set: { isBlocked, ...(isBlocked ? { isActive: false } : {}) } },
      { new: true }
    );
    if (!shop) {
      return res.status(404).json({ success: false, message: "Shop not found." });
    }
    await User.updateMany({ shopId: shop.shopId }, { $set: { isBlocked } }).catch(() => {});
    return res.status(200).json({ success: true, isBlocked, shop });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/payouts & PUT /api/admin/payouts/:id
 */
router.get("/payouts", async (_req: Request, res: Response) => {
  try {
    const payouts = await PayoutRequest.find().sort({ createdAt: -1 }).limit(100);
    return res.status(200).json({ success: true, payouts });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/payouts/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const status = String(req.body?.status || "").toUpperCase();
    if (!["APPROVED", "PAID", "REJECTED"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid payout status." });
    }
    const payout = await PayoutRequest.findOneAndUpdate(
      { $or: [{ requestId: id }, { _id: /^[0-9a-fA-F]{24}$/.test(id) ? id : undefined }] },
      {
        $set: {
          status,
          processedAt: new Date(),
          processedBy: "Admin",
          ...(req.body?.note ? { note: req.body.note } : {}),
        },
      },
      { new: true }
    );
    if (!payout) {
      return res.status(404).json({ success: false, message: "Payout request not found." });
    }
    // Refund deducted wallet balance if Admin rejects payout request
    if (status === "REJECTED") {
      await Partner.findOneAndUpdate({ partnerId: payout.recipientId }, { $inc: { walletBalance: payout.amount } }).catch(() => {});
      if (payout.recipientRole === "RIDER") {
        await DeliveryPartner.findOneAndUpdate({ partnerId: payout.recipientId }, { $inc: { walletBalance: payout.amount } }).catch(() => {});
      } else if (payout.recipientRole === "PROVIDER") {
        await ProviderProfile.findOneAndUpdate({ partnerId: payout.recipientId }, { $inc: { walletBalance: payout.amount } }).catch(() => {});
      }
    }
    return res.status(200).json({ success: true, payout });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/admin/live-tracking
 * Live snapshot of all active orders, bookings, and online drivers/partners with REAL recent GPS for the Admin Map
 */
router.get("/live-tracking", async (_req: Request, res: Response) => {
  try {
    const recentCutoff = new Date(Date.now() - 12 * 3600 * 1000);
    const [activeOrdersRaw, activeBookingsRaw, onlinePartners, completedOrdersRaw, completedBookingsRaw] = await Promise.all([
      Order.find({
        status: {
          $in: [
            "PLACED",
            "SHOP_ACCEPTED",
            "PREPARING",
            "READY_FOR_PICKUP",
            "ADMIN_APPROVED",
            "RIDER_ASSIGNED",
            "RIDER_ACCEPTED",
            "REACHED_SHOP",
            "PICKED_UP",
            "OUT_FOR_DELIVERY",
          ],
        },
      })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean<any[]>(),
      Booking.find({
        status: { $in: ["PLACED", "APPROVED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] },
      })
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean<any[]>(),
      Partner.find({ isDeleted: { $ne: true }, isVerified: true, isBlocked: { $ne: true }, isOnline: true })
        .select("-passwordHash")
        .lean<any[]>(),
      Order.find({ status: "DELIVERED", updatedAt: { $gte: recentCutoff } })
        .sort({ updatedAt: -1 })
        .limit(15)
        .lean<any[]>(),
      Booking.find({ status: "COMPLETED", updatedAt: { $gte: recentCutoff } })
        .sort({ updatedAt: -1 })
        .limit(15)
        .lean<any[]>(),
    ]);

    const partnerById = new Map<string, any>();
    onlinePartners.forEach((p) => {
      if (p.partnerId) partnerById.set(p.partnerId, p);
    });

    const shopIds = Array.from(new Set(activeOrdersRaw.map((o) => o.shopId).filter(Boolean)));
    const shops = shopIds.length > 0 ? await Shop.find({ shopId: { $in: shopIds } }).lean<any[]>() : [];
    const shopMap = new Map<string, any>(shops.map((s) => [s.shopId, s]));

    const activeOrders = activeOrdersRaw.map((o) => {
      const shop = shopMap.get(o.shopId);
      const sCoords = shop?.location?.coordinates;
      const pickupShopLocation =
        Array.isArray(sCoords) &&
        sCoords.length === 2 &&
        !isFakeOrDefaultCoordinate(Number(sCoords[1]), Number(sCoords[0]))
          ? {
              shopId: shop.shopId,
              name: shop.name,
              latitude: Number(sCoords[1]),
              longitude: Number(sCoords[0]),
            }
          : null;
      const assignedPid = o.deliveryInfo?.partnerId || o.assignedPartner?.partnerId || "";
      let validDriverCoords: any = null;
      if (
        assignedPid &&
        o.driverCoords?.latitude &&
        o.driverCoords?.longitude &&
        isRecentLocation(o.driverCoords.updatedAt) &&
        !isFakeOrDefaultCoordinate(o.driverCoords.latitude, o.driverCoords.longitude)
      ) {
        validDriverCoords = o.driverCoords;
      } else if (assignedPid && partnerById.has(assignedPid)) {
        const loc = getValidPartnerLocation(partnerById.get(assignedPid), true);
        if (loc) {
          validDriverCoords = { latitude: loc.latitude, longitude: loc.longitude, heading: 0, updatedAt: loc.updatedAt };
        }
      }
      const dropCoords = o.deliveryAddress?.coordinates;
      const hasDrop =
        Array.isArray(dropCoords) &&
        dropCoords.length === 2 &&
        !isFakeOrDefaultCoordinate(Number(dropCoords[1]), Number(dropCoords[0]));
      const distKm =
        validDriverCoords && hasDrop
          ? haversineDistanceKm(validDriverCoords.latitude, validDriverCoords.longitude, Number(dropCoords[1]), Number(dropCoords[0]))
          : null;
      return {
        ...o,
        driverCoords: validDriverCoords,
        pickupShopLocation,
        liveDistanceKm: distKm,
        etaMinutes: distKm !== null ? estimateEtaMinutes(distKm) : null,
      };
    });

    const activeBookings = activeBookingsRaw.map((b) => {
      const assignedPid = b.assignedPartner?.partnerId || b.providerId || "";
      let validProviderCoords: any = null;
      if (
        assignedPid &&
        b.providerCoords?.latitude &&
        b.providerCoords?.longitude &&
        isRecentLocation(b.providerCoords.updatedAt) &&
        !isFakeOrDefaultCoordinate(b.providerCoords.latitude, b.providerCoords.longitude)
      ) {
        validProviderCoords = b.providerCoords;
      } else if (assignedPid && partnerById.has(assignedPid)) {
        const loc = getValidPartnerLocation(partnerById.get(assignedPid), true);
        if (loc) {
          validProviderCoords = { latitude: loc.latitude, longitude: loc.longitude, heading: 0, updatedAt: loc.updatedAt };
        }
      }
      const custLat = Number(b.selectedAddress?.latitude);
      const custLng = Number(b.selectedAddress?.longitude);
      const distKm =
        validProviderCoords && !isFakeOrDefaultCoordinate(custLat, custLng)
          ? haversineDistanceKm(validProviderCoords.latitude, validProviderCoords.longitude, custLat, custLng)
          : null;
      return {
        ...b,
        providerCoords: validProviderCoords,
        liveDistanceKm: distKm,
        etaMinutes: distKm !== null ? estimateEtaMinutes(distKm) : null,
      };
    });

    const sanitizePartnerGps = (p: any) => {
      const loc = getValidPartnerLocation(p, true);
      return {
        ...p,
        currentLocation: loc
          ? { type: "Point", coordinates: [loc.longitude, loc.latitude], updatedAt: loc.updatedAt }
          : null,
      };
    };

    const onlineRiders = onlinePartners.filter((p) => p.type === "DELIVERY_RIDER").map(sanitizePartnerGps);
    const onlineProviders = onlinePartners.filter((p) => p.type === "TECHNICIAN").map(sanitizePartnerGps);
    const recentCompleted = [
      ...completedOrdersRaw.map((o) => ({
        kind: "ORDER",
        referenceId: o.orderNumber || o.orderId,
        title: `${o.shopName || "Store"} (${(o.items || []).length} items)`,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        partnerName: o.assignedPartner?.name || o.deliveryInfo?.partnerName || "Partner / Admin",
        partnerPhone: o.assignedPartner?.phone || o.deliveryInfo?.partnerPhone || "",
        amount: o.pricing?.total || 0,
        status: "DELIVERED",
        completedAt: o.deliveryInfo?.deliveredAt || o.updatedAt,
      })),
      ...completedBookingsRaw.map((b) => ({
        kind: "BOOKING",
        referenceId: b.bookingId || String(b._id),
        title: b.serviceTitle || b.serviceName || "Service Job",
        customerName: b.customerName,
        customerPhone: b.customerPhone,
        partnerName: b.assignedPartner?.name || b.providerName || "Technician / Admin",
        partnerPhone: b.assignedPartner?.phone || b.providerPhone || "",
        amount: b.pricing?.finalAmount || 0,
        status: "COMPLETED",
        completedAt: b.updatedAt,
      })),
    ].sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());

    return res.status(200).json({
      success: true,
      activeOrders,
      activeBookings,
      onlineRiders,
      onlineProviders,
      recentCompleted,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;

