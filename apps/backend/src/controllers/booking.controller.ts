import { Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { Booking } from "../models/Booking";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { Partner } from "../models/Partner";
import { User } from "../models/User";
import Shop from "../models/Shop";
import { calculateDistanceKm, checkServiceability } from "../services/serviceability.service";
import { dispatchNotification } from "../services/notification.service";
import { AuthenticatedRequest, verifyJwtToken } from "../middleware/auth.middleware";
import {
  generateTaxInvoicePdf,
  signInvoiceDownloadToken,
  verifyInvoiceDownloadToken,
} from "../utils/pdfInvoice";
import {
  assignBookingAtomic,
  getValidPartnerLocation,
  isFakeOrDefaultCoordinate,
  isRecentLocation,
  releasePartnerSlotAtomic,
  sendWithdrawalToPartner,
  unassignJobAtomic,
} from "../services/partnerDispatch.service";
import {
  buildExactPhoneVariants,
  formatHumanServiceLabel,
  normalizeBookingStatus,
  normalizePhoneLast10,
  resolveMobileRepairPricing,
  resolveServiceAndPricing,
  validateBookingTransition,
} from "../utils/bookingLifecycle";

const VALID_PAYMENT_METHODS = ["UPI", "WALLET", "CASH_AFTER_SERVICE"] as const;
const PARTNER_ROLES = new Set(["PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY", "DELIVERY"]);

const sanitizeBookingForPartner = (booking: any) => {
  const result = booking?.toObject ? booking.toObject() : { ...booking };
  delete result.otp;
  delete result.startServiceOtp;
  return result;
};

const serializeBookingForCaller = (req: AuthenticatedRequest, booking: any) =>
  PARTNER_ROLES.has(String(req.user?.role || "").toUpperCase())
    ? sanitizeBookingForPartner(booking)
    : booking;

const emitBookingToRooms = (io: any, booking: any, payload: Record<string, any>) => {
  if (!io || !booking) return;
  const ref = String(booking.bookingId || booking._id);
  const mongoId = String(booking._id);
  const custPhone = normalizePhoneLast10(booking.customerPhone || "");
  const partPhone = normalizePhoneLast10(booking.providerPhone || "");

  const rooms = new Set<string>([
    "admins",
    `booking_${ref}`,
    `booking_${mongoId}`,
    ...(booking.customerId ? [`user:${booking.customerId}`] : []),
    ...(booking.userId ? [`user:${String(booking.userId)}`] : []),
    ...(custPhone ? [`user:${custPhone}`] : []),
    ...(booking.providerId ? [`partner:${booking.providerId}`] : []),
    ...(booking.providerProfileId ? [`partner:${booking.providerProfileId}`] : []),
    ...(booking.deliveryPartnerId ? [`partner:${booking.deliveryPartnerId}`] : []),
    ...(partPhone ? [`partner:${partPhone}`] : []),
  ]);

  rooms.forEach((room) => {
    io.to(room).emit(`booking:${ref}:status`, payload);
    io.to(room).emit("booking:status_update", payload);
    io.to(room).emit("booking:status-changed", payload);
  });
};

const isAssignedPartnerForBooking = (req: AuthenticatedRequest, booking: any): boolean => {
  if (req.user?.role === "ADMIN") return true;
  const rawUserId = String(req.user?.id || req.user?.userId || "");
  const partnerIdClaim = String(req.user?.assignedPartnerId || "");
  const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
  const bookingPartnerPhone = normalizePhoneLast10(
    booking?.assignedPartner?.phone || booking?.providerPhone || ""
  );
  const candidateIds = [
    booking?.providerId,
    booking?.providerProfileId,
    booking?.deliveryPartnerId,
    booking?.assignedPartner?.id,
    booking?.assignedPartner?.partnerId,
    booking?.assignedPartner?.providerProfileId,
    booking?.assignedPartner?.deliveryPartnerId,
  ]
    .filter(Boolean)
    .map(String);

  if (rawUserId && candidateIds.includes(rawUserId)) return true;
  if (partnerIdClaim && candidateIds.includes(partnerIdClaim)) return true;
  if (cleanPhone && bookingPartnerPhone && cleanPhone === bookingPartnerPhone) return true;
  return false;
};

const isBookingParticipantOrAdmin = (req: AuthenticatedRequest, booking: any): boolean => {
  if (req.user?.role === "ADMIN") return true;
  const rawUserId = String(req.user?.id || req.user?.userId || "");
  const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
  const bookingPhone = normalizePhoneLast10(booking?.customerPhone || "");
  if (rawUserId && (String(booking?.userId) === rawUserId || booking?.customerId === rawUserId)) return true;
  if (cleanPhone && bookingPhone && cleanPhone === bookingPhone) return true;
  return isAssignedPartnerForBooking(req, booking);
};

// In-memory fallback map for active bookings telemetry when running offline or testing
export const telemetryStore = new Map<
  string,
  { latitude: number; longitude: number; heading?: number; updatedAt: number }
>();

/**
 * 1. Create a new booking
 * POST /api/bookings
 */
export const createBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to book a service.",
      });
    }

    const {
      customerName,
      customerPhone,
      categoryId,
      subcategoryId,
      serviceId,
      serviceName,
      serviceTitle,
      formValues,
      selectedAddress,
      paymentMethod,
      scheduledDate,
      scheduledTime,
      idempotencyKey: rawKey,
    } = req.body;

    const idempotencyKey =
      String(rawKey || req.headers["x-idempotency-key"] || "").trim() || undefined;

    if (idempotencyKey) {
      const existingBooking = await Booking.findOne({ idempotencyKey });
      if (existingBooking) {
        return res.status(200).json({
          success: true,
          message: `Booking #${existingBooking.bookingId} already recorded.`,
          booking: existingBooking,
          deduplicated: true,
        });
      }
    }

    if (!scheduledDate || !String(scheduledDate).trim()) {
      return res.status(400).json({ success: false, message: "scheduledDate is required." });
    }
    if (!scheduledTime || !String(scheduledTime).trim()) {
      return res.status(400).json({ success: false, message: "scheduledTime slot is required." });
    }
    if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Invalid paymentMethod. Must be one of: ${VALID_PAYMENT_METHODS.join(", ")}.`,
      });
    }

    const lat = Number(selectedAddress?.latitude);
    const lng = Number(selectedAddress?.longitude);
    if (
      !selectedAddress ||
      !String(selectedAddress.formattedAddress || "").trim() ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      isFakeOrDefaultCoordinate(lat, lng)
    ) {
      return res.status(400).json({
        success: false,
        message: "Delivery address with valid latitude and longitude is required to book a service.",
      });
    }

    const svcCheck = await checkServiceability(
      {
        lat,
        lng,
        pincode: selectedAddress.pincode,
        state: selectedAddress.state,
        district: selectedAddress.district,
        block: selectedAddress.block,
        city: selectedAddress.city,
        wardNumber: selectedAddress.wardNumber,
      },
      { requireCoordinates: true, bypassZeroAreaInTest: true }
    );
    if (!svcCheck.serviceable) {
      return res.status(422).json({
        success: false,
        code: "UNSERVICEABLE_AREA",
        serviceable: false,
        message: svcCheck.message || "Not serviceable in your area.",
      });
    }

    const catalogPricing = await resolveServiceAndPricing({
      categoryId,
      subcategoryId,
      serviceId,
      serviceName,
      serviceTitle,
      formValues: formValues || {},
    });
    if (!catalogPricing) {
      return res.status(400).json({
        success: false,
        message: "Selected service pricing could not be verified from catalog.",
      });
    }

    // OTP is generated ONLY when Admin assigns a real specialist
    const startServiceOtp = "";

    let userObjectId: mongoose.Types.ObjectId;
    let existingUser: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
      existingUser = await User.findById(userObjectId).catch(() => null);
    } else {
      const phoneVariants = buildExactPhoneVariants(req.user?.phoneNumber || customerPhone || "");
      existingUser = phoneVariants.length > 0 ? await User.findOne({ phoneNumber: { $in: phoneVariants } }) : null;
      if (!existingUser) {
        return res.status(401).json({
          success: false,
          message: "Customer account not found. Please sign in before booking.",
        });
      }
      userObjectId = existingUser._id as mongoose.Types.ObjectId;
    }

    const resolvedCustomerName =
      customerName && customerName !== "Customer"
        ? customerName
        : existingUser?.name && existingUser.name !== "Customer"
        ? existingUser.name
        : req.user?.name || "Customer";

    const resolvedCustomerPhone =
      customerPhone || existingUser?.phoneNumber || req.user?.phoneNumber || "";

    const resolvedServiceName = catalogPricing.serviceTitle;
    const generatedBookingId = `BK-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;

    // Handle WALLET deduction atomically if paying via wallet
    let initialPaymentStatus: "PENDING" | "UNDER_REVIEW" | "SUCCESS" = "PENDING";
    if (paymentMethod === "WALLET") {
      if (!existingUser || (existingUser.walletBalance || 0) < catalogPricing.finalAmount) {
        return res.status(400).json({
          success: false,
          message: "Insufficient wallet balance for this booking.",
        });
      }
      existingUser.walletBalance = (existingUser.walletBalance || 0) - catalogPricing.finalAmount;
      await existingUser.save();
      initialPaymentStatus = "SUCCESS";
    }

    const newBooking = await Booking.create({
      bookingId: generatedBookingId,
      userId: userObjectId,
      customerId: userObjectId.toString(),
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      providerId: null,
      providerProfileId: null,
      deliveryPartnerId: null,
      providerName: "",
      providerPhone: "",
      providerVehicle: "",
      providerRating: 0,
      categoryId: categoryId || catalogPricing.categorySlug,
      categoryName: catalogPricing.categoryName,
      subcategoryId: subcategoryId || "sub_standard",
      serviceTitle: resolvedServiceName,
      serviceName: resolvedServiceName,
      formValues: formValues || {},
      selectedAddress: {
        state: selectedAddress.state || "",
        district: selectedAddress.district || "",
        block: selectedAddress.block || "",
        city: selectedAddress.city || "",
        ...(selectedAddress.wardNumber ? { wardNumber: Number(selectedAddress.wardNumber) } : {}),
        mohalla: selectedAddress.mohalla || "",
        road: selectedAddress.road || "",
        houseNo: selectedAddress.houseNo || "",
        pincode: selectedAddress.pincode || "",
        contactName: selectedAddress.contactName || "",
        receiverPhone: selectedAddress.receiverPhone || "",
        formattedAddress: String(selectedAddress.formattedAddress).trim(),
        landmark: selectedAddress.landmark || "",
        latitude: lat,
        longitude: lng,
      },
      status: "PENDING_ADMIN_APPROVAL",
      assignedPartner: null,
      otp: "",
      startServiceOtp: "",
      paymentMethod,
      paymentStatus: initialPaymentStatus,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      pricing: {
        basePrice: catalogPricing.basePrice,
        tax: catalogPricing.tax,
        commission: catalogPricing.commission,
        couponDiscount: 0,
        addOnPrice: catalogPricing.addOnPrice,
        providerEarnings: catalogPricing.providerEarnings,
        finalAmount: catalogPricing.finalAmount,
      },
      timeline: [
        {
          status: "PENDING_ADMIN_APPROVAL",
          timestamp: new Date(),
          by: {
            role: req.user?.role || "CUSTOMER",
            id: userObjectId.toString(),
            name: resolvedCustomerName,
          },
          note: `Service request placed for ${resolvedServiceName}. Awaiting Admin approval.`,
        },
      ],
      scheduledDate: String(scheduledDate).trim(),
      scheduledTime: String(scheduledTime).trim(),
    });

    const io = req.app.get("io");
    const refId = newBooking.bookingId || newBooking._id.toString();
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "NEW_BOOKING",
      title: "New Service Booking!",
      message: `${resolvedCustomerName} placed a booking for ${resolvedServiceName} (₹${newBooking.pricing?.finalAmount || 0})`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/bookings?search=${encodeURIComponent(refId)}`,
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "admin:booking:new",
      socketPayload: {
        bookingId: refId,
        service: resolvedServiceName,
        paymentMethod: newBooking.paymentMethod,
        address: newBooking.selectedAddress?.formattedAddress,
      },
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: userObjectId.toString(),
      recipientPhone: resolvedCustomerPhone,
      type: "NEW_BOOKING",
      title: "Booking Placed",
      message: `Your booking #${refId} for ${resolvedServiceName} is awaiting confirmation.`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: { bookingId: refId, status: "PENDING_ADMIN_APPROVAL", timeline: newBooking.timeline },
    });

    return res.status(201).json({
      success: true,
      booking: newBooking,
      startServiceOtp,
    });
  } catch (error: any) {
    console.error("createBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 1b. Create a Doorstep Mobile Repair Booking
 * POST /api/bookings/repair
 */
export const createRepairBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to book a repair.",
      });
    }

    const {
      brand,
      model,
      selectedIssues,
      customProblem,
      address,
      customerName,
      customerPhone,
      scheduledDate,
      scheduledTime,
      paymentMethod,
      idempotencyKey: rawRepairKey,
    } = req.body;

    const idempotencyKey =
      String(rawRepairKey || req.headers["x-idempotency-key"] || "").trim() || undefined;
    if (idempotencyKey) {
      const existingRepair = await Booking.findOne({ idempotencyKey });
      if (existingRepair) {
        return res.status(200).json({
          success: true,
          message: `Repair booking #${existingRepair.bookingId} already recorded.`,
          booking: existingRepair,
          deduplicated: true,
        });
      }
    }

    if (!scheduledDate || !String(scheduledDate).trim()) {
      return res.status(400).json({ success: false, message: "scheduledDate is required." });
    }
    if (!scheduledTime || !String(scheduledTime).trim()) {
      return res.status(400).json({ success: false, message: "scheduledTime is required." });
    }
    if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Invalid paymentMethod. Must be one of: ${VALID_PAYMENT_METHODS.join(", ")}.`,
      });
    }

    const formattedAddress =
      typeof address === "string"
        ? address.trim()
        : String(address?.formattedAddress || address?.address || address?.street || "").trim();
    const structuredRepairAddr =
      typeof address === "object" && address !== null ? address : (req.body || {});
    const latitude = Number(
      typeof address === "object" && address !== null ? address.latitude : req.body?.latitude
    );
    const longitude = Number(
      typeof address === "object" && address !== null ? address.longitude : req.body?.longitude
    );

    if (
      !formattedAddress ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      isFakeOrDefaultCoordinate(latitude, longitude)
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid service address with latitude and longitude is required.",
      });
    }

    const repairSvcCheck = await checkServiceability(
      {
        lat: latitude,
        lng: longitude,
        pincode: structuredRepairAddr?.pincode,
        state: structuredRepairAddr?.state,
        district: structuredRepairAddr?.district,
        block: structuredRepairAddr?.block,
        city: structuredRepairAddr?.city,
        wardNumber: structuredRepairAddr?.wardNumber,
      },
      { requireCoordinates: true, bypassZeroAreaInTest: true }
    );
    if (!repairSvcCheck.serviceable) {
      return res.status(422).json({
        success: false,
        code: "UNSERVICEABLE_AREA",
        serviceable: false,
        message: repairSvcCheck.message || "Not serviceable in your area.",
      });
    }

    const repairPricing = await resolveMobileRepairPricing({ brand, model, selectedIssues });
    if (!repairPricing) {
      return res.status(400).json({
        success: false,
        message: "Valid repair issues from catalog are required to compute booking price.",
      });
    }

    // OTP is generated ONLY when Admin assigns a real specialist
    const startServiceOtp = "";

    let userObjectId: mongoose.Types.ObjectId;
    let existingUser: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
      existingUser = await User.findById(userObjectId).catch(() => null);
    } else {
      const phoneVariants = buildExactPhoneVariants(req.user?.phoneNumber || customerPhone || "");
      existingUser = phoneVariants.length > 0 ? await User.findOne({ phoneNumber: { $in: phoneVariants } }) : null;
      if (!existingUser) {
        return res.status(401).json({
          success: false,
          message: "Customer account not found. Please sign in first.",
        });
      }
      userObjectId = existingUser._id as mongoose.Types.ObjectId;
    }

    const issuesList = Array.isArray(selectedIssues)
      ? selectedIssues.map((it) => (typeof it === "string" ? it : it?.name || JSON.stringify(it)))
      : [];

    const repairTitle = repairPricing.repairTitle;
    const generatedRepairBookingId = `BK-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;

    let initialPaymentStatus: "PENDING" | "UNDER_REVIEW" | "SUCCESS" = "PENDING";
    if (paymentMethod === "WALLET") {
      if (!existingUser || (existingUser.walletBalance || 0) < repairPricing.finalAmount) {
        return res.status(400).json({ success: false, message: "Insufficient wallet balance." });
      }
      existingUser.walletBalance = (existingUser.walletBalance || 0) - repairPricing.finalAmount;
      await existingUser.save();
      initialPaymentStatus = "SUCCESS";
    }

    // Find nearest approved partner mobile repair shop (if any linked shop is live)
    let matchedRepairShop: {
      shopId: string;
      name: string;
      phone?: string;
      address?: string;
      latitude?: number;
      longitude?: number;
    } | null = null;
    try {
      const requestedShopId = String(req.body?.shopId || "").trim();
      const liveRepairShops = await Shop.find({
        isActive: true,
        isApproved: true,
        isBlocked: { $ne: true },
        kycStatus: "APPROVED",
        ...(requestedShopId
          ? { shopId: requestedShopId }
          : {
              $or: [
                { category: "MOBILE_ELECTRONICS" },
                { subCategories: /mobile|repair|phone/i },
                { name: /mobile|repair/i },
              ],
            }),
      }).lean<any[]>();
      if (liveRepairShops.length > 0) {
        liveRepairShops.sort((a, b) => {
          const aCoords = Array.isArray(a?.location?.coordinates) ? a.location.coordinates : null;
          const bCoords = Array.isArray(b?.location?.coordinates) ? b.location.coordinates : null;
          const dA =
            aCoords?.length === 2
              ? calculateDistanceKm(latitude, longitude, Number(aCoords[1]), Number(aCoords[0]))
              : Infinity;
          const dB =
            bCoords?.length === 2
              ? calculateDistanceKm(latitude, longitude, Number(bCoords[1]), Number(bCoords[0]))
              : Infinity;
          return dA - dB;
        });
        const best = liveRepairShops[0];
        const coords = Array.isArray(best?.location?.coordinates) ? best.location.coordinates : null;
        matchedRepairShop = {
          shopId: best.shopId,
          name: best.name,
          phone: best.phone || "",
          address: [best.address?.street, best.address?.city, best.address?.pincode].filter(Boolean).join(", "),
          ...(coords?.length === 2 ? { latitude: Number(coords[1]), longitude: Number(coords[0]) } : {}),
        };
      }
    } catch {}

    const resolvedName = customerName || existingUser?.name || req.user?.name || "Customer";
    const newBooking = await Booking.create({
      bookingId: generatedRepairBookingId,
      userId: userObjectId,
      customerId: userObjectId.toString(),
      customerName: resolvedName,
      customerPhone: customerPhone || existingUser?.phoneNumber || req.user?.phoneNumber || "",
      providerId: null,
      providerProfileId: null,
      deliveryPartnerId: null,
      providerName: "",
      providerPhone: "",
      providerVehicle: "",
      providerRating: 0,
      categoryId: "cat_mobile",
      categoryName: "Mobile Repair",
      subcategoryId: "sub_mob_doorstep",
      serviceTitle: repairTitle,
      serviceName: repairTitle,
      repairShop: matchedRepairShop,
      repairLogistics: {
        mode: "PICKUP_SHOP_RETURN",
        stage: "AWAITING_PICKUP",
      },
      formValues: {
        brand: brand || "",
        model: model || "",
        selectedIssues: issuesList,
        customProblem: customProblem || "",
        serviceCategory: "Mobile Repair",
        logisticsMode: "PICKUP_SHOP_RETURN",
        warrantyDays: 15,
      },
      selectedAddress: {
        state: structuredRepairAddr?.state || "",
        district: structuredRepairAddr?.district || "",
        block: structuredRepairAddr?.block || "",
        city: structuredRepairAddr?.city || "",
        ...(structuredRepairAddr?.wardNumber ? { wardNumber: Number(structuredRepairAddr.wardNumber) } : {}),
        mohalla: structuredRepairAddr?.mohalla || "",
        road: structuredRepairAddr?.road || "",
        houseNo: structuredRepairAddr?.houseNo || "",
        pincode: structuredRepairAddr?.pincode || "",
        contactName: structuredRepairAddr?.contactName || "",
        receiverPhone: structuredRepairAddr?.receiverPhone || "",
        formattedAddress,
        landmark: structuredRepairAddr?.landmark || "",
        latitude,
        longitude,
      },
      status: "PENDING_ADMIN_APPROVAL",
      assignedPartner: null,
      otp: "",
      startServiceOtp: "",
      paymentMethod,
      paymentStatus: initialPaymentStatus,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      pricing: {
        basePrice: repairPricing.basePrice,
        tax: repairPricing.tax,
        commission: repairPricing.commission,
        couponDiscount: 0,
        addOnPrice: 0,
        providerEarnings: repairPricing.providerEarnings,
        finalAmount: repairPricing.finalAmount,
      },
      timeline: [
        {
          status: "PENDING_ADMIN_APPROVAL",
          timestamp: new Date(),
          by: {
            role: req.user?.role || "CUSTOMER",
            id: userObjectId.toString(),
            name: resolvedName,
          },
          note: `Mobile repair request placed for ${repairTitle}. Awaiting Admin approval.`,
        },
      ],
      scheduledDate: String(scheduledDate).trim(),
      scheduledTime: String(scheduledTime).trim(),
    });

    const io = req.app.get("io");
    const refId = newBooking.bookingId || newBooking._id.toString();
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "NEW_BOOKING",
      title: "New Mobile Repair Booking!",
      message: `${resolvedName} booked ${repairTitle} (₹${newBooking.pricing?.finalAmount || 0})`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/bookings?search=${encodeURIComponent(refId)}`,
      customerName: resolvedName,
      customerPhone: newBooking.customerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "admin:booking:new",
      socketPayload: {
        bookingId: refId,
        service: repairTitle,
        paymentMethod: newBooking.paymentMethod,
        address: formattedAddress,
      },
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: userObjectId.toString(),
      recipientPhone: newBooking.customerPhone,
      type: "NEW_BOOKING",
      title: "Repair Booking Placed",
      message: `Your booking #${refId} for ${repairTitle} is placed and awaiting confirmation.`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: resolvedName,
      customerPhone: newBooking.customerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: { bookingId: refId, status: "PENDING_ADMIN_APPROVAL", timeline: newBooking.timeline },
    });

    return res.status(201).json({
      success: true,
      message: "Doorstep mobile repair booked successfully",
      booking: newBooking,
      startServiceOtp,
    });
  } catch (error: any) {
    console.error("createRepairBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 2. Get booking details by ID
 * GET /api/bookings/:id
 */
export const getBookingById = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query).catch(() => null);

    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }

    if (!isBookingParticipantOrAdmin(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized to view this booking" });
    }

    const readableTitle = formatHumanServiceLabel(booking.serviceTitle || booking.serviceName || booking.categoryName || booking.categoryId);
    if (readableTitle && !booking.serviceTitle) {
      booking.serviceTitle = readableTitle;
      booking.serviceName = readableTitle;
    }

    // Merge latest telemetry ONLY when a real partner is assigned AND GPS is fresh & non-default
    const assignedPid = booking.assignedPartner?.partnerId || booking.providerId || "";
    const latestTele = assignedPid ? telemetryStore.get(id) || telemetryStore.get(booking.bookingId || "") : undefined;
    const pDoc = assignedPid
      ? await Partner.findOne({ partnerId: assignedPid }).lean<any>().catch(() => null)
      : null;

    if (pDoc) {
      const pPhone = pDoc.formattedPhone || (pDoc.phone ? `+91${pDoc.phone}` : "");
      if (!booking.providerName) booking.providerName = pDoc.name;
      if (!booking.providerPhone && pPhone) booking.providerPhone = pPhone;
      if (!booking.providerVehicle) booking.providerVehicle = pDoc.vehicleNumber || pDoc.vehicleType || "";
      booking.assignedPartner = {
        ...(booking.assignedPartner || {}),
        id: booking.assignedPartner?.id || String(pDoc._id),
        partnerId: pDoc.partnerId,
        name: booking.assignedPartner?.name || booking.providerName || pDoc.name,
        phone: booking.assignedPartner?.phone || booking.providerPhone || pPhone,
        vehicleNumber: booking.assignedPartner?.vehicleNumber || booking.providerVehicle || pDoc.vehicleNumber || "",
        rating: Number(booking.assignedPartner?.rating ?? pDoc.rating ?? 0),
      };
    }

    if (!assignedPid) {
      booking.providerCoords = undefined;
    } else if (
      latestTele &&
      isRecentLocation(latestTele.updatedAt) &&
      !isFakeOrDefaultCoordinate(latestTele.latitude, latestTele.longitude)
    ) {
      booking.providerCoords = {
        latitude: latestTele.latitude,
        longitude: latestTele.longitude,
        heading: latestTele.heading,
        updatedAt: new Date(latestTele.updatedAt),
      };
    } else if (
      booking.providerCoords?.latitude &&
      isRecentLocation(booking.providerCoords.updatedAt) &&
      !isFakeOrDefaultCoordinate(booking.providerCoords.latitude, booking.providerCoords.longitude)
    ) {
      // Keep valid recent DB GPS
    } else {
      const validLoc = getValidPartnerLocation(pDoc, true);
      booking.providerCoords = validLoc
        ? { latitude: validLoc.latitude, longitude: validLoc.longitude, heading: 0, updatedAt: validLoc.updatedAt }
        : undefined;
    }

    const isPartnerCaller =
      PARTNER_ROLES.has(String(req.user?.role || "").toUpperCase()) &&
      isAssignedPartnerForBooking(req, booking);
    const bookingObj: any = isPartnerCaller ? sanitizeBookingForPartner(booking) : booking.toObject();

    return res.status(200).json({ success: true, booking: bookingObj });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 3. Update Real-Time Telemetry from Provider App
 * POST /api/bookings/:id/telemetry
 */
export const updateTelemetry = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { latitude, longitude, heading } = req.body;

    if (
      latitude === undefined ||
      longitude === undefined ||
      !Number.isFinite(Number(latitude)) ||
      !Number.isFinite(Number(longitude)) ||
      isFakeOrDefaultCoordinate(Number(latitude), Number(longitude))
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid non-placeholder latitude and longitude coordinates are required",
      });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };
    const booking = await Booking.findOne(query).catch(() => null);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }
    if (!isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: only the assigned partner can update telemetry" });
    }
    const activeStates = ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"];
    if (!activeStates.includes(String(booking.status || "").toUpperCase())) {
      return res.status(409).json({
        success: false,
        message: `GPS tracking is allowed only while job is active (current: ${booking.status}).`,
      });
    }

    const telemetryData = {
      latitude: Number(latitude),
      longitude: Number(longitude),
      heading: Number(heading || 0),
      updatedAt: Date.now(),
    };

    telemetryStore.set(id, telemetryData);
    if (booking.bookingId) telemetryStore.set(booking.bookingId, telemetryData);

    await Booking.findByIdAndUpdate(booking._id, {
      providerCoords: {
        latitude: telemetryData.latitude,
        longitude: telemetryData.longitude,
        heading: telemetryData.heading,
        updatedAt: new Date(telemetryData.updatedAt),
      },
    }).catch(() => {});

    const canonicalPid = booking.assignedPartner?.partnerId || booking.providerId;
    if (canonicalPid) {
      await Partner.updateOne(
        { partnerId: canonicalPid },
        {
          $set: {
            currentLocation: {
              type: "Point",
              coordinates: [telemetryData.longitude, telemetryData.latitude],
              updatedAt: new Date(telemetryData.updatedAt),
            },
          },
        }
      ).catch(() => {});
    }

    const io = req.app.get("io");
    if (io) {
      const payload = {
        bookingId: booking.bookingId || String(booking._id),
        providerId: booking.providerId || booking.deliveryPartnerId || "",
        location: telemetryData,
      };
      const rooms = new Set<string>([
        "admins",
        ...(booking.bookingId ? [`booking_${booking.bookingId}`] : []),
        `booking_${booking._id}`,
        ...(booking.userId ? [`user:${String(booking.userId)}`] : []),
        ...(booking.customerId ? [`user:${booking.customerId}`] : []),
      ]);
      rooms.forEach((r) => io.to(r).emit("provider:location-changed", payload));
    }

    return res.status(200).json({
      success: true,
      message: "Telemetry updated successfully",
      coordinates: telemetryData,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4. Verify Doorstep Customer Start OTP
 * POST /api/bookings/:id/verify-start-otp
 */
export const verifyStartOtp = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { otp } = req.body;
    const cleanOtp = String(otp || "").trim();

    if (!cleanOtp) {
      return res.status(400).json({
        success: false,
        message: "Please enter the 4-digit doorstep verification code",
      });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query).catch(() => null);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }
    if (!isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: only the assigned partner can verify start OTP" });
    }

    const transition = validateBookingTransition(booking.status, "IN_PROGRESS", {
      isAdmin: req.user?.role === "ADMIN",
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    const expectedOtp = booking.startServiceOtp || booking.otp;
    if (!expectedOtp || cleanOtp !== expectedOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid Doorstep Verification Code. Ask customer for the 4-digit OTP shown in their app.",
      });
    }

    // Enforce maxActiveJobs=1 concurrency rule: cannot move a 2nd job to IN_PROGRESS simultaneously
    const pid = booking.assignedPartner?.partnerId || booking.providerId;
    if (pid) {
      const otherInProgress = await Booking.findOne({
        _id: { $ne: booking._id },
        providerId: pid,
        status: "IN_PROGRESS",
      })
        .select("bookingId")
        .lean<any>();
      if (otherInProgress) {
        return res.status(409).json({
          success: false,
          message: `Complete your active IN_PROGRESS job (#${otherInProgress.bookingId}) before starting another service job.`,
        });
      }
    }

    booking.status = "IN_PROGRESS";
    const isMobilePickup = booking.repairLogistics?.mode === "PICKUP_SHOP_RETURN";
    if (isMobilePickup) {
      booking.repairLogistics = {
        mode: "PICKUP_SHOP_RETURN",
        ...(booking.repairLogistics || {}),
        stage: "PICKED_UP_FROM_CUSTOMER",
        pickupVerifiedAt: new Date(),
      };
    }
    booking.timeline.push({
      status: isMobilePickup ? "PICKED_UP_FROM_CUSTOMER" : "IN_PROGRESS",
      timestamp: new Date(),
      by: {
        role: req.user?.role || "PROVIDER",
        id: String(req.user?.id || booking.providerId || ""),
        name: booking.providerName || req.user?.name || "Partner",
      },
      note: isMobilePickup
        ? `Pickup OTP verified. Phone received from customer${booking.repairShop?.name ? `; heading to repair shop (${booking.repairShop.name})` : ""}.`
        : "Doorstep OTP verified by technician. Work started.",
    });
    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    emitBookingToRooms(io, booking, {
      bookingId: refId,
      status: "IN_PROGRESS",
      repairLogistics: booking.repairLogistics,
      repairShop: booking.repairShop,
      timeline: booking.timeline,
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: "BOOKING_STATUS",
      title: "Work Started",
      message: `${booking.providerName || "Your technician"} verified your OTP and started work on #${refId}.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: { bookingId: refId, status: "IN_PROGRESS", timeline: booking.timeline },
    });

    return res.status(200).json({
      success: true,
      message: "Doorstep verification successful. Work in progress.",
      status: "IN_PROGRESS",
      booking: serializeBookingForCaller(req, booking),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4b. Assign Partner to Booking (Admin Dispatch)
 * POST /api/bookings/:id/assign-partner
 */
export const assignPartnerToBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { partnerId, partnerPhone, reassign, reason, allowOverride, promisedServiceTime } = req.body;

    if (!partnerId) {
      return res.status(400).json({ success: false, message: "partnerId is required." });
    }

    const result = await assignBookingAtomic({
      bookingIdParam: id,
      partnerIdInput: String(partnerId),
      partnerPhone: partnerPhone ? String(partnerPhone) : undefined,
      reassign: Boolean(reassign),
      reason: reason ? String(reason) : undefined,
      allowOverride: Boolean(allowOverride),
      promisedServiceTime: promisedServiceTime ? String(promisedServiceTime) : undefined,
      actor: {
        role: "ADMIN",
        id: String(req.user?.id || "admin"),
        name: req.user?.name || "Admin Dispatch",
      },
      io: req.app.get("io"),
    });

    if (!result.ok) {
      return res.status(result.status).json({ success: false, message: result.message });
    }

    return res.status(200).json({
      success: true,
      message: `Partner ${result.partner.name} successfully assigned to booking`,
      otp: result.booking.startServiceOtp,
      offerExpiresAt: result.booking.offerExpiresAt,
      booking: result.booking,
    });
  } catch (error: any) {
    console.error("assignPartnerToBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4b-2. Unassign Partner from Booking (Admin Action with reason)
 * POST /api/bookings/:id/unassign-partner
 */
export const unassignPartnerFromBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const reason = String(req.body?.reason || "Unassigned by Admin dispatch").trim();
    const result = await unassignJobAtomic({
      kind: "BOOKING",
      idParam: id,
      reason,
      actor: {
        role: "ADMIN",
        id: String(req.user?.id || "admin"),
        name: req.user?.name || "Admin Dispatch",
      },
      io: req.app.get("io"),
    });
    if (!result.ok) {
      return res.status(result.status).json({ success: false, message: result.message });
    }
    return res.status(200).json({
      success: true,
      message: "Partner unassigned and booking returned to dispatch queue.",
      booking: result.doc,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4d. Customer/Admin Cancel Booking (allowed while AWAITING_APPROVAL or APPROVED)
 * PUT /api/bookings/:id/cancel
 */
export const cancelBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const reason = req.body?.reason || "Cancelled by customer";

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const cleanPhone = String(req.user?.phoneNumber || req.user?.phone || "").replace(/\D/g, "").slice(-10);
    const bookingPhone = String(booking.customerPhone || "").replace(/\D/g, "").slice(-10);
    const isAdmin = req.user?.role === "ADMIN";
    const isOwner =
      (rawUserId && (booking.customerId === rawUserId || String(booking.userId) === rawUserId)) ||
      (cleanPhone && bookingPhone === cleanPhone);

    if (!isAdmin && !isOwner) {
      return res.status(403).json({ success: false, message: "Unauthorized to cancel this booking." });
    }

    if (String(booking.status || "").toUpperCase() === "CANCELLED") {
      return res.status(200).json({
        success: true,
        alreadyCancelled: true,
        message: "Booking is already cancelled.",
        booking: serializeBookingForCaller(req, booking),
      });
    }

    const transition = validateBookingTransition(booking.status, "CANCELLED", {
      isAdmin,
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({
        success: false,
        message: transition.message,
      });
    }

    const previouslyAssignedPartnerId = booking.assignedPartner?.partnerId || booking.providerId || "";
    const previouslyAssignedPartnerPhone = booking.assignedPartner?.phone || booking.providerPhone || "";
    booking.status = "CANCELLED";
    booking.offerStatus = "NONE";
    booking.timeline.push({
      status: "CANCELLED",
      timestamp: new Date(),
      by: {
        role: req.user?.role || "CUSTOMER",
        id: rawUserId,
        name: isAdmin ? "Admin" : booking.customerName || "Customer",
      },
      note: reason,
    });
    if (previouslyAssignedPartnerId) {
      booking.assignmentHistory = booking.assignmentHistory || [];
      booking.assignmentHistory.push({
        partnerId: previouslyAssignedPartnerId,
        partnerName: booking.providerName || "",
        action: "CANCELLED",
        reason,
        by: {
          role: req.user?.role || "CUSTOMER",
          id: rawUserId,
          name: isAdmin ? "Admin" : booking.customerName || "Customer",
        },
        at: new Date(),
      });
    }
    await booking.save();

    if (previouslyAssignedPartnerId) {
      await releasePartnerSlotAtomic(previouslyAssignedPartnerId);
      await sendWithdrawalToPartner({
        io: req.app.get("io"),
        partnerId: previouslyAssignedPartnerId,
        partnerPhone: previouslyAssignedPartnerPhone,
        jobKind: "BOOKING",
        referenceId: booking.bookingId || booking._id.toString(),
        reason: `Booking cancelled: ${reason}`,
      });
    }

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const cancelPayload = {
      bookingId: refId,
      status: "CANCELLED",
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, cancelPayload);
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "BOOKING_CANCELLED",
      title: "Booking Cancelled",
      message: `Booking #${refId} (${booking.serviceTitle || booking.serviceName}) was cancelled (${reason}).`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/bookings?search=${encodeURIComponent(refId)}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: cancelPayload,
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: "BOOKING_CANCELLED",
      title: "Booking Cancelled",
      message: `Your booking #${refId} has been cancelled.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: cancelPayload,
    });
    if (booking.providerId) {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "PARTNER",
        recipientId: String(booking.providerId),
        recipientPhone: booking.providerPhone,
        type: "BOOKING_CANCELLED",
        title: "Assigned Job Cancelled",
        message: `Booking #${refId} was cancelled (${reason}).`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/(provider)/(tabs)`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "booking:status-changed",
        socketPayload: cancelPayload,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Booking cancelled successfully.",
      booking: serializeBookingForCaller(req, booking),
    });
  } catch (error: any) {
    console.error("cancelBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4b. Admin Approve or Reject Booking
 * PUT /api/bookings/:id/approve
 */
export const approveBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body; // action: "APPROVE" | "REJECT"

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const nextTarget = action === "REJECT" ? "CANCELLED" : "APPROVED";
    const transition = validateBookingTransition(booking.status, nextTarget, {
      isAdmin: req.user?.role === "ADMIN",
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    if (action === "REJECT") {
      booking.status = "CANCELLED";
      booking.timeline.push({
        status: "CANCELLED",
        timestamp: new Date(),
        by: { role: "ADMIN", id: String(req.user?.id || "admin"), name: "Admin" },
        note: reason ? `Booking rejected by Admin: ${reason}` : "Booking rejected by Admin dispatch.",
      });
    } else {
      booking.status = "APPROVED";
      booking.timeline.push({
        status: "APPROVED",
        timestamp: new Date(),
        by: { role: "ADMIN", id: String(req.user?.id || "admin"), name: "Admin" },
        note: "Booking confirmed & approved by Admin. Ready for partner dispatch.",
      });
    }

    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const approvePayload = {
      bookingId: refId,
      status: booking.status,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, approvePayload);
    if (io) {
      io.to("admins").emit("admin:booking:status", {
        bookingId: refId,
        status: booking.status,
      });
    }
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: booking.status === "APPROVED" ? "BOOKING_APPROVED" : "BOOKING_CANCELLED",
      title: booking.status === "APPROVED" ? "Booking Approved" : "Booking Rejected",
      message:
        booking.status === "APPROVED"
          ? `Your booking #${refId} (${booking.serviceTitle || booking.serviceName}) has been approved.`
          : `Your booking #${refId} was declined (${reason || "Not available"}).`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: approvePayload,
    });

    return res.status(200).json({
      success: true,
      message: `Booking ${booking.status === "APPROVED" ? "approved" : "rejected"} successfully.`,
      booking,
    });
  } catch (error: any) {
    console.error("approveBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4c. Partner Accept or Reject Job
 * PUT /api/bookings/:id/partner-response
 */
export const partnerResponse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body; // action: "ACCEPT" | "REJECT"

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }
    if (!isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: only the assigned partner can accept or reject this booking.",
      });
    }

    const nextTarget = action === "ACCEPT" ? "ACCEPTED" : "APPROVED";
    const transition = validateBookingTransition(booking.status, nextTarget, {
      isAdmin: req.user?.role === "ADMIN",
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    if (action === "ACCEPT") {
      if (booking.offerExpiresAt && new Date(booking.offerExpiresAt).getTime() < Date.now()) {
        const expPid = booking.assignedPartner?.partnerId || booking.providerId || "";
        const expName = booking.providerName || expPid;
        booking.status = "APPROVED";
        booking.offerStatus = "TIMEOUT";
        booking.providerId = undefined;
        booking.assignedPartner = undefined;
        booking.providerName = "";
        booking.providerPhone = "";
        booking.timeline.push({
          status: "APPROVED",
          timestamp: new Date(),
          by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
          note: `Offer to ${expName} expired before acceptance.`,
        });
        booking.assignmentHistory = booking.assignmentHistory || [];
        booking.assignmentHistory.push({
          partnerId: expPid,
          partnerName: expName,
          action: "TIMEOUT",
          reason: "Offer timer expired",
          by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
          at: new Date(),
        });
        await booking.save();
        if (expPid) await releasePartnerSlotAtomic(expPid);
        return res.status(409).json({
          success: false,
          message: "Offer expired before acceptance and has been returned to the admin queue.",
        });
      }

      booking.status = "ACCEPTED";
      booking.offerStatus = "ACCEPTED";
      const actorObj = {
        role: req.user?.role || "PROVIDER",
        id: String(req.user?.assignedPartnerId || req.user?.id || booking.providerId || ""),
        name: booking.providerName || "Assigned Partner",
      };
      booking.timeline.push({
        status: "ACCEPTED",
        timestamp: new Date(),
        by: actorObj,
        note: `Partner ${booking.providerName || "Assigned Partner"} accepted the job. Preparing to dispatch.`,
      });
      booking.assignmentHistory = booking.assignmentHistory || [];
      booking.assignmentHistory.push({
        partnerId: booking.assignedPartner?.partnerId || booking.providerId || "",
        partnerName: booking.providerName || "",
        action: "ACCEPTED",
        reason: "Partner accepted dispatch offer",
        by: actorObj,
        at: new Date(),
      });
    } else {
      const oldPartnerId = booking.assignedPartner?.partnerId || booking.providerId || "";
      const oldPartnerName = booking.providerName || "Assigned Partner";
      const prevProfileId = booking.providerProfileId;
      booking.status = "APPROVED";
      booking.offerStatus = "REJECTED";
      booking.providerId = undefined;
      booking.providerProfileId = undefined;
      booking.deliveryPartnerId = undefined;
      booking.assignedPartner = undefined;
      booking.providerName = "";
      booking.providerPhone = "";
      booking.providerVehicle = "";
      const actorObj = {
        role: req.user?.role || "PROVIDER",
        id: String(req.user?.assignedPartnerId || req.user?.id || oldPartnerId),
        name: oldPartnerName,
      };
      booking.timeline.push({
        status: "APPROVED",
        timestamp: new Date(),
        by: actorObj,
        note: `Partner ${oldPartnerName} rejected the job (${reason || "Unavailable"}). Returned to admin dispatch queue.`,
      });
      booking.assignmentHistory = booking.assignmentHistory || [];
      booking.assignmentHistory.push({
        partnerId: oldPartnerId,
        partnerName: oldPartnerName,
        action: "REJECTED",
        reason: reason || "Unavailable",
        by: actorObj,
        at: new Date(),
      });
      if (oldPartnerId) {
        await releasePartnerSlotAtomic(oldPartnerId);
      }
      if (prevProfileId) {
        await ProviderProfile.findByIdAndUpdate(prevProfileId, { activeBookingId: null }).catch(() => {});
      }
    }

    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const respPayload = {
      bookingId: refId,
      status: booking.status,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, respPayload);
    if (action === "REJECT") {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: "BOOKING_STATUS",
        title: "Partner Rejected Booking",
        message: `Booking #${refId} was rejected by partner and returned to dispatch queue.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/bookings?search=${encodeURIComponent(refId)}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "admin:booking:status",
        socketPayload: respPayload,
      });
    } else {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "CUSTOMER",
        recipientId: String(booking.userId || booking.customerId),
        recipientPhone: booking.customerPhone,
        type: "BOOKING_ACCEPTED",
        title: "Partner Accepted Your Booking",
        message: `${booking.providerName || "Your partner"} accepted booking #${refId} and is preparing to depart.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/(customer)/track-booking/${refId}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "booking:status-changed",
        socketPayload: respPayload,
      });
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: "BOOKING_ACCEPTED",
        title: "Partner Accepted Job",
        message: `${booking.providerName || "Partner"} accepted booking #${refId}.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/bookings?search=${encodeURIComponent(refId)}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "admin:booking:status",
        socketPayload: respPayload,
      });
    }

    return res.status(200).json({
      success: true,
      message: action === "ACCEPT" ? "Job accepted" : "Job rejected and returned to queue",
      booking,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 5. Update Booking Status (EN_ROUTE, ARRIVED, COMPLETED, CANCELLED)
 * PUT /api/bookings/:id/status
 */
export const updateStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, note, reason, force, cashCollected } = req.body;

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const isAdmin = req.user?.role === "ADMIN";
    if (!isAdmin && !isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: only admin or assigned partner can update booking status.",
      });
    }

    const previousStatus = normalizeBookingStatus(booking.status);
    const transition = validateBookingTransition(booking.status, status, {
      isAdmin,
      force: Boolean(force),
      reason: reason || note,
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    const nextStatus = transition.nextStatus;
    const requiresCashCollection =
      ["CASH_AFTER_SERVICE", "COD"].includes(String(booking.paymentMethod || "").toUpperCase()) &&
      booking.paymentStatus !== "SUCCESS";
    if (
      nextStatus === "COMPLETED" &&
      requiresCashCollection &&
      cashCollected !== true &&
      !(isAdmin && force)
    ) {
      return res.status(400).json({
        success: false,
        message: "Confirm cash collection before completing this cash booking.",
      });
    }

    const actor = {
      role: req.user?.role || (isAdmin ? "ADMIN" : "PROVIDER"),
      id: String(req.user?.id || req.user?.userId || booking.providerId || "system"),
      name: isAdmin ? "Admin" : booking.providerName || req.user?.name || "Partner",
    };

    booking.status = nextStatus;

    // Strict Payment Settling Rule (#4):
    // - CASH_AFTER_SERVICE becomes SUCCESS ONLY when partner confirms cashCollected at COMPLETED
    // - UPI stays UNDER_REVIEW until Admin explicitly verifies UTR in payment controller
    if (nextStatus === "COMPLETED") {
      if (booking.repairLogistics?.mode === "PICKUP_SHOP_RETURN") {
        booking.repairLogistics = {
          ...(booking.repairLogistics || {}),
          mode: "PICKUP_SHOP_RETURN",
          stage: "DELIVERED",
          deliveredAt: new Date(),
        };
      }
      if (requiresCashCollection && cashCollected === true) {
        booking.cashCollected = true;
        booking.paymentStatus = "SUCCESS";
        booking.timeline.push({
          status: "CASH_COLLECTED",
          timestamp: new Date(),
          by: actor,
          note: "Cash collection confirmed by assigned partner.",
        });
      }
    }

    const noteText = force
      ? `[ADMIN OVERRIDE] ${String(reason || note).trim()}`
      : note || `Status transitioned to ${nextStatus}`;

    booking.timeline.push({
      status: nextStatus,
      timestamp: new Date(),
      by: actor,
      note: noteText,
    });

    await booking.save();

    // If newly completed or cancelled, release unified Partner activeJobCount slot & update earnings/history
    if (nextStatus === "COMPLETED" && previousStatus !== "COMPLETED" && booking.providerId) {
      const earningsToAdd = Number(booking.pricing?.providerEarnings || 0);
      await releasePartnerSlotAtomic(booking.providerId, {
        completed: true,
        earningsToCredit: earningsToAdd,
      });
      await Booking.findByIdAndUpdate(booking._id, {
        $push: {
          assignmentHistory: {
            partnerId: booking.providerId,
            partnerName: booking.providerName || "",
            action: "COMPLETED",
            reason: noteText,
            by: actor,
            at: new Date(),
          },
        },
      }).catch(() => {});
      const partnerPhoneVariants = buildExactPhoneVariants(booking.providerPhone || "");

      const dpFilter: any = {
        $or: [
          ...(booking.deliveryPartnerId && mongoose.Types.ObjectId.isValid(booking.deliveryPartnerId)
            ? [{ _id: booking.deliveryPartnerId }]
            : []),
          { partnerId: booking.providerId },
          ...(partnerPhoneVariants.length > 0 ? [{ phone: { $in: partnerPhoneVariants } }] : []),
          ...(mongoose.Types.ObjectId.isValid(booking.providerId) ? [{ _id: booking.providerId }] : []),
        ],
      };

      const ppFilter: any = {
        $or: [
          ...(booking.providerProfileId && mongoose.Types.ObjectId.isValid(booking.providerProfileId)
            ? [{ _id: booking.providerProfileId }]
            : []),
          { partnerId: booking.providerId },
          ...(partnerPhoneVariants.length > 0 ? [{ phone: { $in: partnerPhoneVariants } }] : []),
          ...(mongoose.Types.ObjectId.isValid(booking.providerId) ? [{ _id: booking.providerId }] : []),
        ],
      };

      await DeliveryPartner.findOneAndUpdate(dpFilter, {
        $inc: {
          totalDeliveries: 1,
          walletBalance: earningsToAdd,
        },
      }).catch((err) => console.warn("DeliveryPartner stats update warning:", err));

      await ProviderProfile.findOneAndUpdate(ppFilter, {
        $set: { activeBookingId: null },
        $inc: {
          completedJobs: 1,
          walletBalance: earningsToAdd,
        },
      }).catch((err) => console.warn("ProviderProfile stats update warning:", err));
    } else if (nextStatus === "CANCELLED" && previousStatus !== "CANCELLED" && booking.providerId) {
      await releasePartnerSlotAtomic(booking.providerId);
      await sendWithdrawalToPartner({
        io: req.app.get("io"),
        partnerId: booking.providerId,
        partnerPhone: booking.providerPhone,
        jobKind: "BOOKING",
        referenceId: booking.bookingId || booking._id.toString(),
        reason: noteText,
      });
    }

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const statusPayload = {
      bookingId: refId,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, statusPayload);
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: nextStatus === "COMPLETED" ? "BOOKING_COMPLETED" : nextStatus === "CANCELLED" ? "BOOKING_CANCELLED" : "BOOKING_STATUS",
      title:
        nextStatus === "COMPLETED"
          ? "Service Completed!"
          : nextStatus === "ARRIVED"
          ? "Partner Arrived at Doorstep"
          : nextStatus === "EN_ROUTE"
          ? "Partner On The Way"
          : `Booking ${nextStatus.replace(/_/g, " ")}`,
      message:
        nextStatus === "COMPLETED"
          ? `Your booking #${refId} (${booking.serviceTitle || booking.serviceName}) is complete. Payment status: ${booking.paymentStatus}.`
          : `Your booking #${refId} is now ${nextStatus.replace(/_/g, " ")}.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: statusPayload,
    });
    if (nextStatus === "COMPLETED" || nextStatus === "CANCELLED") {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: nextStatus === "COMPLETED" ? "BOOKING_COMPLETED" : "BOOKING_CANCELLED",
        title: nextStatus === "COMPLETED" ? "Work Done • Service Completed!" : "Booking Cancelled",
        message:
          nextStatus === "COMPLETED"
            ? `${booking.providerName || "Technician"} completed booking #${refId} (${booking.serviceTitle || booking.serviceName || "Service"}) for ${booking.customerName || "Customer"}. Payment: ${booking.paymentStatus}.`
            : `Booking #${refId} is now ${nextStatus}. Payment: ${booking.paymentStatus}.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/bookings?search=${encodeURIComponent(refId)}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "admin:booking:status",
        socketPayload: {
          ...statusPayload,
          customerName: booking.customerName,
          serviceTitle: booking.serviceTitle || booking.serviceName,
          amount: booking.pricing?.finalAmount || 0,
          paymentMethod: booking.paymentMethod,
          partnerName: booking.providerName || "",
        },
      });
    }

    return res.status(200).json({
      success: true,
      message: `Booking status updated to ${nextStatus}`,
      booking: serializeBookingForCaller(req, booking),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 6. Get All Bookings for Admin & Live Dispatch
 * GET /api/bookings/admin/all & GET /api/bookings/all
 */
export const getAllBookings = async (req: Request, res: Response) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(100);
    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings: bookings.map((b) => {
        const formattedTitle = formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryName || b.categoryId);
        const formattedCategory = formatHumanServiceLabel(b.categoryName || b.categoryId);
        return {
          id: b._id,
          _id: b._id,
          bookingId: b.bookingId || `BK-${b._id.toString().slice(-6).toUpperCase()}`,
          customerId: b.customerId,
          userId: b.userId,
          customerName: b.customerName || "Customer",
          customerPhone: b.customerPhone || "",
          serviceTitle: formattedTitle || "Service Booking",
          serviceName: formattedTitle || "Service Booking",
          category: formattedCategory,
          categoryName: formattedCategory,
          partnerName: b.providerName || null,
          partnerId: b.providerId || null,
          partnerPhone: b.providerPhone || null,
          providerName: b.providerName || null,
          providerId: b.providerId || null,
          providerPhone: b.providerPhone || null,
          amount: b.pricing?.finalAmount || 0,
          pricing: b.pricing,
          status: b.status || "PLACED",
          scheduledDate: b.scheduledDate || "",
          scheduledTime: b.scheduledTime || "",
          paymentMethod: b.paymentMethod || "CASH_AFTER_SERVICE",
          paymentStatus: b.paymentStatus || "PENDING",
          utrNumber: b.utrNumber || "",
          selectedAddress: b.selectedAddress || null,
          address: b.selectedAddress?.formattedAddress || "",
          timeline: b.timeline || [],
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        };
      }),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 7. Get Customer Personal Bookings (Strict Account Isolation)
 * GET /api/bookings/my-bookings
 */
export const getMyBookings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to fetch personal bookings.",
      });
    }

    const rawPhone = req.user?.phoneNumber || req.user?.phone || "";
    const cleanPhone = String(rawPhone).replace(/\D/g, "").slice(-10);

    const userConditions: any[] = [{ customerId: rawUserId }];
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userConditions.push({ userId: new mongoose.Types.ObjectId(rawUserId) });
      userConditions.push({ userId: rawUserId });
    }
    if (cleanPhone) {
      userConditions.push({ customerPhone: `+91${cleanPhone}` });
      userConditions.push({ customerPhone: `+91 ${cleanPhone}` });
      userConditions.push({ customerPhone: cleanPhone });
      userConditions.push({ customerPhone: new RegExp(cleanPhone + "$") });
    }

    const bookings = await Booking.find({ $or: userConditions }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error: any) {
    console.error("getMyBookings error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch bookings",
      error: error?.message,
    });
  }
};

/**
 * POST /api/bookings/:id/invoice-token
 */
export const createBookingInvoiceToken = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findOne({
      $or: [{ bookingId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    }).lean<any>();
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (!isBookingParticipantOrAdmin(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized for booking invoice" });
    }
    const refId = String(booking.bookingId || booking._id);
    const dt = signInvoiceDownloadToken({
      kind: "BOOKING",
      refId,
      userId: String(req.user?.id || req.user?.userId || "user"),
      role: String(req.user?.role || "CUSTOMER"),
    });
    const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() || req.protocol || "https";
    const baseUrl = `${proto}://${req.get("host")}`;
    return res.status(200).json({
      success: true,
      invoiceNumber: `INV-${refId}`,
      downloadUrl: `${baseUrl}/api/bookings/${encodeURIComponent(refId)}/invoice.pdf?dt=${encodeURIComponent(dt)}`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to generate booking invoice link" });
  }
};

/**
 * GET /api/bookings/:id/invoice.pdf
 */
export const downloadBookingInvoicePdf = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const booking = await Booking.findOne({
      $or: [{ bookingId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    }).lean<any>();
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });

    const candidateIds = [String(booking.bookingId || ""), String(booking._id || "")].filter(Boolean);
    const dtParam = String(req.query?.dt || "").trim();
    const bearerRaw = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();

    let authorized = false;
    if (dtParam) {
      const verified = verifyInvoiceDownloadToken(dtParam, "BOOKING", candidateIds);
      if (verified) authorized = true;
    }
    if (!authorized && bearerRaw) {
      const decoded = verifyJwtToken(bearerRaw);
      if (decoded) {
        const fakeReq = {
          user: {
            id: String(decoded.userId || decoded.id || (decoded.role === "ADMIN" ? "admin" : "")),
            userId: String(decoded.userId || decoded.id || ""),
            role: decoded.sub === "admin" || decoded.iss === "inisha-admin" ? "ADMIN" : String(decoded.role || "CUSTOMER").toUpperCase(),
            phoneNumber: decoded.phoneNumber || decoded.phone || "",
            assignedPartnerId: decoded.assignedPartnerId || "",
          },
        } as AuthenticatedRequest;
        authorized = isBookingParticipantOrAdmin(fakeReq, booking);
      }
    }
    if (!authorized) {
      return res.status(401).json({ success: false, message: "Unauthorized to download booking invoice PDF." });
    }

    const refId = String(booking.bookingId || booking._id);
    const serviceLabel =
      formatHumanServiceLabel(booking.serviceTitle || booking.serviceName || booking.categoryName) ||
      "Doorstep Certified Service";
    const basePrice = Number(booking.pricing?.basePrice || 0);
    const addOnPrice = Number(booking.pricing?.addOnPrice || 0);
    const taxAmount = Number(booking.pricing?.tax || 0);
    const discount = Number(booking.pricing?.couponDiscount || 0);
    const finalAmount = Number(booking.pricing?.finalAmount || Math.max(0, basePrice + addOnPrice + taxAmount - discount));

    const pdfBuffer = generateTaxInvoicePdf({
      invoiceNumber: `INV-${refId}`,
      referenceId: refId,
      kind: "BOOKING",
      issuedAt: booking.createdAt || new Date(),
      customerName: booking.customerName || "Customer",
      customerPhone: booking.customerPhone || "",
      customerAddress: booking.selectedAddress?.formattedAddress || "Patna, Bihar",
      sellerOrShopName: "Inisha City Service",
      partnerName: booking.assignedPartner?.name || booking.providerName || "",
      partnerPhone: booking.assignedPartner?.phone || booking.providerPhone || "",
      paymentMethod: booking.paymentMethod || "CASH_AFTER_SERVICE",
      paymentStatus: booking.paymentStatus || "PENDING",
      orderStatus: booking.status || "PLACED",
      items: [
        {
          description: serviceLabel,
          subText: [booking.scheduledDate, booking.scheduledTime].filter(Boolean).join(" - ") || undefined,
          hsnOrSac: "998713",
          quantity: 1,
          unitPrice: basePrice,
          totalPrice: basePrice,
        },
        ...(addOnPrice > 0
          ? [
              {
                description: "Selected Service Add-ons / Extras",
                hsnOrSac: "998713",
                quantity: 1,
                unitPrice: addOnPrice,
                totalPrice: addOnPrice,
              },
            ]
          : []),
      ],
      subtotal: basePrice,
      addOnPrice,
      discount,
      taxLabel: "GST (18.0%)",
      taxAmount,
      grandTotal: finalAmount,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Invoice-${refId.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf"`
    );
    return res.status(200).send(pdfBuffer);
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to build PDF invoice" });
  }
};

/**
 * Assign / change connected partner Repair Shop on a Mobile Repair booking (Admin only)
 * PUT /api/bookings/:id/repair-shop
 */
export const assignRepairShopToBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { shopId } = req.body;
    if (!shopId || !String(shopId).trim()) {
      return res.status(400).json({ success: false, message: "shopId is required." });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };
    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const shop = await Shop.findOne({ shopId: String(shopId).trim() }).lean<any>();
    if (!shop) {
      return res.status(404).json({ success: false, message: "Selected shop was not found." });
    }

    const coords = Array.isArray(shop.location?.coordinates) ? shop.location.coordinates : null;
    booking.repairShop = {
      shopId: shop.shopId,
      name: shop.name,
      phone: shop.phone || "",
      address: [shop.address?.street, shop.address?.city, shop.address?.pincode].filter(Boolean).join(", "),
      ...(coords?.length === 2 ? { latitude: Number(coords[1]), longitude: Number(coords[0]) } : {}),
    };
    if (!booking.repairLogistics?.mode) {
      booking.repairLogistics = {
        mode: "PICKUP_SHOP_RETURN",
        stage: "AWAITING_PICKUP",
      };
    }
    booking.timeline.push({
      status: "REPAIR_SHOP_LINKED",
      timestamp: new Date(),
      by: { role: "ADMIN", id: String(req.user?.id || "admin"), name: req.user?.name || "Admin" },
      note: `Connected partner repair shop assigned: ${shop.name}.`,
    });
    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    emitBookingToRooms(io, booking, {
      bookingId: refId,
      status: booking.status,
      repairShop: booking.repairShop,
      repairLogistics: booking.repairLogistics,
      timeline: booking.timeline,
    });
    if (io && shop.shopId) {
      io.to(`shop:${shop.shopId}`).emit("booking:status-changed", {
        bookingId: refId,
        repairShop: booking.repairShop,
        repairLogistics: booking.repairLogistics,
      });
    }

    return res.status(200).json({
      success: true,
      message: `Repair shop ${shop.name} linked to booking #${refId}.`,
      booking,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to link repair shop." });
  }
};

/**
 * Update Mobile Repair Pickup -> Shop -> Return Logistics Stage
 * PUT /api/bookings/:id/repair-stage
 */
export const updateRepairLogisticsStage = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { stage, note, cashCollected } = req.body || {};
    const nextStage = String(stage || "").trim().toUpperCase();
    const ALLOWED_STAGES = [
      "PICKED_UP_FROM_CUSTOMER",
      "AT_REPAIR_SHOP",
      "REPAIRED_READY",
      "OUT_FOR_RETURN",
      "DELIVERED",
    ] as const;

    if (!ALLOWED_STAGES.includes(nextStage as any)) {
      return res.status(400).json({
        success: false,
        message: `Invalid repair stage '${stage}'. Allowed: ${ALLOWED_STAGES.join(", ")}`,
      });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };
    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const callerRole = String(req.user?.role || "").toUpperCase();
    const isAdmin = callerRole === "ADMIN";
    const isAssigned = isAssignedPartnerForBooking(req, booking);
    const isLinkedShopOwner =
      callerRole === "SHOP_OWNER" &&
      Boolean(req.user?.shopId) &&
      String(req.user?.shopId) === String(booking.repairShop?.shopId || "");

    if (!isAdmin && !isAssigned && !isLinkedShopOwner) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: only assigned partner, linked repair shop, or admin can update repair stage.",
      });
    }

    if (nextStage === "DELIVERED") {
      const requiresCashCollection =
        ["CASH_AFTER_SERVICE", "COD"].includes(String(booking.paymentMethod || "").toUpperCase()) &&
        booking.paymentStatus !== "SUCCESS";
      if (requiresCashCollection && cashCollected !== true && !isAdmin) {
        return res.status(400).json({
          success: false,
          message: "Confirm cash collection before completing return delivery.",
        });
      }
    }

    const now = new Date();
    const prevStatus = normalizeBookingStatus(booking.status);
    booking.repairLogistics = {
      ...(booking.repairLogistics || {}),
      mode: "PICKUP_SHOP_RETURN",
      stage: nextStage as any,
      ...(nextStage === "PICKED_UP_FROM_CUSTOMER" ? { pickupVerifiedAt: now } : {}),
      ...(nextStage === "AT_REPAIR_SHOP" ? { droppedAtShopAt: now } : {}),
      ...(nextStage === "REPAIRED_READY" ? { repairedAt: now } : {}),
      ...(nextStage === "OUT_FOR_RETURN" ? { returnOutAt: now } : {}),
      ...(nextStage === "DELIVERED" ? { deliveredAt: now } : {}),
    };

    const stageMessages: Record<string, string> = {
      PICKED_UP_FROM_CUSTOMER: "Phone picked up from customer by delivery rider.",
      AT_REPAIR_SHOP: `Phone handed over at partner repair shop (${booking.repairShop?.name || "Authorized Repair Shop"}).`,
      REPAIRED_READY: `Repair work completed at ${booking.repairShop?.name || "Repair Shop"} & ready for return delivery.`,
      OUT_FOR_RETURN: "Repaired phone picked up from shop — rider out for return delivery to customer.",
      DELIVERED: "Repaired phone delivered safely back to customer.",
    };

    if (nextStage === "DELIVERED") {
      booking.status = "COMPLETED";
      if (cashCollected === true) {
        booking.cashCollected = true;
        booking.paymentStatus = "SUCCESS";
      }
    } else if (["ACCEPTED", "EN_ROUTE", "ARRIVED"].includes(String(booking.status || "").toUpperCase())) {
      booking.status = "IN_PROGRESS";
    }

    booking.timeline.push({
      status: nextStage === "DELIVERED" ? "COMPLETED" : nextStage,
      timestamp: now,
      by: {
        role: callerRole || "PARTNER",
        id: String(req.user?.assignedPartnerId || req.user?.shopId || req.user?.id || ""),
        name: req.user?.name || booking.providerName || booking.repairShop?.name || "Partner",
      },
      note: note ? String(note).trim() : stageMessages[nextStage],
    });

    await booking.save();

    if (nextStage === "DELIVERED" && prevStatus !== "COMPLETED" && booking.providerId) {
      const earningsToAdd = Number(booking.pricing?.providerEarnings || 0);
      await releasePartnerSlotAtomic(booking.providerId, {
        completed: true,
        earningsToCredit: earningsToAdd,
      });
    }

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    emitBookingToRooms(io, booking, {
      bookingId: refId,
      status: booking.status,
      repairLogistics: booking.repairLogistics,
      repairShop: booking.repairShop,
      timeline: booking.timeline,
    });
    if (io && booking.repairShop?.shopId) {
      io.to(`shop:${booking.repairShop.shopId}`).emit("booking:status-changed", {
        bookingId: refId,
        status: booking.status,
        repairLogistics: booking.repairLogistics,
      });
    }

    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: "BOOKING_STATUS",
      title:
        nextStage === "DELIVERED"
          ? "Phone Delivered Back Safely"
          : nextStage === "REPAIRED_READY"
          ? "Repair Completed at Shop"
          : nextStage === "AT_REPAIR_SHOP"
          ? "Phone Reached Repair Shop"
          : nextStage === "OUT_FOR_RETURN"
          ? "Out for Return Delivery"
          : "Phone Picked Up",
      message: `${stageMessages[nextStage]} (#${refId})`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: {
        bookingId: refId,
        status: booking.status,
        repairLogistics: booking.repairLogistics,
        repairShop: booking.repairShop,
        timeline: booking.timeline,
      },
    });

    return res.status(200).json({
      success: true,
      message: stageMessages[nextStage],
      booking: serializeBookingForCaller(req, booking),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update repair stage." });
  }
};

/**
 * List repair bookings routed to a connected partner Shop
 * GET /api/bookings/shop/:shopId
 */
export const getShopRepairBookings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { shopId } = req.params;
    const role = String(req.user?.role || "").toUpperCase();
    if (role !== "ADMIN" && String(req.user?.shopId || "") !== String(shopId)) {
      return res.status(403).json({ success: false, message: "Forbidden: can view only your own shop repair jobs." });
    }
    const bookings = await Booking.find({ "repairShop.shopId": String(shopId) })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load shop repair bookings." });
  }
};
