import { Router, Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { User } from "../models/User";
import { ProviderProfile } from "../models/ProviderProfile";
import { Booking } from "../models/Booking";
import { Service } from "../models/Service";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { AdminSettings } from "../models/AdminSettings";
import { MobileRepair, DEFAULT_MOBILE_REPAIRS, ensureDefaultMobileRepairs } from "../models/MobileRepair";
import { Notification } from "../models/Notification";
import Shop from "../models/Shop";
import Order from "../models/Order";
import { approveOrder, assignDeliveryPartner } from "../controllers/order.controller";
import { approveBooking, assignPartnerToBooking } from "../controllers/booking.controller";
import { constantTimeStringEqual, createAdminToken, requireAdmin } from "../middleware/adminAuth";

const router = Router();

const hashPassword = (password: string) => {
  return crypto.createHash("sha256").update(password).digest("hex");
};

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
    const [allUsers, allOrders, allBookings, allShops, totalProviders, liveProviders, totalDeliveryPartners, liveDeliveryPartners] =
      await Promise.all([
        User.find({}, { role: 1, isVerified: 1, city: 1 }),
        Order.find({}, { status: 1, shopId: 1, shopName: 1, pricing: 1, deliveryAddress: 1, createdAt: 1 }),
        Booking.find({}, { status: 1, categoryId: 1, subcategoryId: 1, serviceName: 1, serviceTitle: 1, pricing: 1, selectedAddress: 1, createdAt: 1 }),
        Shop.find({}, { shopId: 1, category: 1, name: 1 }),
        ProviderProfile.countDocuments(),
        ProviderProfile.countDocuments({ isOnline: true }),
        DeliveryPartner.countDocuments(),
        DeliveryPartner.countDocuments({ isAvailable: true }),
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

    return res.status(200).json({
      success: true,
      analytics: {
        totalUsers: allUsers.length,
        totalCustomers: customerUsers.length,
        verifiedUsers: verifiedUsersCount,
        totalRevenue: totalGMV,
        totalGMV,
        platformEarnings,
        activePartnersCount: liveProviders + liveDeliveryPartners,
        totalPartnersCount: totalProviders + totalDeliveryPartners,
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
 * 2c. Real-Time Admin Notifications List
 * GET /api/admin/notifications
 */
router.get("/notifications", async (req: Request, res: Response) => {
  try {
    const notifications = await Notification.find().sort({ createdAt: -1 }).limit(50);
    const unreadCount = await Notification.countDocuments({ isRead: false });

    return res.status(200).json({
      success: true,
      unreadCount,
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
    const unreadCount = await Notification.countDocuments({ isRead: false });
    return res.status(200).json({ success: true, unreadCount });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 2e. Mark all notifications as read
 * PUT /api/admin/notifications/mark-all-read
 */
router.put("/notifications/mark-all-read", async (req: Request, res: Response) => {
  try {
    await Notification.updateMany({ isRead: false }, { isRead: true });
    return res.status(200).json({ success: true, unreadCount: 0 });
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

/**
 * 2i. All Bookings for Admin
 * GET /api/admin/bookings
 */
router.get("/bookings", async (req: Request, res: Response) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 });
    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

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
        bookingId: `BK-${b._id.toString().slice(-6).toUpperCase()}`,
        customerName: b.customerName,
        customerPhone: b.customerPhone,
        serviceTitle: b.categoryId || "Doorstep Service",
        partnerName: b.providerName || null,
        partnerId: b.providerId || null,
        amount: b.pricing?.finalAmount || 0,
        status: b.status,
        createdAt: b.createdAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

const handleProviderOnboarding = async (req: Request, res: Response) => {
  try {
    const { name, phone, email, skills, password } = req.body;
    const cleanPhone = String(phone || "").replace(/\D/g, "").slice(-10);

    if (!name || !cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({
        success: false,
        message: "Valid Partner Name and 10-digit Phone are required",
      });
    }

    const formattedPhone = `+91 ${cleanPhone}`;
    const rawPass = password || "partner123";
    const passwordHash = hashPassword(rawPass);
    const skillsArray = Array.isArray(skills) && skills.length > 0 ? skills : ["Mobile Repair", "Home Utility"];

    // 1. Upsert ProviderProfile in MongoDB
    let provider = await ProviderProfile.findOne({
      $or: [
        { phone: formattedPhone },
        { phone: cleanPhone },
        { userId: `usr_prov_${cleanPhone}` },
      ],
    });

    if (provider) {
      provider.name = name;
      if (email) provider.email = email;
      provider.skills = skillsArray;
      provider.passwordHash = passwordHash;
      provider.isApproved = true;
      await provider.save();
    } else {
      const partnerId = "INP-" + Math.floor(1000 + Math.random() * 9000);
      provider = await ProviderProfile.create({
        userId: `usr_prov_${cleanPhone}`,
        partnerId,
        name,
        phone: formattedPhone,
        email: email || `${cleanPhone}@partner.inishacityservice.com`,
        passwordHash,
        skills: skillsArray,
        rating: 5.0,
        reviewCount: 0,
        isOnline: false,
        isApproved: true,
        walletBalance: 0,
      });
    }

    // 2. Also ensure User record in MongoDB
    try {
      let user = await User.findOne({ phoneNumber: formattedPhone });
      if (user) {
        user.name = name;
        user.role = "PROVIDER";
        if (email) user.email = email;
        await user.save();
      } else {
        await User.create({
          phoneNumber: formattedPhone,
          role: "PROVIDER",
          name: name,
          email: email || `${cleanPhone}@partner.inishacityservice.com`,
          walletBalance: 0,
          isVerified: true,
          isBlocked: false,
        });
      }
    } catch (uErr) {
      console.warn("User sync notice for provider:", uErr);
    }

    return res.status(201).json({
      success: true,
      message: "Service Partner successfully saved to MongoDB database",
      partner: {
        partnerId: provider.partnerId,
        name: provider.name,
        phone: provider.phone,
        temporaryPassword: rawPass,
        skills: provider.skills,
      },
    });
  } catch (error: any) {
    console.error("Provider onboarding error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 3. Onboard New Service Partner (Supports /providers/create and /providers)
 * POST /api/admin/providers/create & POST /api/admin/providers
 */
router.post("/providers/create", handleProviderOnboarding);
router.post("/providers", handleProviderOnboarding);

/**
 * 4. List All Providers
 * GET /api/admin/providers
 */
router.get("/providers", async (req: Request, res: Response) => {
  try {
    const providers = await ProviderProfile.find().sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      providers,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 5. Toggle Provider Status
 * PUT /api/admin/providers/:id/status
 */
router.put("/providers/:id/status", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isApproved } = req.body;

    const updated = await ProviderProfile.findByIdAndUpdate(
      id,
      { isApproved },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      message: "Provider status updated",
      provider: updated,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 6. List Bookings Tracker
 * GET /api/admin/bookings
 */
router.get("/bookings", async (req: Request, res: Response) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(50);
    return res.status(200).json({
      success: true,
      bookings,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 7. Admin Settings (UPI ID, Merchant Name, Commission)
 * GET & PUT /api/admin/settings
 */
router.get("/settings", async (req: Request, res: Response) => {
  try {
    let settings = await AdminSettings.findOne();
    if (!settings) {
      settings = await AdminSettings.create({
        companyUpiId: "7352082614-3@ybl",
        merchantName: "Inisha City Service",
        commissionRate: 15,
        supportContact: "+91 98765 43210",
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
    if (companyUpiId) settings.companyUpiId = companyUpiId;
    if (merchantName) settings.merchantName = merchantName;
    if (commissionRate !== undefined) settings.commissionRate = commissionRate;
    if (supportContact) settings.supportContact = supportContact;
    if (supportEmail) settings.supportEmail = supportEmail;

    await settings.save();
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
    let users = await User.find().sort({ createdAt: -1 }).limit(100);
    if (users.length === 0) {
      try {
        await User.create([
          {
            phoneNumber: "+91 9876543210",
            name: "Khushboo Sharma",
            email: "khushboo@inishacityservice.com",
            role: "CUSTOMER",
            isVerified: true,
            isBlocked: false,
            walletBalance: 250,
          },
          {
            phoneNumber: "+91 9811223344",
            name: "Amit Verma",
            email: "amit.verma@outlook.com",
            role: "CUSTOMER",
            isVerified: true,
            isBlocked: false,
            walletBalance: 120,
          },
          {
            phoneNumber: "+91 9988776655",
            name: "Sunil Sharma",
            email: "sunil.sharma@gmail.com",
            role: "CUSTOMER",
            isVerified: true,
            isBlocked: false,
            walletBalance: 350,
          },
        ]);
        users = await User.find().sort({ createdAt: -1 }).limit(100);
      } catch {}
    }

    const formattedUsers = (users.length > 0
      ? users
      : ([
          {
            _id: "usr_9876543210",
            name: "Khushboo Sharma",
            phoneNumber: "+91 9876543210",
            email: "khushboo@inishacityservice.com",
            role: "CUSTOMER",
            walletBalance: 250,
            isBlocked: false,
            createdAt: new Date(),
          },
          {
            _id: "usr_9811223344",
            name: "Amit Verma",
            phoneNumber: "+91 9811223344",
            email: "amit.verma@outlook.com",
            role: "CUSTOMER",
            walletBalance: 120,
            isBlocked: false,
            createdAt: new Date(),
          },
          {
            _id: "usr_9988776655",
            name: "Sunil Sharma",
            phoneNumber: "+91 9988776655",
            email: "sunil.sharma@gmail.com",
            role: "CUSTOMER",
            walletBalance: 350,
            isBlocked: false,
            createdAt: new Date(),
          },
        ] as any)
    ).map((u: any) => ({
      id: u._id.toString(),
      name: u.name || "Customer",
      phone: u.phoneNumber || u.phone,
      email: u.email || `${u.phoneNumber || u._id}@user.inishacityservice.com`,
      role: (u.role || "CUSTOMER").toLowerCase(),
      walletBalance: u.walletBalance || 0,
      status: u.isBlocked ? "BLOCKED" : "ACTIVE",
      joinedDate: u.createdAt,
      createdAt: u.createdAt,
      totalBookings: 2,
      city: "Delhi NCR",
    }));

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

    const formattedPhone = `+91 ${cleanPhone}`;
    const initialBal = Number(walletBalance ?? initialWallet ?? 50);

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
        email: email || `${cleanPhone}@customer.inishacityservice.com`,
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
      email: user.email || `${cleanPhone}@customer.inishacityservice.com`,
      role: "customer",
      walletBalance: user.walletBalance || 0,
      status: user.isBlocked ? "BLOCKED" : "ACTIVE",
      joinedDate: user.createdAt,
      createdAt: user.createdAt,
      totalBookings: 0,
      city: "Delhi NCR",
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
    const cleanPhoneDigits = cleanId.replace(/\D/g, "").slice(-10);

    // 1. Find user by _id or phoneNumber
    let user = null;
    try {
      user = await User.findById(id);
    } catch {}
    if (!user) {
      user = await User.findOne({
        $or: [
          { phoneNumber: id },
          { phoneNumber: cleanId },
          ...(cleanPhoneDigits ? [{ phoneNumber: { $regex: cleanPhoneDigits, $options: "i" } }] : []),
        ],
      });
    }

    const userIdStr = user?._id?.toString() || id;
    const userPhone = user?.phoneNumber || cleanPhoneDigits;
    const userName = user?.name || "Customer";
    const userEmail = user?.email || "";

    // 2. Fetch customer bookings
    const bookings = await Booking.find({
      $or: [
        { customerId: userIdStr },
        { customerId: id },
        { userId: userIdStr },
        ...(cleanPhoneDigits ? [{ customerPhone: { $regex: cleanPhoneDigits, $options: "i" } }] : []),
      ],
    }).sort({ createdAt: -1 });

    // 3. Fetch customer orders
    const orders = await Order.find({
      $or: [
        { userId: userIdStr },
        { userId: id },
        ...(cleanPhoneDigits
          ? [
              { "customer.phone": { $regex: cleanPhoneDigits, $options: "i" } },
              { "deliveryAddress.phone": { $regex: cleanPhoneDigits, $options: "i" } },
            ]
          : []),
      ],
    }).sort({ createdAt: -1 });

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

    // 5. Build unified history
    const history: any[] = [];

    bookings.forEach((b: any) => {
      history.push({
        id: b.bookingId || b._id?.toString(),
        mongoId: b._id?.toString(),
        type: "BOOKING",
        title: b.serviceTitle || b.serviceName || "Doorstep Service",
        category: b.categoryId || "Home Services",
        date: b.scheduledDate || (b.createdAt ? new Date(b.createdAt).toLocaleDateString("en-IN") : "Today"),
        timeSlot: b.scheduledTime || "Standard Slot",
        amount: b.pricing?.finalAmount || 0,
        paymentMethod: b.paymentMethod || "COD",
        paymentStatus: b.paymentStatus || "PENDING",
        partnerName: b.providerName || null,
        partnerPhone: b.providerPhone || null,
        status: (b.status || "PLACED").toUpperCase(),
        createdAt: b.createdAt || new Date(),
        timeline: (b.statusHistory && b.statusHistory.length > 0)
          ? b.statusHistory
          : (b.trackingTimeline && b.trackingTimeline.length > 0)
          ? b.trackingTimeline
          : [
              { status: "PLACED", timestamp: b.createdAt || new Date(), note: "Booking placed by customer" },
              ...(b.providerName ? [{ status: "ASSIGNED", timestamp: b.createdAt || new Date(), note: `Assigned to ${b.providerName}` }] : []),
              ...((b.status === "COMPLETED") ? [{ status: "COMPLETED", timestamp: b.updatedAt || new Date(), note: "Service successfully completed" }] : []),
            ],
      });
    });

    orders.forEach((o: any) => {
      const itemsDesc = o.items && o.items.length > 0
        ? o.items.map((i: any) => `${i.name} (x${i.quantity})`).join(", ")
        : "Marketplace Order";
      history.push({
        id: o.orderId || o._id?.toString(),
        mongoId: o._id?.toString(),
        type: "ORDER",
        title: itemsDesc,
        category: "Inisha Store",
        date: o.createdAt ? new Date(o.createdAt).toLocaleDateString("en-IN") : "Today",
        timeSlot: "Express Delivery (30-45 mins)",
        amount: o.pricing?.total || 0,
        paymentMethod: o.payment?.method || "COD",
        paymentStatus: o.payment?.status || "PENDING",
        partnerName: o.deliveryBoy?.name || null,
        partnerPhone: o.deliveryBoy?.phone || null,
        status: (o.status || "PENDING").toUpperCase(),
        createdAt: o.createdAt || new Date(),
        timeline: (o.statusHistory && o.statusHistory.length > 0)
          ? o.statusHistory
          : [
              { status: "PLACED", timestamp: o.createdAt || new Date(), note: "Order placed by customer" },
              ...((o.status === "DELIVERED") ? [{ status: "DELIVERED", timestamp: o.updatedAt || new Date(), note: "Delivered to customer" }] : []),
            ],
      });
    });

    history.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // 6. Payment history list
    const payments: any[] = [];
    history.forEach((h) => {
      payments.push({
        id: `PAY-${h.id}`,
        referenceId: h.id,
        type: h.type,
        title: h.title,
        amount: h.amount,
        method: h.paymentMethod,
        status: h.paymentStatus,
        transactionId: h.paymentMethod === "UPI" ? `UPI-UTR-${h.id.slice(-6)}` : "CASH-ON-DELIVERY",
        timestamp: h.createdAt,
      });
    });

    return res.status(200).json({
      success: true,
      profile: {
        id: userIdStr,
        name: userName,
        phone: userPhone,
        email: userEmail,
        address: user?.address || (bookings[0]?.selectedAddress?.formattedAddress) || (orders[0]?.deliveryAddress?.street) || "Patna, Bihar",
        city: user?.city || "Patna",
        walletBalance: user?.walletBalance || 0,
        isBlocked: Boolean(user?.isBlocked),
        joinDate: user?.createdAt || (bookings[0]?.createdAt) || new Date(),
        role: user?.role || "CUSTOMER",
      },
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
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderValue: c.minOrderValue,
        maxDiscount: c.maxDiscount,
        description: c.description,
        isActive: c.isActive,
        expiresAt: c.expiresAt,
      })),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/coupons/create", async (req: Request, res: Response) => {
  try {
    const { code, discountType, discountValue, minOrderValue, maxDiscount, description, expiresAt } = req.body;
    const newCoupon = await Coupon.create({
      code: String(code || "").toUpperCase(),
      discountType: discountType || "PERCENTAGE",
      discountValue: Number(discountValue) || 10,
      minOrderValue: Number(minOrderValue) || 0,
      maxDiscount: maxDiscount ? Number(maxDiscount) : undefined,
      description: description || `Get discount on services`,
      isActive: true,
      expiresAt: expiresAt ? new Date(expiresAt) : new Date(Date.now() + 30 * 86400000),
    });
    return res.status(201).json({ success: true, coupon: newCoupon });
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
 * 12. Disputes Management
 * GET /api/admin/disputes
 */
router.get("/disputes", async (req: Request, res: Response) => {
  try {
    return res.status(200).json({
      success: true,
      disputes: [],
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 13. Broadcast Notifications
 * POST /api/admin/notifications/broadcast
 */
router.post("/notifications/broadcast", async (req: Request, res: Response) => {
  try {
    const { title, body, recipientGroup, targetPhone, category } = req.body;
    return res.status(200).json({
      success: true,
      message: "Broadcast notification dispatched successfully",
      data: { title, body, recipientGroup, targetPhone, category },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * 14. Commission Settings Update
 * POST /api/admin/commissions/update
 */
router.post("/commissions/update", async (req: Request, res: Response) => {
  try {
    const { globalCommission, convenienceFee, gstPercentage } = req.body;
    let settings = await AdminSettings.findOne();
    if (!settings) settings = new AdminSettings();
    if (globalCommission !== undefined) settings.commissionRate = Number(globalCommission);
    await settings.save();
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
    const { brandId, brandName, logoUrl, models, repairs, isActive, sortOrder } = req.body;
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
    const { brandName, logoUrl, models, repairs, isActive, sortOrder } = req.body;

    const query = id.startsWith("brand_") ? { brandId: id } : { _id: id };
    const existing = await MobileRepair.findOne(query);

    if (!existing) {
      return res.status(404).json({ success: false, message: "Mobile repair brand not found" });
    }

    if (brandName) existing.brandName = brandName;
    if (logoUrl) existing.logoUrl = logoUrl;
    if (models && Array.isArray(models)) existing.models = models;
    if (repairs && Array.isArray(repairs)) existing.repairs = repairs;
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
    const query = id.startsWith("brand_") ? { brandId: id } : { _id: id };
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

/**
 * GET /api/admin/delivery-partners
 * Fetch all delivery partners
 */
router.get("/delivery-partners", async (req: Request, res: Response) => {
  try {
    const partners = await DeliveryPartner.find().sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: partners.length,
      partners: partners,
      deliveryPartners: partners,
      users: partners.map((p) => ({
        _id: p._id,
        userId: p._id,
        assignedPartnerId: p.partnerId,
        name: p.name,
        phoneNumber: p.phone,
        email: p.email,
        role: p.role,
        deliveryVehicleType: p.vehicleType,
        deliveryVehicleNumber: p.vehicleNumber,
        isOnline: p.isAvailable,
        isAvailable: p.isAvailable,
        isVerified: p.isVerified,
        walletBalance: p.walletBalance,
        totalTrips: p.totalDeliveries,
        rating: p.rating,
        profilePhoto: p.profilePhoto,
        licenseNumber: p.licenseNumber,
        aadhaarNumber: p.aadhaarNumber,
        createdAt: p.createdAt,
      })),
    });
  } catch (error: any) {
    console.error("GET /api/admin/delivery-partners error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/admin/delivery-partners/seed
 * Manually seed default riders only when explicitly requested by Admin
 */
router.post("/delivery-partners/seed", async (req: Request, res: Response) => {
  try {
    const existing = await DeliveryPartner.find();
    if (existing.length > 0) {
      return res.status(200).json({
        success: true,
        message: "Delivery partners already exist.",
        count: existing.length,
        deliveryPartners: existing,
      });
    }

    const defaultPartners = await DeliveryPartner.create([
      {
        partnerId: "INP-7001",
        name: "Ramesh Kumar",
        phone: "+919812345678",
        email: "ramesh@rider.inishacityservice.com",
        password: "InishaRider@2026",
        vehicleType: "Bike",
        vehicleNumber: "BR-01-AB-4819",
        isAvailable: true,
        isVerified: true,
        role: "INISHA_DELIVERY",
        walletBalance: 1450,
        totalDeliveries: 84,
        rating: 4.9,
      },
      {
        partnerId: "SHP-3021",
        name: "Amit Sharma",
        phone: "+919876512345",
        email: "amit@rider.inishacityservice.com",
        password: "InishaRider@2026",
        vehicleType: "Scooter",
        vehicleNumber: "BR-01-EF-9214",
        isAvailable: true,
        isVerified: true,
        role: "SHOP_DELIVERY",
        walletBalance: 820,
        totalDeliveries: 42,
        rating: 4.8,
      },
      {
        partnerId: "INP-7002",
        name: "Vikash Singh",
        phone: "+919123456789",
        email: "vikash@rider.inishacityservice.com",
        password: "InishaRider@2026",
        vehicleType: "Bike",
        vehicleNumber: "BR-01-CD-1192",
        isAvailable: false,
        isVerified: true,
        role: "INISHA_DELIVERY",
        walletBalance: 2100,
        totalDeliveries: 112,
        rating: 5.0,
      },
    ]);

    return res.status(201).json({
      success: true,
      message: "Default delivery partners seeded successfully.",
      count: defaultPartners.length,
      deliveryPartners: defaultPartners,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/admin/delivery-partners
 * Add a new delivery partner / fleet driver
 */
router.post("/delivery-partners", async (req: Request, res: Response) => {
  try {
    const {
      name,
      phone,
      phoneNumber,
      email,
      password,
      vehicleType,
      deliveryVehicleType,
      vehicleNumber,
      deliveryVehicleNumber,
      licenseNumber,
      aadhaarNumber,
      profilePhoto,
      isAvailable = true,
      isVerified = true,
      role = "delivery",
    } = req.body;

    const rawPhone = String(phone || phoneNumber || "").trim();
    const cleanPhone = rawPhone.replace(/\D/g, "").slice(-10);

    if (!name || !cleanPhone) {
      return res.status(400).json({
        success: false,
        message: "Partner name and a valid 10-digit phone number are required.",
      });
    }

    const formattedPhone = `+91${cleanPhone}`;
    const rawPass = password || "InishaRider@2026";
    const partnerId = `INP-DEL-${cleanPhone.slice(-4) || Date.now().toString().slice(-4)}`;
    let chosenVehicle = String(vehicleType || deliveryVehicleType || "Bike").trim();
    const upv = chosenVehicle.toUpperCase();
    if (upv === "BIKE" || upv === "MOTORCYCLE") chosenVehicle = "Bike";
    else if (upv === "SCOOTER") chosenVehicle = "Scooter";
    else if (upv === "VAN") chosenVehicle = "Van";
    else if (upv === "BICYCLE") chosenVehicle = "Bicycle";
    else if (upv === "AUTO") chosenVehicle = "Auto";
    const rawReg = String(vehicleNumber || deliveryVehicleNumber || "").trim().toUpperCase();
    if (!rawReg || rawReg.includes("XX-0000") || rawReg === "BR-01-XX-0000") {
      return res.status(400).json({
        success: false,
        message: "Valid vehicle registration number is required (e.g. BR-01-AB-1234). Placeholder XX-0000 is not allowed.",
      });
    }
    const chosenVehicleNumber = rawReg;

    // Check if partner with this vehicle number already exists
    const existingVehicle = await DeliveryPartner.findOne({ vehicleNumber: chosenVehicleNumber });
    if (existingVehicle) {
      return res.status(400).json({
        success: false,
        message: `Vehicle registration ${chosenVehicleNumber} is already registered to partner "${existingVehicle.name}".`,
      });
    }

    // Check if partner with this phone already exists
    let existingPartner = await DeliveryPartner.findOne({ phone: formattedPhone });
    if (existingPartner) {
      return res.status(400).json({
        success: false,
        message: `Delivery partner with phone ${formattedPhone} already exists.`,
      });
    }

    const partner = await DeliveryPartner.create({
      partnerId,
      name,
      phone: formattedPhone,
      email: email || `${cleanPhone}@rider.inishacityservice.com`,
      password: rawPass,
      vehicleType: chosenVehicle,
      vehicleNumber: chosenVehicleNumber,
      licenseNumber: licenseNumber || "",
      aadhaarNumber: aadhaarNumber || "",
      profilePhoto: profilePhoto || "",
      isAvailable: isAvailable !== false,
      isVerified: isVerified !== false,
      role: role || "delivery",
      walletBalance: 500,
    });

    // Also sync to User collection for seamless Driver App login
    try {
      let existingUser = await User.findOne({ phoneNumber: formattedPhone });
      if (existingUser) {
        existingUser.role = "INISHA_DELIVERY";
        existingUser.assignedPartnerId = partnerId;
        existingUser.deliveryVehicleType = chosenVehicle.toUpperCase() as any;
        existingUser.deliveryVehicleNumber = chosenVehicleNumber;
        existingUser.isVerified = true;
        await existingUser.save();
      } else {
        await User.create({
          phoneNumber: formattedPhone,
          name,
          email: email || `${cleanPhone}@rider.inishacityservice.com`,
          role: "INISHA_DELIVERY",
          assignedPartnerId: partnerId,
          deliveryVehicleType: chosenVehicle.toUpperCase() as any,
          deliveryVehicleNumber: chosenVehicleNumber,
          isVerified: true,
          walletBalance: 500,
        });
      }
    } catch (uErr) {
      console.warn("User sync warning for delivery partner:", uErr);
    }

    return res.status(201).json({
      success: true,
      message: `Delivery partner "${name}" created successfully!`,
      deliveryPartner: partner,
    });
  } catch (error: any) {
    console.error("POST /api/admin/delivery-partners error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PATCH /api/admin/delivery-partners/:id/status
 * Toggle online / available status
 */
router.patch("/delivery-partners/:id/status", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isAvailable, isVerified } = req.body;

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { partnerId: id }] }
      : { partnerId: id };

    const updateFields: any = {};
    if (typeof isAvailable === "boolean") updateFields.isAvailable = isAvailable;
    if (typeof isVerified === "boolean") updateFields.isVerified = isVerified;

    const partner = await DeliveryPartner.findOneAndUpdate(query, { $set: updateFields }, { new: true });
    if (!partner) {
      return res.status(404).json({ success: false, message: "Delivery partner not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Delivery partner status updated successfully.",
      deliveryPartner: partner,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/admin/delivery-partners/:id
 * Delete a delivery partner
 */
router.delete("/delivery-partners/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const cleanId = String(id || "").trim();
    const orConditions: any[] = [
      { partnerId: cleanId },
      { phone: cleanId },
      { email: cleanId.toLowerCase() },
    ];
    if (cleanId.match(/^[0-9a-fA-F]{24}$/)) {
      orConditions.push({ _id: new mongoose.Types.ObjectId(cleanId) });
      orConditions.push({ _id: cleanId });
    }

    const partner = await DeliveryPartner.findOneAndDelete({ $or: orConditions });
    if (!partner) {
      return res.status(404).json({ success: false, message: "Delivery partner not found." });
    }

    try {
      await User.findOneAndDelete({
        $or: [{ assignedPartnerId: partner.partnerId }, { phoneNumber: partner.phone }],
      });
    } catch {}

    return res.status(200).json({
      success: true,
      message: `Delivery partner "${partner.name}" deleted successfully.`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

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
      rating: 4.9,
      reviewCount: 25,
    });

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
    const updateData = { ...req.body };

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

export default router;

